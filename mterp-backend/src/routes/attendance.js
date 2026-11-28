const express = require('express');
const fs = require('fs');
const crypto = require('crypto');
const mongoose = require('mongoose');
const sharp = require('sharp');
const { Attendance, User, Project, AttendanceSession, AuditLog } = require('../models');
const { auth, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { uploadLimiter } = require('../middleware/rateLimiter');
const { wibDayRange, nowWIB } = require('../utils/date');
const {
  getWibDateKey,
  deduplicateAttendanceRecords,
  calculateStandardOvertime,
  isOvertimeOnlyRecord,
  isIncompletePastCheckoutRecord,
  resolveTrustStatus,
} = require('../utils/attendanceSSOT');
const { verifyFreshUniqueAttendancePhoto } = require('../utils/attendancePhotoGuard');
const { verifyStepUpAuth } = require('../utils/totp');
const { notify, notifyByRole } = require('../utils/notify');

const router = express.Router();

const OFFICE_ROLES = [
  'owner',
  'president_director',
  'operational_director',
  'director',
  'admin_project',
  'asset_admin',
  'device_admin'
];

/**
 * Checks whether an attendance record or user belongs to Office & Management
 */
const isOfficeRecord = (record) => {
  if (!record) return false;
  if (record.category === 'office') return true;
  if (record.workType && ['WFO', 'WFH', 'Dinas'].includes(record.workType)) return true;
  const role = record.userId?.role || record.role;
  if (role && OFFICE_ROLES.includes(role)) return true;
  return false;
};

// Head Office PT Mega Tama Enerco (Official Geofence coordinates)
const HEAD_OFFICE = {
  name: 'Head Office PT Mega Tama Enerco',
  lat: -7.175077420272807,
  lng: 107.57089981757514,
  radiusMeters: 150, // 150 meters standard geofence boundary
};

/**
 * Checks if a string is a legacy dummy office location name
 */
function isDummyOfficeLoc(loc) {
  if (!loc || typeof loc !== 'string') return false;
  return loc.includes('Jakarta (HQ)') ||
    loc.includes('Kantor Pusat') ||
    loc.includes('Kantor Operasional') ||
    loc.includes('Kantor Perwakilan') ||
    loc.includes('Kantor Cabang');
}

/**
 * Normalizes office location to official Head Office if dummy
 */
function cleanOfficeLoc(loc) {
  if (isDummyOfficeLoc(loc)) return HEAD_OFFICE.name;
  return loc;
}

/**
 * Calculates distance in meters between two coordinates via Haversine formula
 */
function calculateDistanceMeters(lat1, lon1, lat2, lon2) {
  if (lat1 === undefined || lon1 === undefined || lat2 === undefined || lon2 === undefined) return null;
  const R = 6371e3; // Earth radius in meters
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
  const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) *
    Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return Math.round(R * c);
}

// GET /api/attendance/projects - All active projects for check-in (available to all roles)
router.get('/projects', auth, async (req, res) => {
  try {
    const projects = await Project.find({ status: { $ne: 'Completed' } })
      .select('_id nama lokasi status assignedTo payrollConfig')
      .populate('assignedTo', '_id fullName role position')
      .sort({ createdAt: -1 })
      .lean();
    res.json(projects);
  } catch (error) {
    console.error('Get attendance projects error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/workers - All workers for attendance tagging & offline cache
router.get('/workers', auth, async (req, res) => {
  try {
    const workers = await User.find({
      role: { $in: ['worker', 'tukang', 'helper', 'foreman', 'supervisor', 'site_manager', 'admin_project', 'asset_admin'] }
    })
      .select('_id fullName username role position profileImage')
      .sort({ fullName: 1 })
      .lean();
    res.json(workers);
  } catch (error) {
    console.error('Get attendance workers error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// ─── Timezone configuration ───────────────────────────────────────────────────
// Using standardized WIB date utilities from src/utils/date.js

/**
 * Returns "today" midnight in the WIB timezone, stored as a UTC Date.
 */
function getTodayStart(dateInput) {
  const range = wibDayRange(dateInput || nowWIB());
  return range ? range.start : new Date(); // fallback if range is somehow null
}

function isValidDateStr(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function parseDateParam(dateStr, endOfDay = false) {
  if (!isValidDateStr(dateStr)) return null;
  const range = wibDayRange(dateStr);
  if (!range) return null;
  return endOfDay ? range.end : range.start;
}

/**
 * Generates an 8-character uppercase challenge nonce bound to (userId, 5-min time bucket).
 */
function generateAttendanceChallengeNonce(userId, timestampMs = Date.now()) {
  const bucket = Math.floor(timestampMs / (5 * 60 * 1000));
  const secret = process.env.JWT_SECRET || 'mterp-attendance-challenge-secret';
  return crypto
    .createHmac('sha256', secret)
    .update(`${userId}:${bucket}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
}

/**
 * Automatically sweeps any unclosed individual self check-ins from strict prior WIB days
 * into trustStatus = 'incomplete_checkout' so they are flagged as Lupa Check-Out (0.5x score).
 */
async function sweepIncompletePastCheckouts(filterUserId = null) {
  try {
    const todayRange = wibDayRange(nowWIB());
    if (!todayRange) return 0;

    const query = {
      date: { $lt: todayRange.start },
      status: { $in: ['Present', 'Late'] },
      'checkIn.time': { $exists: true, $ne: null },
      'checkOut.time': { $exists: false },
      sessionId: { $exists: false },
      entrySource: { $nin: ['group_session', 'manual_override', 'overtime_only', 'permit'] },
      trustStatus: { $ne: 'incomplete_checkout' },
      'forgotCheckoutClaim.status': { $ne: 'Approved' },
    };
    if (filterUserId) {
      query.userId = filterUserId;
    }

    const res = await Attendance.updateMany(query, {
      $set: {
        trustStatus: 'incomplete_checkout',
      },
    });
    return res.modifiedCount || 0;
  } catch (err) {
    console.error('sweepIncompletePastCheckouts error:', err.message);
    return 0;
  }
}

/**
 * Sends a 17:30 WIB WebPush & in-app reminder notification to any user who checked in today
 * via self camera and has not checked out yet.
 */
async function runForgotCheckoutReminderJob({ force = false } = {}) {
  try {
    const now = nowWIB();
    const wibHour = parseInt(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', hour: 'numeric', hourCycle: 'h23' }).format(now),
      10
    );
    const wibMinute = parseInt(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', minute: 'numeric' }).format(now),
      10
    );

    const isReminderWindow = (wibHour === 17 && wibMinute >= 30) || wibHour === 18;
    if (!force && !isReminderWindow) {
      return { sent: 0, skipped: true };
    }

    const todayRange = wibDayRange(now);
    if (!todayRange) return { sent: 0 };

    const openRecords = await Attendance.find({
      date: { $gte: todayRange.start, $lte: todayRange.end },
      status: { $in: ['Present', 'Late'] },
      'checkIn.time': { $exists: true, $ne: null },
      'checkOut.time': { $exists: false },
      sessionId: { $exists: false },
      entrySource: { $nin: ['group_session', 'manual_override', 'overtime_only', 'permit'] },
      checkoutReminderSentAt: { $exists: false },
    }).select('_id userId workType officeLocation');

    if (openRecords.length === 0) return { sent: 0 };

    const notifItems = openRecords.map((rec) => ({
      recipient: rec.userId,
      type: 'general',
      title: 'Pengingat Check-Out Presensi',
      message:
        'Anda tercatat sudah Check-In hari ini namun belum melakukan Check-Out. Mohon segera Check-Out sebelum meninggalkan lokasi kerja agar presensi hari ini tidak tercatat Incomplete (0.5x hari).',
      data: { attendanceId: rec._id.toString() },
    }));

    await notify(notifItems);
    await Attendance.updateMany(
      { _id: { $in: openRecords.map((r) => r._id) } },
      { $set: { checkoutReminderSentAt: now } }
    );

    return { sent: openRecords.length };
  } catch (err) {
    console.error('runForgotCheckoutReminderJob error:', err.message);
    return { sent: 0, error: err.message };
  }
}

// GET /api/attendance/challenge - Generate short-lived cryptographic challenge nonce for live camera watermark
router.get('/challenge', auth, async (req, res) => {
  try {
    const now = nowWIB();
    const nonce = generateAttendanceChallengeNonce(req.user._id.toString(), now.getTime());
    const wibDisplay = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'medium',
      timeStyle: 'medium',
    }).format(now);
    res.json({
      nonce,
      serverTime: now.toISOString(),
      wibDisplay: `${wibDisplay} WIB`,
    });
  } catch (error) {
    console.error('Get attendance challenge error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

/**
 * Ensures any attendance record that doesn't have an individual checkIn photo,
 * but was part of a group attendance session (AttendanceSession), gets the session's
 * group photo attached as proof of attendance.
 */
async function attachGroupPhotoProof(records) {
  if (!records || records.length === 0) return records;

  const missingPhoto = records.filter(r => !r.checkIn?.photo);
  if (missingPhoto.length === 0) return records;

  const stillMissing = [];
  for (const r of missingPhoto) {
    if (r.sessionId?.photoUrl) {
      if (!r.checkIn) r.checkIn = {};
      r.checkIn.photo = r.sessionId.photoUrl;
      r.checkIn.isGroupPhoto = true;
      Attendance.updateOne(
        { _id: r._id },
        { $set: { 'checkIn.photo': r.sessionId.photoUrl } }
      ).catch(() => { });
    } else {
      stillMissing.push(r);
    }
  }

  if (stillMissing.length === 0) return records;

  try {
    const dates = [...new Set(stillMissing.map(r => getWibDateKey(r.date)).filter(Boolean))];

    const dayRanges = dates.map(ds => wibDayRange(ds)).filter(Boolean);
    if (dayRanges.length > 0) {
      const sessionQuery = {
        $or: dayRanges.map(dr => ({ date: { $gte: dr.start, $lte: dr.end } })),
      };

      const sessions = await AttendanceSession.find(sessionQuery)
        .select('_id date photoUrl workerIds lateWorkerIds notes supervisorId')
        .populate('supervisorId', 'fullName role')
        .lean();

      if (sessions.length > 0) {
        for (const r of stillMissing) {
          const rDateKey = getWibDateKey(r.date);
          const rUserId = (r.userId?._id || r.userId)?.toString();

          const matchingSession = sessions.find(s => {
            if (getWibDateKey(s.date) !== rDateKey) return false;

            const inWorkers = s.workerIds?.some(id => id.toString() === rUserId);
            const inLate = s.lateWorkerIds?.some(lw => (lw.workerId?._id || lw.workerId)?.toString() === rUserId);
            return inWorkers || inLate;
          });

          if (matchingSession && matchingSession.photoUrl) {
            if (!r.checkIn) r.checkIn = {};
            r.checkIn.photo = matchingSession.photoUrl;
            r.checkIn.isGroupPhoto = true;
            r.sessionId = matchingSession;

            Attendance.updateOne(
              { _id: r._id },
              {
                $set: {
                  sessionId: matchingSession._id,
                  'checkIn.photo': matchingSession.photoUrl
                }
              }
            ).catch(() => { });
          }
        }
      }
    }
  } catch (err) {
    console.error('attachGroupPhotoProof error:', err);
  }

  return records;
}

// GET /api/attendance - Get attendance records
router.get('/', auth, async (req, res) => {
  try {
    const { userId, startDate, endDate, workforceType, workType } = req.query;

    let query = {};

    // Default sort by date desc
    let sort = { date: -1 };

    // Filter by user (workers can only see their own)
    if (['worker', 'tukang', 'helper'].includes(req.user.role)) {
      query.userId = req.user._id;
    } else if (userId) {
      query.userId = userId;
    }

    // Date range filter — use timezone-aware parser so dates match stored values
    if (startDate || endDate) {
      query.date = {};
      if (startDate) {
        const d = parseDateParam(startDate, false);
        if (!d) return res.status(400).json({ msg: 'Invalid startDate. Use YYYY-MM-DD.' });
        query.date.$gte = d;
      }
      if (endDate) {
        const d = parseDateParam(endDate, true);
        if (!d) return res.status(400).json({ msg: 'Invalid endDate. Use YYYY-MM-DD.' });
        query.date.$lte = d;
      }
    }

    let rawAttendance = (await Attendance.find(query)
      .populate('userId', 'fullName role profileImage')
      .populate('projectId', 'nama lokasi')
      .populate('overtimeProjectId', 'nama lokasi')
      .populate('sessionId', 'photoUrl notes createdAt')
      .sort({ date: -1 })
      .lean())
      .filter(a => a.userId); // Filter out records with deleted users

    // Workforce filtering (Office & Management vs Field Workforce)
    if (workforceType === 'office') {
      rawAttendance = rawAttendance.filter(a => isOfficeRecord(a));
    } else if (workforceType === 'field') {
      rawAttendance = rawAttendance.filter(a => !isOfficeRecord(a));
    }

    if (workType && workType !== 'all') {
      rawAttendance = rawAttendance.filter(a => a.workType === workType);
    }

    const attendance = await attachGroupPhotoProof(rawAttendance);
    const todayRange = wibDayRange(nowWIB());
    const sanitizedAttendance = attendance.map(a => {
      const computedTrust = resolveTrustStatus(a, todayRange?.start);
      const next = {
        ...a,
        trustStatus: computedTrust,
        entrySource: a.entrySource || (a.sessionId ? 'group_session' : 'self_camera'),
      };
      if (next.officeLocation && isDummyOfficeLoc(next.officeLocation)) {
        next.officeLocation = HEAD_OFFICE.name;
      }
      return next;
    });
    res.json(sanitizedAttendance);
  } catch (error) {
    console.error('Get attendance error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/today - Get today's attendance for current user
router.get('/today', auth, async (req, res) => {
  try {
    const todayRange = wibDayRange(nowWIB()) || wibDayRange();
    if (!todayRange) {
      return res.json(null);
    }

    let attendance = await Attendance.findOne({
      userId: req.user._id,
      date: { $gte: todayRange.start, $lte: todayRange.end },
    })
      .populate('sessionId', 'photoUrl notes createdAt')
      .lean();

    if (attendance) {
      const [enriched] = await attachGroupPhotoProof([attendance]);
      attendance = enriched;
      if (attendance.officeLocation && isDummyOfficeLoc(attendance.officeLocation)) {
        attendance.officeLocation = HEAD_OFFICE.name;
      }
    }

    res.json(attendance || null);
  } catch (error) {
    console.error('Get today attendance error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/recap - Get attendance recap/summary
router.get('/recap', auth, async (req, res) => {
  try {
    const { startDate, endDate, userId, projectId, workforceType, workType } = req.query;

    let query = {};

    // Workers can only see their own
    if (['worker', 'tukang', 'helper'].includes(req.user.role)) {
      query.userId = req.user._id;
    } else if (userId) {
      query.userId = userId;
    }

    if (projectId) {
      query.projectId = projectId;
    }

    // Date range filter — use timezone-aware parser so dates match stored values
    if (startDate || endDate) {
      query.date = {};
      if (startDate) {
        const d = parseDateParam(startDate, false);
        if (!d) return res.status(400).json({ msg: 'Invalid startDate. Use YYYY-MM-DD.' });
        query.date.$gte = d;
      }
      if (endDate) {
        const d = parseDateParam(endDate, true);
        if (!d) return res.status(400).json({ msg: 'Invalid endDate. Use YYYY-MM-DD.' });
        query.date.$lte = d;
      }
    }

    let rawAttendance = (await Attendance.find(query)
      .populate('userId', 'fullName role position profileImage')
      .populate('projectId', 'nama lokasi')
      .populate('overtimeProjectId', 'nama lokasi')
      .populate('sessionId', 'photoUrl notes createdAt')
      .sort({ date: -1 })
      .lean())
      .filter(a => a.userId); // Filter out records with deleted users

    // Workforce filtering (Office & Management vs Field Workforce)
    if (workforceType === 'office') {
      rawAttendance = rawAttendance.filter(a => isOfficeRecord(a));
    } else if (workforceType === 'field') {
      rawAttendance = rawAttendance.filter(a => !isOfficeRecord(a));
    }

    if (workType && workType !== 'all') {
      rawAttendance = rawAttendance.filter(a => a.workType === workType);
    }

    const rawWithPhotos = await attachGroupPhotoProof(rawAttendance);
    const attendance = deduplicateAttendanceRecords(rawWithPhotos);

    // Calculate summary
    const summary = {
      total: attendance.length,
      present: attendance.filter(a => a.status === 'Present').length,
      late: attendance.filter(a => a.status === 'Late').length,
      absent: attendance.filter(a => a.status === 'Absent').length,
      totalHours: 0,
      totalOvertimeHours: 0,
      wageMultiplierTotal: 0,
    };

    // Calculate hours worked
    attendance.forEach(a => {
      if (a.checkIn?.time && a.checkOut?.time) {
        const hours = (new Date(a.checkOut.time) - new Date(a.checkIn.time)) / (1000 * 60 * 60);
        summary.totalHours += hours;
      }
      summary.wageMultiplierTotal += a.wageMultiplier || 1;
      // Sum overtime hours (use stored overtimeHours if available, otherwise calculate using standard dailyRate/8)
      if (a.overtimeHours !== undefined && a.overtimeHours !== null && a.overtimeHours > 0) {
        summary.totalOvertimeHours += a.overtimeHours;
      } else if (a.overtimePay > 0 && a.hourlyRate > 0) {
        summary.totalOvertimeHours += a.overtimePay / a.hourlyRate;
      } else if (a.overtimePay > 0 && a.dailyRate > 0) {
        summary.totalOvertimeHours += a.overtimePay / (a.dailyRate / 8);
      }
    });
    summary.totalHours = Math.round(summary.totalHours * 10) / 10;
    summary.totalOvertimeHours = Math.round(summary.totalOvertimeHours * 10) / 10;

    // Calculate total payment (SSOT: deduplicated records)
    summary.totalPayment = attendance.reduce((sum, a) => {
      const daily = a.dailyRate || 0;
      const overtime = a.overtimePay || 0;
      return sum + daily + overtime;
    }, 0);

    res.json({ records: attendance, summary });
  } catch (error) {
    console.error('Get attendance recap error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/users - Get list of users for filtering (supervisors+)
router.get('/users', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor', 'asset_admin'), async (req, res) => {
  try {
    const users = await User.find({ isVerified: true })
      .select('_id fullName role position dailyRate')
      .sort({ fullName: 1 })
      .lean();
    res.json(users);
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/attendance/checkin - Check in with time & project validation
router.post('/checkin', auth, uploadLimiter, upload.single('photo'), async (req, res) => {
  try {
    const { projectId, lat, lng, clientTime, workType, officeLocation, notes, watermarkNonce } = req.body;

    // Parse client time or current time (reject stale cross-day offline syncs for ALL roles!)
    let recordTime = nowWIB();
    const serverNow = nowWIB();
    const isFieldWorker = ['worker', 'tukang', 'helper'].includes(req.user.role);
    if (clientTime) {
      const parsed = new Date(clientTime);
      if (!isNaN(parsed.getTime())) {
        // 1. Strict same-day WIB calendar check for all roles (prevents stale offline check-in from Day N landing on Day M)
        if (getWibDateKey(parsed) !== getWibDateKey(serverNow)) {
          if (req.file?.path) fs.unlink(req.file.path, () => { });
          return res.status(400).json({
            code: 'stale_cross_day_sync',
            msg: `Data absensi offline dari tanggal ${getWibDateKey(parsed)} sudah kedaluwarsa dan tidak dapat disinkronkan sebagai absensi hari ini (${getWibDateKey(serverNow)}).`,
          });
        }
        const driftMs = Math.abs(serverNow.getTime() - parsed.getTime());
        if (driftMs > 15 * 60 * 1000) {
          if (isFieldWorker) {
            if (req.file?.path) fs.unlink(req.file.path, () => { });
            return res.status(400).json({ msg: 'Waktu perangkat tidak sinkron (> 15 menit dari waktu server)' });
          }
          // Same WIB day offline sync for office staff preserves actual recorded timestamp on that same day
          recordTime = parsed;
        } else {
          recordTime = parsed;
        }
      }
    }

    const isOfficeUser = OFFICE_ROLES.includes(req.user.role);

    // 1. Time Validation (08:00 - 16:00) - evaluate at recordTime in WIB timezone
    const localHour = parseInt(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', hour: 'numeric', hourCycle: 'h23' }).format(recordTime),
      10
    );
    const hour = localHour;

    // Strict time validation only for field workers
    if (req.user.role === 'worker' || req.user.role === 'tukang' || req.user.role === 'helper') {
      if (hour < 8 || hour >= 16) {
        return res.status(400).json({ msg: 'Check-in is only allowed between 08:00 and 16:00' });
      }
    }

    // 2. Project Validation - Required for site workers, optional for office & management
    if (!isOfficeUser && !projectId) {
      return res.status(400).json({ msg: 'Please select a project to check in' });
    }

    const todayRange = wibDayRange(recordTime);
    const today = todayRange.start;

    // Check if already checked in today
    let attendance = await Attendance.findOne({
      userId: req.user._id,
      date: { $gte: todayRange.start, $lte: todayRange.end },
    });

    if (attendance && attendance.checkIn?.time) {
      return res.status(400).json({ msg: 'Already checked in today' });
    }

    if (!req.file) {
      return res.status(400).json({ msg: 'Foto selfie langsung wajib dilampirkan untuk check-in. Foto lama atau URL tidak diperbolehkan.' });
    }
    const photoCheck = await verifyFreshUniqueAttendancePhoto(req.file.path, Attendance, req.user._id);
    if (!photoCheck.valid) {
      return res.status(400).json({ msg: photoCheck.msg });
    }
    const checkInPhoto = req.file.path;

    const determinedWorkType = (isOfficeUser && ['WFO', 'WFH', 'Dinas'].includes(workType))
      ? workType
      : (isOfficeUser ? 'WFO' : 'Project');
    const resolvedOfficeInput = (officeLocation && !isDummyOfficeLoc(officeLocation)) ? officeLocation : '';
    const determinedOfficeLoc = resolvedOfficeInput || (isOfficeUser ? (determinedWorkType === 'WFH' ? 'Remote (Rumah)' : determinedWorkType === 'Dinas' ? 'Dinas Luar' : HEAD_OFFICE.name) : '');
    const determinedCategory = isOfficeUser ? 'office' : 'site';

    const userId = req.user._id;
    const workerDoc = await User.findById(userId).select('dailyRate').lean();
    const baseDailyRate = workerDoc?.dailyRate || 0;
    const baseHourlyRate = baseDailyRate > 0 ? Math.round(baseDailyRate / 8) : 0;

    // GeoJSON Point & Geofence Verification
    let geoPoint = undefined;
    let distanceToOffice = undefined;
    let geofenceStatus = 'in_radius';

    if (lat && lng) {
      const numLat = Number(lat);
      const numLng = Number(lng);
      geoPoint = {
        type: 'Point',
        coordinates: [numLng, numLat], // GeoJSON standard: [longitude, latitude]
      };

      if (determinedWorkType === 'WFH') {
        geofenceStatus = 'exempt_wfh';
      } else if (determinedWorkType === 'Dinas') {
        geofenceStatus = 'exempt_dinas';
      } else if (isOfficeUser || determinedWorkType === 'WFO') {
        distanceToOffice = calculateDistanceMeters(numLat, numLng, HEAD_OFFICE.lat, HEAD_OFFICE.lng);
        if (distanceToOffice !== null && distanceToOffice <= HEAD_OFFICE.radiusMeters) {
          geofenceStatus = 'in_radius';
        } else {
          geofenceStatus = 'out_of_range';
        }
      }
    }

    const checkInData = {
      time: recordTime,
      location: lat && lng ? { lat: Number(lat), lng: Number(lng) } : undefined,
      geoPoint,
      distanceToOffice,
      geofenceStatus,
      photo: checkInPhoto,
      photoHash: photoCheck.photoHash,
      photoDHash: photoCheck.photoDHash,
      watermarkNonce: watermarkNonce ? String(watermarkNonce).slice(0, 64) : undefined,
    };

    if (attendance) {
      attendance.checkIn = checkInData;
      if (projectId) attendance.projectId = projectId;
      attendance.status = 'Present';
      attendance.entrySource = 'self_camera';
      attendance.trustStatus = 'verified_camera';
      attendance.workType = determinedWorkType;
      attendance.officeLocation = determinedOfficeLoc;
      attendance.category = determinedCategory;
      if (!attendance.dailyRate && baseDailyRate > 0) {
        attendance.dailyRate = baseDailyRate;
        attendance.hourlyRate = baseHourlyRate;
      }
      if (notes) attendance.notes = notes;
    } else {
      attendance = new Attendance({
        userId: req.user._id,
        date: today,
        checkIn: checkInData,
        entrySource: 'self_camera',
        trustStatus: 'verified_camera',
        wageType: 'daily',
        wageMultiplier: 1,
        dailyRate: baseDailyRate,
        hourlyRate: baseHourlyRate,
        projectId: projectId || undefined,
        status: 'Present',
        workType: determinedWorkType,
        officeLocation: determinedOfficeLoc,
        category: determinedCategory,
        notes: notes || '',
      });
    }

    await attendance.save();
    await attendance.populate('userId', 'fullName role position profileImage');
    if (projectId) {
      await attendance.populate('projectId', 'nama lokasi');
    }

    res.status(201).json(attendance);
  } catch (error) {
    if (error.code === 11000) {
      if (req.file?.path) fs.unlink(req.file.path, () => { });
      return res.status(400).json({ msg: 'Already checked in today' });
    }
    console.error('Check in error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/attendance/permit - Create permit request (leave, sick, business trip, etc.)
router.post('/permit', auth, uploadLimiter, upload.single('evidence'), async (req, res) => {
  try {
    const { reason, clientTime, permitType } = req.body;
    const isOffice = OFFICE_ROLES.includes(req.user.role);

    if (!reason) {
      return res.status(400).json({ msg: 'Reason is required' });
    }
    if (!req.file && !isOffice) {
      return res.status(400).json({ msg: 'Evidence photo is required' });
    }

    let recordTime = nowWIB();
    if (clientTime) {
      const parsed = new Date(clientTime);
      if (!isNaN(parsed.getTime())) {
        recordTime = parsed;
      }
    }

    const todayRange = wibDayRange(recordTime);
    const today = todayRange.start;

    // Check if record exists
    let attendance = await Attendance.findOne({
      userId: req.user._id,
      date: { $gte: todayRange.start, $lte: todayRange.end },
    });

    const permitData = {
      reason,
      evidence: req.file ? req.file.path : undefined,
      permitType: permitType || 'Izin',
      status: 'Pending',
    };

    if (attendance) {
      if (attendance.checkIn?.time) {
        return res.status(400).json({ msg: 'Cannot request permit, you are already checked in.' });
      }
      attendance.status = 'Permit';
      attendance.entrySource = 'permit';
      attendance.trustStatus = 'permit';
      attendance.category = isOffice ? 'office' : 'site';
      attendance.permit = permitData;
    } else {
      attendance = new Attendance({
        userId: req.user._id,
        date: today,
        status: 'Permit',
        entrySource: 'permit',
        trustStatus: 'permit',
        category: isOffice ? 'office' : 'site',
        permit: permitData,
      });
    }

    await attendance.save();
    res.status(201).json(attendance);
  } catch (error) {
    console.error('Permit request error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/attendance/checkout - Check out (with selfie photo supported & daily workSummary)
router.put('/checkout', auth, uploadLimiter, upload.single('photo'), async (req, res) => {
  try {
    const { lat, lng, clientTime, workSummary, notes, watermarkNonce } = req.body;

    let recordTime = nowWIB();
    const serverNow = nowWIB();
    if (clientTime) {
      const parsed = new Date(clientTime);
      if (!isNaN(parsed.getTime())) {
        if (getWibDateKey(parsed) !== getWibDateKey(serverNow)) {
          if (req.file?.path) fs.unlink(req.file.path, () => { });
          return res.status(400).json({
            code: 'stale_cross_day_sync',
            msg: `Data check-out offline dari tanggal ${getWibDateKey(parsed)} sudah kedaluwarsa. Silakan ajukan Klaim Lupa Check-Out.`,
          });
        }
        recordTime = parsed;
      }
    }

    const todayRange = wibDayRange(recordTime);
    const today = todayRange.start;

    const attendance = await Attendance.findOne({
      userId: req.user._id,
      date: { $gte: todayRange.start, $lte: todayRange.end },
    });

    if (!attendance) {
      return res.status(400).json({ msg: 'No check-in record found for today' });
    }

    if (attendance.checkOut?.time) {
      return res.status(400).json({ msg: 'Already checked out today' });
    }

    const isOffice = OFFICE_ROLES.includes(req.user.role) || attendance.category === 'office';
    if (!req.file) {
      return res.status(400).json({ msg: 'Foto selfie langsung wajib diambil untuk check-out. Foto lama tidak diperbolehkan.' });
    }
    const photoCheck = await verifyFreshUniqueAttendancePhoto(req.file.path, Attendance, req.user._id);
    if (!photoCheck.valid) {
      return res.status(400).json({ msg: photoCheck.msg });
    }

    let checkOutGeoPoint = undefined;
    let checkOutDistance = undefined;
    let checkOutGeofenceStatus = 'in_radius';

    if (lat && lng) {
      const numLat = Number(lat);
      const numLng = Number(lng);
      checkOutGeoPoint = {
        type: 'Point',
        coordinates: [numLng, numLat],
      };

      if (attendance.workType === 'WFH') {
        checkOutGeofenceStatus = 'exempt_wfh';
      } else if (attendance.workType === 'Dinas') {
        checkOutGeofenceStatus = 'exempt_dinas';
      } else if (isOffice || attendance.workType === 'WFO') {
        checkOutDistance = calculateDistanceMeters(numLat, numLng, HEAD_OFFICE.lat, HEAD_OFFICE.lng);
        if (checkOutDistance !== null && checkOutDistance <= HEAD_OFFICE.radiusMeters) {
          checkOutGeofenceStatus = 'in_radius';
        } else {
          checkOutGeofenceStatus = 'out_of_range';
        }
      }
    }

    attendance.checkOut = {
      time: recordTime,
      photo: req.file.path,
      photoHash: photoCheck.photoHash,
      photoDHash: photoCheck.photoDHash,
      location: lat && lng ? { lat: Number(lat), lng: Number(lng) } : undefined,
      geoPoint: checkOutGeoPoint,
      distanceToOffice: checkOutDistance,
      geofenceStatus: checkOutGeofenceStatus,
      watermarkNonce: watermarkNonce ? String(watermarkNonce).slice(0, 64) : undefined,
    };
    if (attendance.entrySource !== 'manual_override') {
      attendance.trustStatus = 'verified_camera';
    }

    if (workSummary) {
      attendance.workSummary = workSummary;
    }
    if (notes) {
      attendance.notes = attendance.notes ? `${attendance.notes} | ${notes}` : notes;
    }

    await attendance.save();
    await attendance.populate('userId', 'fullName role position profileImage');

    // Auto-close supervisor's sessions today if all workers have already left
    try {
      const todaySessions = await AttendanceSession.find({
        supervisorId: req.user._id,
        date: today,
        status: { $ne: 'closed' },
      });

      for (const sess of todaySessions) {
        const allWIds = [
          ...(sess.workerIds || []).map(id => id.toString()),
          ...(sess.lateWorkerIds || []).map(lw => (lw.workerId?._id || lw.workerId).toString()),
        ];
        const leftWIds = (sess.leaveRecords || []).map(lr => (lr.workerId?._id || lr.workerId).toString());
        if (allWIds.length > 0 && allWIds.every(id => leftWIds.includes(id))) {
          sess.status = 'closed';
          sess.closedAt = recordTime;
          sess.closedBy = req.user._id;
          await sess.save();
        }
      }
    } catch (sErr) {
      console.error('Auto close session on supervisor checkout error:', sErr);
    }

    res.json(attendance);
  } catch (error) {
    console.error('Check out error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/office-today - Get today's office and management staff presence overview
router.get('/office-today', auth, async (req, res) => {
  try {
    const todayRange = wibDayRange(nowWIB()) || wibDayRange();
    if (!todayRange) {
      return res.json({ staff: [], summary: { total: 0, present: 0, checkedOut: 0, absent: 0 } });
    }

    // Find all users who are office/management
    const officeUsers = await User.find({
      role: { $in: OFFICE_ROLES },
      isVerified: true,
    })
      .select('_id fullName username role position profileImage phone email')
      .sort({ fullName: 1 })
      .lean();

    const officeUserIds = officeUsers.map(u => u._id);

    // Fetch attendance for these users today or any attendance with category='office'
    const todayRecords = await Attendance.find({
      date: { $gte: todayRange.start, $lte: todayRange.end },
      $or: [
        { userId: { $in: officeUserIds } },
        { category: 'office' },
      ],
    })
      .populate('userId', '_id fullName username role position profileImage phone email')
      .lean();

    const recordMap = new Map();
    todayRecords.forEach(rec => {
      const uId = (rec.userId?._id || rec.userId)?.toString();
      if (uId) recordMap.set(uId, rec);
    });

    const staffList = officeUsers.map(u => {
      const record = recordMap.get(u._id.toString()) || null;
      return {
        user: u,
        record,
        status: record ? record.status : 'Absent',
        workType: record?.workType || (record ? 'WFO' : '-'),
        officeLocation: cleanOfficeLoc(record?.officeLocation) || '',
        checkInTime: record?.checkIn?.time || null,
        checkInPhoto: record?.checkIn?.photo || null,
        checkOutTime: record?.checkOut?.time || null,
        checkOutPhoto: record?.checkOut?.photo || null,
        workSummary: record?.workSummary || '',
        distanceToOffice: record?.checkIn?.distanceToOffice,
        geofenceStatus: record?.checkIn?.geofenceStatus,
      };
    });

    const summary = {
      totalOfficeStaff: officeUsers.length,
      present: staffList.filter(s => s.status === 'Present' || s.checkInTime).length,
      wfoCount: staffList.filter(s => s.workType === 'WFO' && s.checkInTime).length,
      wfhCount: staffList.filter(s => s.workType === 'WFH' && s.checkInTime).length,
      dinasCount: staffList.filter(s => s.workType === 'Dinas' && s.checkInTime).length,
      permitCount: staffList.filter(s => s.status === 'Permit').length,
      absentCount: staffList.filter(s => !s.checkInTime && s.status !== 'Permit').length,
    };

    res.json({ staff: staffList, summary, headOffice: HEAD_OFFICE });
  } catch (error) {
    console.error('Get office-today error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/recap-table - Tabular attendance recap for supervisors
router.get('/recap-table', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor', 'site_manager', 'admin_project', 'asset_admin'), async (req, res) => {
  try {
    const { startDate, endDate, projectId, search, page = 1, limit = 10, workforceType } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ msg: 'startDate and endDate are required' });
    }

    // 1. Build attendance query — timezone-aware parser keeps dates consistent with storage
    const gteDate = parseDateParam(startDate, false);
    const lteDate = parseDateParam(endDate, true);
    if (!gteDate || !lteDate) {
      return res.status(400).json({ msg: 'Invalid date format. Use YYYY-MM-DD.' });
    }

    await sweepIncompletePastCheckouts();
    const todayRange = wibDayRange(nowWIB());

    const attendanceQuery = {
      date: { $gte: gteDate, $lte: lteDate },
    };
    if (projectId) attendanceQuery.projectId = projectId;

    // 2. Fetch all attendance records in range with projection
    let allRecords = (await Attendance.find(attendanceQuery)
      .select('userId date status entrySource trustStatus manualAdjustment forgotCheckoutClaim sessionId dailyRate hourlyRate overtimeHours overtimePay projectId overtimeProjectId checkIn.time checkIn.photo checkIn.isGroupPhoto checkOut.time notes workType officeLocation workSummary permit.reason paymentStatus category')
      .populate('userId', 'fullName role position')
      .populate('projectId', 'nama')
      .populate('overtimeProjectId', 'nama lokasi')
      .lean())
      .filter(a => a.userId); // Filter out records with deleted users

    // Workforce filtering (Office & Management vs Field Workforce)
    if (workforceType === 'office') {
      allRecords = allRecords.filter(a => isOfficeRecord(a));
    } else if (workforceType === 'field') {
      allRecords = allRecords.filter(a => !isOfficeRecord(a));
    }

    // 3. Generate date columns array
    const dateColumns = [];
    const start = new Date(startDate);
    const end = new Date(endDate);
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      dateColumns.push(d.toISOString().split('T')[0]);
    }

    // 4. Group by userId and pivot into worker x date grid (SSOT: deduplicated by worker & date)
    const deduplicatedRecords = deduplicateAttendanceRecords(allRecords);
    const workerMap = {};
    deduplicatedRecords.forEach(record => {
      const userObj = record.userId && typeof record.userId === 'object' ? record.userId : null;
      const uid = (userObj?._id || record.userId || '').toString();
      if (!uid) return;

      const fullName = (userObj?.fullName || 'Tanpa Nama').trim();
      const initials = (fullName || 'U')
        .split(/\s+/)
        .filter(Boolean)
        .map(n => n[0])
        .join('')
        .substring(0, 2)
        .toUpperCase() || 'U';
      const role = userObj?.role || 'worker';
      const position = userObj?.position || role;

      if (!workerMap[uid]) {
        workerMap[uid] = {
          userId: uid,
          fullName,
          initials,
          role,
          position,
          dailyRate: record.dailyRate || 0,
          days: {},
          totalScore: 0,
          totalOvertimeHours: 0,
        };
      }
      // We can use wibDayRange logic directly or Intl object to get WIB date string
      const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(record.date));
      const isOtOnly = isOvertimeOnlyRecord(record);
      const isIncompletePast = !isOtOnly && isIncompletePastCheckoutRecord(record, todayRange?.start);
      const trustStatus = resolveTrustStatus(record, todayRange?.start);

      let score = 0;
      if (isOtOnly) {
        score = 0;
      } else if (isIncompletePast) {
        score = 0.5;
      } else if (record.status === 'Present') {
        score = 1;
      } else if (record.status === 'Late') {
        score = 0.5;
      } else if (record.status === 'Half-day') {
        score = 0.5;
      } else if (record.status === 'Absent') {
        score = 0;
      } else if (record.status === 'Permit') {
        score = 0;
      }

      // Calculate overtime hours for this record using standard dailyRate / 8
      let overtimeHours = 0;
      if (record.overtimeHours !== undefined && record.overtimeHours !== null && record.overtimeHours > 0) {
        overtimeHours = record.overtimeHours;
      } else if (record.overtimePay > 0 && record.hourlyRate > 0) {
        overtimeHours = Math.round((record.overtimePay / record.hourlyRate) * 10) / 10;
      } else if (record.overtimePay > 0 && record.dailyRate > 0) {
        overtimeHours = Math.round((record.overtimePay / (record.dailyRate / 8)) * 10) / 10;
      }

      workerMap[uid].days[dateKey] = {
        attendanceId: record._id,
        status: isOtOnly ? 'OvertimeOnly' : record.status,
        score,
        overtimeHours,
        checkInTime: record.checkIn?.time,
        checkOutTime: record.checkOut?.time,
        hasCheckInPhoto: Boolean(record.checkIn?.photo),
        entrySource: record.entrySource || (record.sessionId ? 'group_session' : 'self_camera'),
        trustStatus,
        manualAdjustment: record.manualAdjustment || null,
        forgotCheckoutClaim: record.forgotCheckoutClaim || null,
        projectId: record.projectId?._id || record.projectId,
        projectName: record.projectId?.nama,
        overtimeProjectId: record.overtimeProjectId?._id || record.overtimeProjectId,
        overtimeProjectName: record.overtimeProjectId?.nama,
        dailyRate: isIncompletePast ? Math.round((record.dailyRate || 0) / 2) : (record.dailyRate || 0),
        overtimePay: record.overtimePay || 0,
        notes: record.notes || '',
        workType: record.workType || '',
        officeLocation: cleanOfficeLoc(record.officeLocation) || '',
        workSummary: record.workSummary || '',
        permitReason: record.permit?.reason || '',
      };
      workerMap[uid].totalScore += score;
      if (record.dailyRate > 0) workerMap[uid].dailyRate = record.dailyRate;

      // Accumulate overtime hours per worker
      workerMap[uid].totalOvertimeHours += overtimeHours;
    });

    // 5. Convert to array and format total
    let workers = Object.values(workerMap).map(w => ({
      ...w,
      totalOvertimeHours: Math.round((w.totalOvertimeHours || 0) * 10) / 10,
      total: `${w.totalScore % 1 === 0 ? w.totalScore : w.totalScore.toFixed(1)}/${dateColumns.length}`,
    }));

    // 6. Apply search filter
    if (search) {
      const searchLower = search.toLowerCase();
      workers = workers.filter(w =>
        (w.fullName && w.fullName.toLowerCase().includes(searchLower)) ||
        (w.position && w.position.toLowerCase().includes(searchLower))
      );
    }

    // 7. Sort by fullName
    workers.sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));

    // 8. Calculate summary BEFORE pagination with accurate status weighting
    const totalWorkforce = workers.length;
    const totalPossibleDays = totalWorkforce * dateColumns.length;
    const totalActualScore = workers.reduce((sum, w) => sum + w.totalScore, 0);
    const avgAttendance = totalPossibleDays > 0 ? Math.round((totalActualScore / totalPossibleDays) * 1000) / 10 : 0;
    const pendingPayroll = deduplicatedRecords
      .filter(r => (r.paymentStatus || 'Unpaid') === 'Unpaid')
      .reduce((sum, r) => {
        if (r.status === 'Absent' || r.status === 'Permit') return sum;
        const isOtOnly = isOvertimeOnlyRecord(r);
        const isIncompletePast = !isOtOnly && isIncompletePastCheckoutRecord(r, todayRange?.start);
        const daily = isOtOnly ? 0 : (isIncompletePast ? Math.round((r.dailyRate || 0) / 2) : (r.dailyRate || 0));
        const ot = r.overtimePay || 0;
        return sum + daily + ot;
      }, 0);
    const totalOvertimeHours = Math.round(workers.reduce((sum, w) => sum + (w.totalOvertimeHours || 0), 0) * 10) / 10;

    // 9. Paginate
    const pageNum = parseInt(page);
    const limitNum = parseInt(limit);
    const total = workers.length;
    const paginatedWorkers = workers.slice((pageNum - 1) * limitNum, pageNum * limitNum);

    res.json({
      workers: paginatedWorkers,
      dateColumns,
      summary: {
        totalWorkforce,
        avgAttendance,
        siteTarget: 90,
        pendingPayroll,
        totalOvertimeHours,
        payrollCycleStart: startDate,
        payrollCycleEnd: endDate,
      },
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    console.error('Get attendance recap-table error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/recap-table/export-excel
router.get('/recap-table/export-excel', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor', 'site_manager', 'admin_project', 'asset_admin'), async (req, res) => {
  try {
    const ExcelJS = require('exceljs');
    const { startDate, endDate, projectId, search, workforceType } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({ msg: 'startDate and endDate are required' });
    }

    // Timezone-aware date bounds match how records are stored by getTodayStart()
    const attendanceQuery = {
      date: {
        $gte: parseDateParam(startDate, false),
        $lte: parseDateParam(endDate, true),
      },
    };
    if (projectId) attendanceQuery.projectId = projectId;

    await sweepIncompletePastCheckouts();
    const todayRange = wibDayRange(nowWIB());

    let allRecords = (await Attendance.find(attendanceQuery)
      .select('userId date status entrySource trustStatus manualAdjustment forgotCheckoutClaim sessionId dailyRate hourlyRate overtimeHours overtimePay projectId overtimeProjectId checkIn.time checkIn.photo checkIn.isGroupPhoto checkOut.time notes workType officeLocation workSummary permit.reason paymentStatus category')
      .populate('userId', 'fullName role position')
      .populate('projectId', 'nama')
      .lean())
      .filter(a => a.userId); // Filter out records with deleted users

    // Workforce filtering (Office & Management vs Field Workforce)
    if (workforceType === 'office') {
      allRecords = allRecords.filter(a => isOfficeRecord(a));
    } else if (workforceType === 'field') {
      allRecords = allRecords.filter(a => !isOfficeRecord(a));
    }

    const dateColumns = [];
    const start = new Date(startDate);
    const end = new Date(endDate);
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      dateColumns.push(d.toISOString().split('T')[0]);
    }

    const deduplicatedRecords = deduplicateAttendanceRecords(allRecords);
    const workerMap = {};
    deduplicatedRecords.forEach(record => {
      const userObj = record.userId && typeof record.userId === 'object' ? record.userId : null;
      const uid = (userObj?._id || record.userId || '').toString();
      if (!uid) return;

      const fullName = (userObj?.fullName || 'Tanpa Nama').trim();
      const role = userObj?.role || 'worker';
      const position = userObj?.position || role;

      if (!workerMap[uid]) {
        workerMap[uid] = {
          fullName,
          position,
          dailyRate: record.dailyRate || 0,
          days: {},
          totalScore: 0,
          trustAuditNotes: [],
        };
      }
      const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(record.date));
      const isOtOnly = isOvertimeOnlyRecord(record);
      const isIncompletePast = !isOtOnly && isIncompletePastCheckoutRecord(record, todayRange?.start);
      const trustStatus = resolveTrustStatus(record, todayRange?.start);

      let score = 0;
      if (isOtOnly) score = 0;
      else if (isIncompletePast) score = 0.5;
      else if (record.status === 'Present') score = 1;
      else if (record.status === 'Late' || record.status === 'Half-day') score = 0.5;

      let cellLabel = record.status;
      if (isOtOnly) {
        cellLabel = `OT Only (${record.overtimeHours || 0}h)`;
      } else if (isIncompletePast) {
        cellLabel = `${record.status} (Lupa CO 0.5x)`;
        workerMap[uid].trustAuditNotes.push(`${dateKey}: Lupa Check-Out (0.5x)`);
      } else if (trustStatus === 'manual_override') {
        const actor = record.manualAdjustment?.adjustedByName || 'Supervisor';
        cellLabel = `${record.status} [Manual: ${actor}]`;
        workerMap[uid].trustAuditNotes.push(
          `${dateKey}: Manual Override oleh ${actor} (${record.manualAdjustment?.reason || '-'})`
        );
      }

      workerMap[uid].days[dateKey] = cellLabel;
      workerMap[uid].totalScore += score;
      if (record.dailyRate > 0) workerMap[uid].dailyRate = record.dailyRate;
    });

    let workers = Object.values(workerMap);
    if (search) {
      const searchLower = search.toLowerCase();
      workers = workers.filter(w =>
        (w.fullName && w.fullName.toLowerCase().includes(searchLower)) ||
        (w.position && w.position.toLowerCase().includes(searchLower))
      );
    }
    workers.sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Attendance Recap');

    // Define columns
    const columns = [
      { header: 'No', key: 'no', width: 5 },
      { header: 'Nama (Worker Name)', key: 'fullName', width: 25 },
      { header: 'Jabatan', key: 'position', width: 20 },
      { header: 'Upah Harian', key: 'dailyRate', width: 15 },
    ];

    dateColumns.forEach(date => {
      columns.push({ header: date, key: date, width: 12 });
    });

    columns.push({ header: 'Total', key: 'total', width: 10 });
    columns.push({ header: 'Sumber & Audit Verifikasi', key: 'auditVerification', width: 38 });
    sheet.columns = columns;

    // Style header
    sheet.getRow(1).font = { bold: true };
    sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };

    // Fill data
    workers.forEach((worker, index) => {
      const rowData = {
        no: index + 1,
        fullName: worker.fullName,
        position: worker.position,
        dailyRate: worker.dailyRate,
        total: `${worker.totalScore}/${dateColumns.length}`,
        auditVerification:
          worker.trustAuditNotes && worker.trustAuditNotes.length > 0
            ? worker.trustAuditNotes.join(' | ')
            : 'Verified Camera / Session',
      };

      dateColumns.forEach(date => {
        rowData[date] = worker.days[date] || '-';
      });

      sheet.addRow(rowData);
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=attendance-recap-${startDate}-to-${endDate}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('Export excel error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/attendance/:id/rate - Update rate/wage (supervisor only)
router.put('/:id/rate', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor'), async (req, res) => {
  try {
    const { dailyRate, wageType, overtimePay, projectId, overtimeProjectId } = req.body;

    let attendance = await Attendance.findById(req.params.id);
    if (!attendance) return res.status(404).json({ msg: 'Record not found' });

    if (attendance.paymentStatus === 'Paid') {
      return res.status(400).json({ msg: 'Tidak dapat mengubah presensi yang sudah berstatus LUNAS (Paid)' });
    }

    if (projectId !== undefined) {
      attendance.projectId = (projectId && mongoose.Types.ObjectId.isValid(projectId)) ? projectId : null;
    }
    if (overtimeProjectId !== undefined) {
      attendance.overtimeProjectId = (overtimeProjectId && mongoose.Types.ObjectId.isValid(overtimeProjectId)) ? overtimeProjectId : null;
    }

    // Basic Wage Type update
    if (wageType) {
      const wageMultipliers = {
        'daily': 1,
        'overtime_1.5': 1.5,
        'overtime_2': 2,
        'overtime': 1,
      };
      attendance.wageType = wageType;
      attendance.wageMultiplier = wageMultipliers[wageType] || 1;
    }

    // Rate calculation (SSOT: hourlyRate = Math.round(dailyRate / 8))
    if (dailyRate !== undefined) {
      const rate = Number(dailyRate);
      attendance.dailyRate = rate;
      attendance.hourlyRate = Math.round(rate / 8);
    }

    // Calculate Overtime Pay
    // Priority: 1. Manual Override (from body) 2. Auto-calculation (if wageType is overtime)
    if (overtimePay !== undefined) {
      attendance.overtimePay = Number(overtimePay);
      if (req.body.overtimeHours !== undefined) {
        attendance.overtimeHours = Number(req.body.overtimeHours);
      } else if (attendance.hourlyRate > 0) {
        attendance.overtimeHours = Math.round((attendance.overtimePay / attendance.hourlyRate) * 10) / 10;
      }
    } else if (attendance.wageType && attendance.wageType.startsWith('overtime') && attendance.checkIn?.time && attendance.checkOut?.time) {
      const hours = Math.max(0, (new Date(attendance.checkOut.time) - new Date(attendance.checkIn.time)) / (1000 * 60 * 60));
      attendance.overtimeHours = Math.round(hours * 10) / 10;
      const hrRate = attendance.hourlyRate || Math.round((attendance.dailyRate || 0) / 8);
      attendance.overtimePay = Math.round(attendance.overtimeHours * hrRate * (attendance.wageMultiplier || 1));
    } else {
      // If not overtime type and no manual override, default to 0
      attendance.overtimePay = 0;
      attendance.overtimeHours = 0;
    }

    await attendance.save();
    await attendance.populate('projectId', 'nama lokasi');
    await attendance.populate('overtimeProjectId', 'nama lokasi');
    res.json(attendance);
  } catch (error) {
    console.error('Update rate error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/attendance/quick-overtime - Quickly record/adjust overtime at a specific project calculated from baseline
router.post('/quick-overtime', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor', 'site_manager', 'admin_project', 'asset_admin'), async (req, res) => {
  try {
    const {
      userId,
      date, // YYYY-MM-DD
      attendanceId,
      overtimeProjectId,
      overtimeHours,
      multiplier = 1,
      customPay,
      notes,
    } = req.body;

    if (!userId && !attendanceId) {
      return res.status(400).json({ msg: 'userId or attendanceId is required' });
    }

    const otHours = Math.max(0, Number(overtimeHours) || 0);
    if (otHours <= 0) {
      return res.status(400).json({ msg: 'overtimeHours must be greater than 0' });
    }

    let record = null;
    let startOfTargetDay = null;
    let endOfTargetDay = null;
    if (attendanceId) {
      record = await Attendance.findById(attendanceId);
    } else if (userId && date) {
      startOfTargetDay = parseDateParam(date, false);
      endOfTargetDay = parseDateParam(date, true);
      if (startOfTargetDay && endOfTargetDay) {
        const matchingRecords = await Attendance.find({
          userId,
          date: { $gte: startOfTargetDay, $lte: endOfTargetDay },
        }).sort({ createdAt: 1 });
        if (matchingRecords.length > 0) {
          record = matchingRecords[0];
          if (record.paymentStatus === 'Paid') {
            return res.status(400).json({ msg: 'Tidak dapat mengubah presensi yang sudah berstatus LUNAS (Paid)' });
          }
          // Clean up duplicates if any
          if (matchingRecords.length > 1) {
            for (let i = 1; i < matchingRecords.length; i++) {
              if (matchingRecords[i].paymentStatus !== 'Paid') {
                await Attendance.findByIdAndDelete(matchingRecords[i]._id);
              }
            }
          }
        }
      }
    }

    if (record && record.paymentStatus === 'Paid') {
      return res.status(400).json({ msg: 'Tidak dapat mengubah presensi yang sudah berstatus LUNAS (Paid)' });
    }

    const targetUserId = userId || record?.userId;
    const worker = await User.findById(targetUserId).select('fullName dailyRate');
    if (!worker) return res.status(404).json({ msg: 'Worker not found' });

    // Baseline calculation: use existing dailyRate on record or worker's baseline dailyRate (SSOT: dailyRate / 8)
    const baselineDailyRate = (record?.dailyRate && record.dailyRate > 0)
      ? record.dailyRate
      : (worker.dailyRate && worker.dailyRate > 0 ? worker.dailyRate : 150000);
    const hourlyRate = Math.round(baselineDailyRate / 8);

    const calculatedPay = (customPay !== undefined && Number(customPay) >= 0)
      ? Number(customPay)
      : Math.round(otHours * hourlyRate * (Number(multiplier) || 1));

    const validOtProjId = (overtimeProjectId && mongoose.Types.ObjectId.isValid(overtimeProjectId))
      ? overtimeProjectId
      : null;

    if (record) {
      record.overtimeHours = otHours;
      record.overtimePay = calculatedPay;
      record.overtimeProjectId = validOtProjId || record.projectId;
      record.wageType = 'overtime';
      record.wageMultiplier = Number(multiplier) || 1;
      record.hourlyRate = hourlyRate;
      if (notes) {
        record.notes = record.notes ? `${record.notes} | ${notes}` : notes;
      }
      await record.save();
    } else {
      const targetDate = startOfTargetDay || (date ? parseDateParam(date, false) : getTodayStart());
      record = new Attendance({
        userId: targetUserId,
        date: targetDate,
        status: 'Present',
        entrySource: 'overtime_only',
        trustStatus: 'overtime_only',
        workType: 'Project',
        dailyRate: 0, // No full-day attendance on regular project, overtime only
        hourlyRate,
        overtimeHours: otHours,
        overtimePay: calculatedPay,
        projectId: validOtProjId,
        overtimeProjectId: validOtProjId,
        wageType: 'overtime',
        wageMultiplier: Number(multiplier) || 1,
        paymentStatus: 'Unpaid',
        notes: notes || 'Lembur proyek',
      });
      await record.save();
    }

    await record.populate('userId', 'fullName role position profileImage');
    await record.populate('projectId', 'nama lokasi');
    await record.populate('overtimeProjectId', 'nama lokasi');

    res.json({
      success: true,
      record,
      calculatedPay,
      baselineDailyRate,
      hourlyRate,
      otHours,
    });
  } catch (error) {
    console.error('Quick overtime error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/attendance/pay - Mark records as Paid (supervisor only)
router.post('/pay', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor'), async (req, res) => {
  try {
    const { attendanceIds } = req.body; // Array of IDs

    if (!attendanceIds || !Array.isArray(attendanceIds) || attendanceIds.length === 0) {
      return res.status(400).json({ msg: 'No records selected' });
    }

    await Attendance.updateMany(
      { _id: { $in: attendanceIds } },
      {
        $set: {
          paymentStatus: 'Paid',
          paidAt: nowWIB()
        }
      }
    );

    res.json({ msg: 'Payment status updated' });
  } catch (error) {
    console.error('Payment update error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/attendance/:id/invalidate - Supervisor invalidates accidental check-in
// Sets status to Absent or Permit and clears check-in/check-out data
router.put('/:id/invalidate', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor', 'asset_admin'), async (req, res) => {
  try {
    const { newStatus, reason } = req.body;

    if (!['Absent', 'Permit'].includes(newStatus)) {
      return res.status(400).json({ msg: 'newStatus must be "Absent" or "Permit"' });
    }

    const attendance = await Attendance.findById(req.params.id);
    if (!attendance) return res.status(404).json({ msg: 'Attendance record not found' });

    if (attendance.paymentStatus === 'Paid') {
      return res.status(400).json({ msg: 'Tidak dapat mengubah presensi yang sudah berstatus LUNAS (Paid)' });
    }

    // Clear check-in and check-out data
    attendance.checkIn = undefined;
    attendance.checkOut = undefined;

    // Set new status and reset wage/overtime fields
    attendance.status = newStatus;
    attendance.dailyRate = 0;
    attendance.overtimeHours = 0;
    attendance.overtimePay = 0;

    // If invalidated as Permit, attach a minimal permit record with the reason
    if (newStatus === 'Permit') {
      attendance.permit = {
        reason: reason || 'Invalidated by supervisor',
        status: 'Approved', // auto-approved since supervisor is doing this
      };
    } else {
      // Clear any existing permit data
      attendance.permit = undefined;
    }

    // Audit trail
    attendance.invalidatedBy = req.user._id;
    attendance.invalidatedAt = nowWIB();
    attendance.invalidatedReason = reason || 'Accidental check-in invalidated by supervisor';

    await attendance.save();

    res.json({
      msg: `Attendance invalidated as ${newStatus}`,
      attendance,
    });
  } catch (error) {
    console.error('Invalidate attendance error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/attendance/incomplete-claims - Get current user's unclosed past check-ins & pending team claims
router.get('/incomplete-claims', auth, async (req, res) => {
  try {
    await sweepIncompletePastCheckouts();
    const todayRange = wibDayRange(nowWIB());
    const lookbackStart = new Date((todayRange?.start || new Date()).getTime() - 14 * 24 * 60 * 60 * 1000);

    const myIncompleteRecords = await Attendance.find({
      userId: req.user._id,
      date: { $gte: lookbackStart, $lt: todayRange.start },
      $or: [
        { trustStatus: 'incomplete_checkout' },
        {
          status: { $in: ['Present', 'Late'] },
          'checkIn.time': { $exists: true, $ne: null },
          'checkOut.time': { $exists: false },
          sessionId: { $exists: false },
          entrySource: { $nin: ['group_session', 'manual_override', 'overtime_only', 'permit'] },
        },
      ],
      'forgotCheckoutClaim.status': { $ne: 'Approved' },
    })
      .populate('projectId', 'nama lokasi')
      .sort({ date: -1 })
      .lean();

    const reviewerRoles = [
      'owner',
      'president_director',
      'operational_director',
      'director',
      'supervisor',
      'site_manager',
      'admin_project',
      'asset_admin',
    ];
    let pendingTeamClaims = [];
    if (reviewerRoles.includes(req.user.role)) {
      pendingTeamClaims = await Attendance.find({
        'forgotCheckoutClaim.status': 'Pending',
      })
        .populate('userId', 'fullName username role position profileImage')
        .populate('projectId', 'nama lokasi')
        .sort({ 'forgotCheckoutClaim.requestedAt': -1, date: -1 })
        .limit(50)
        .lean();
    }

    res.json({
      myIncompleteRecords,
      pendingTeamClaims,
    });
  } catch (error) {
    console.error('Get incomplete-claims error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/attendance/:id/claim-checkout - Worker submits next-day Forgot-Checkout Claim
router.post('/:id/claim-checkout', auth, async (req, res) => {
  try {
    const { requestedCheckOutTime, workSummary, reason } = req.body;
    const attendance = await Attendance.findById(req.params.id);
    if (!attendance) {
      return res.status(404).json({ msg: 'Data presensi tidak ditemukan.' });
    }

    if (attendance.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ msg: 'Anda hanya dapat mengajukan klaim untuk presensi Anda sendiri.' });
    }

    if (!attendance.checkIn?.time) {
      return res.status(400).json({ msg: 'Presensi ini tidak memiliki data Check-In.' });
    }
    if (attendance.checkOut?.time && attendance.forgotCheckoutClaim?.status === 'Approved') {
      return res.status(400).json({ msg: 'Presensi ini sudah memiliki Check-Out yang terverifikasi.' });
    }

    const cleanSummary = typeof workSummary === 'string' ? workSummary.trim() : '';
    const cleanReason = typeof reason === 'string' ? reason.trim() : '';
    if (cleanSummary.length < 5) {
      return res.status(400).json({ msg: 'Ringkasan pekerjaan hari tersebut wajib diisi (minimal 5 karakter).' });
    }
    if (cleanReason.length < 5) {
      return res.status(400).json({ msg: 'Alasan lupa check-out wajib diisi (minimal 5 karakter).' });
    }

    const dateKey = getWibDateKey(attendance.date);
    let parsedOutTime = null;
    if (typeof requestedCheckOutTime === 'string' && /^\d{1,2}:\d{2}$/.test(requestedCheckOutTime.trim())) {
      const [h, m] = requestedCheckOutTime.trim().split(':').map(Number);
      const padH = String(h).padStart(2, '0');
      const padM = String(m).padStart(2, '0');
      parsedOutTime = new Date(`${dateKey}T${padH}:${padM}:00+07:00`);
    } else if (requestedCheckOutTime) {
      const candidate = new Date(requestedCheckOutTime);
      if (!isNaN(candidate.getTime())) parsedOutTime = candidate;
    }

    if (!parsedOutTime || isNaN(parsedOutTime.getTime())) {
      return res.status(400).json({ msg: 'Jam check-out aktual wajib diisi (format HH:MM).' });
    }

    if (parsedOutTime.getTime() <= new Date(attendance.checkIn.time).getTime()) {
      return res.status(400).json({ msg: 'Jam check-out harus setelah jam check-in.' });
    }

    attendance.trustStatus = 'incomplete_checkout';
    attendance.forgotCheckoutClaim = {
      status: 'Pending',
      requestedCheckOutTime: parsedOutTime,
      workSummary: cleanSummary,
      reason: cleanReason,
      requestedAt: nowWIB(),
    };
    await attendance.save();

    notifyByRole(
      ['owner', 'president_director', 'operational_director', 'director', 'supervisor', 'site_manager'],
      {
        type: 'general',
        title: 'Klaim Lupa Check-Out Baru',
        message: `${req.user.fullName} mengajukan klaim lupa check-out untuk tanggal ${dateKey} (Jam pulang: ${requestedCheckOutTime}).`,
        data: { attendanceId: attendance._id.toString() },
      },
      req.user._id.toString()
    ).catch(() => { });

    res.json({
      msg: 'Klaim Lupa Check-Out berhasil diajukan dan menunggu verifikasi atasan.',
      attendance,
    });
  } catch (error) {
    console.error('Claim forgot checkout error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/attendance/:id/review-checkout-claim - Supervisor/Director approves or rejects Forgot-Checkout Claim with Step-Up Auth
router.put(
  '/:id/review-checkout-claim',
  auth,
  authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor', 'site_manager', 'admin_project', 'asset_admin'),
  async (req, res) => {
    try {
      const { action, reviewNotes, passphrase, totpCode } = req.body;
      if (!['approve', 'reject'].includes(action)) {
        return res.status(400).json({ msg: 'Action harus berupa "approve" atau "reject".' });
      }

      const attendance = await Attendance.findById(req.params.id).populate('userId', 'fullName role dailyRate');
      if (!attendance) {
        return res.status(404).json({ msg: 'Data presensi tidak ditemukan.' });
      }

      if (
        attendance.userId?._id?.toString() === req.user._id.toString() &&
        req.user.role !== 'owner'
      ) {
        return res.status(403).json({ msg: 'Anda tidak dapat menyetujui klaim lupa check-out milik sendiri.' });
      }

      const approverDoc = await User.findById(req.user._id).select(
        '+password +twoFactorSecretEnc +twoFactorBackupCodes +stepUpFailedAttempts +stepUpLockedUntil'
      );
      const stepUp = await verifyStepUpAuth(approverDoc, { passphrase, totpCode });
      if (!stepUp.verified) {
        return res.status(stepUp.status || 401).json({ msg: stepUp.msg });
      }

      const claim = attendance.forgotCheckoutClaim || {};
      if (action === 'approve') {
        const outTime = claim.requestedCheckOutTime || new Date(`${getWibDateKey(attendance.date)}T17:00:00+07:00`);
        if (!attendance.checkOut) attendance.checkOut = {};
        attendance.checkOut.time = outTime;
        if (claim.workSummary) {
          attendance.workSummary = claim.workSummary;
        }
        attendance.trustStatus = 'verified_camera';
        attendance.forgotCheckoutClaim = {
          ...claim.toObject?.() || claim,
          status: 'Approved',
          reviewedBy: req.user._id,
          reviewedByName: req.user.fullName,
          reviewedByRole: req.user.role,
          reviewedAt: nowWIB(),
          reviewNotes: reviewNotes || 'Disetujui melalui verifikasi Step-Up',
          authMethod: stepUp.method,
        };
      } else {
        attendance.trustStatus = 'incomplete_checkout';
        attendance.forgotCheckoutClaim = {
          ...claim.toObject?.() || claim,
          status: 'Rejected',
          reviewedBy: req.user._id,
          reviewedByName: req.user.fullName,
          reviewedByRole: req.user.role,
          reviewedAt: nowWIB(),
          reviewNotes: reviewNotes || 'Ditolak oleh atasan',
          authMethod: stepUp.method,
        };
      }

      await attendance.save();

      try {
        await AuditLog.create({
          action: action === 'approve' ? 'APPROVE_FORGOT_CHECKOUT_CLAIM' : 'REJECT_FORGOT_CHECKOUT_CLAIM',
          module: 'attendance',
          method: 'PUT',
          endpoint: `/api/attendance/${attendance._id}/review-checkout-claim`,
          actorId: req.user._id,
          actorName: req.user.fullName,
          actorUsername: req.user.username,
          actorRole: req.user.role,
          entityType: 'Attendance',
          entityId: attendance._id.toString(),
          summary: `${req.user.fullName} (${stepUp.method.toUpperCase()}) ${action === 'approve' ? 'menyetujui' : 'menolak'} klaim lupa check-out ${attendance.userId?.fullName || ''}`,
          statusCode: 200,
          success: true,
        });
      } catch (e) {
        console.error('AuditLog review-checkout-claim error:', e.message);
      }

      res.json({
        msg: action === 'approve'
          ? 'Klaim Lupa Check-Out disetujui. Skor kehadiran penuh (1.0x) telah dipulihkan.'
          : 'Klaim Lupa Check-Out ditolak. Presensi tetap tercatat Incomplete (0.5x).',
        attendance,
      });
    } catch (error) {
      console.error('Review forgot checkout claim error:', error);
      res.status(500).json({ msg: 'Server error' });
    }
  }
);

// PUT /api/attendance/recap-table/adjust - Step-Up verified attendance adjustment for recap matrix
router.put('/recap-table/adjust', auth, authorize('owner', 'president_director', 'operational_director', 'director', 'supervisor', 'site_manager', 'admin_project', 'asset_admin'), async (req, res) => {
  try {
    const {
      userId,
      date,
      status,
      overtimeHours,
      checkInTime,
      checkOutTime,
      projectId,
      overtimeProjectId,
      dailyRate,
      notes,
      reason,
      passphrase,
      totpCode,
    } = req.body;

    if (!userId || !date) {
      return res.status(400).json({ msg: 'userId and date are required' });
    }

    const cleanReason = typeof (reason || notes) === 'string' ? String(reason || notes).trim() : '';
    if (cleanReason.length < 5) {
      return res.status(400).json({
        msg: 'Alasan perubahan presensi manual wajib diisi (minimal 5 karakter) untuk jejak audit.',
      });
    }

    const approverDoc = await User.findById(req.user._id).select(
      '+password +twoFactorSecretEnc +twoFactorBackupCodes +stepUpFailedAttempts +stepUpLockedUntil'
    );
    const stepUp = await verifyStepUpAuth(approverDoc, { passphrase, totpCode });
    if (!stepUp.verified) {
      return res.status(stepUp.status || 401).json({ msg: stepUp.msg });
    }

    const validStatuses = ['Present', 'Late', 'Half-day', 'Absent', 'Permit'];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({ msg: `Status must be one of: ${validStatuses.join(', ')}` });
    }

    const startOfTargetDay = parseDateParam(date, false);
    const endOfTargetDay = parseDateParam(date, true);

    if (!startOfTargetDay || !endOfTargetDay) {
      return res.status(400).json({ msg: 'Invalid date format (YYYY-MM-DD expected)' });
    }

    const existingRecords = await Attendance.find({
      userId,
      date: { $gte: startOfTargetDay, $lte: endOfTargetDay },
    });
    let record = existingRecords[0] || null;
    if (record && record.paymentStatus === 'Paid') {
      return res.status(400).json({ msg: 'Tidak dapat mengubah presensi yang sudah berstatus LUNAS (Paid)' });
    }
    if (existingRecords.length > 1) {
      const extraIds = existingRecords.slice(1).filter(r => r.paymentStatus !== 'Paid').map(r => r._id);
      if (extraIds.length > 0) {
        await Attendance.deleteMany({ _id: { $in: extraIds } });
      }
    }

    const targetUser = await User.findById(userId).select('fullName role dailyRate');
    const existingRate = record?.dailyRate || 0;
    const userDailyRate = (dailyRate !== undefined && Number(dailyRate) >= 0)
      ? Number(dailyRate)
      : (existingRate > 0 ? existingRate : (targetUser?.dailyRate || 120000));
    // SSOT OT Formula: hourlyRate = dailyRate / 8 (e.g. 120.000 / 8 = 15.000), overtimePay = otHours * hourlyRate
    const userHourlyRate = userDailyRate > 0 ? Math.round(userDailyRate / 8) : 15000;
    const otHours = Math.max(0, Number(overtimeHours) || 0);
    const calculatedOtPay = Math.round(otHours * userHourlyRate);

    // Parse checkIn and checkOut Date objects in WIB timezone
    let checkInDate = null;
    let checkOutDate = null;

    const previousStatus = record?.status || 'None';
    const targetStatus = status || record?.status || 'Present';
    if (['Present', 'Late', 'Half-day'].includes(targetStatus)) {
      const inTimeStr = checkInTime || (targetStatus === 'Late' ? '09:30' : '08:00');
      const outTimeStr = checkOutTime || (targetStatus === 'Half-day' ? '12:00' : '17:00');

      if (/^\d{1,2}:\d{2}$/.test(inTimeStr)) {
        const [h, m] = inTimeStr.split(':').map(Number);
        const padH = String(h).padStart(2, '0');
        const padM = String(m).padStart(2, '0');
        checkInDate = new Date(`${date}T${padH}:${padM}:00+07:00`);
      }
      if (/^\d{1,2}:\d{2}$/.test(outTimeStr)) {
        const [h, m] = outTimeStr.split(':').map(Number);
        const padH = String(h).padStart(2, '0');
        const padM = String(m).padStart(2, '0');
        checkOutDate = new Date(`${date}T${padH}:${padM}:00+07:00`);
      }
    }

    const manualAdjustmentData = {
      adjustedBy: req.user._id,
      adjustedByName: req.user.fullName,
      adjustedByRole: req.user.role,
      adjustedAt: nowWIB(),
      reason: cleanReason,
      authMethod: stepUp.method,
      previousStatus,
    };

    const effectiveNotes = notes !== undefined ? notes : cleanReason;

    if (record) {
      if (status) record.status = status;
      record.date = startOfTargetDay; // Normalize to WIB day start
      record.entrySource = 'manual_override';
      record.trustStatus = targetStatus === 'Permit' ? 'permit' : 'manual_override';
      record.manualAdjustment = manualAdjustmentData;
      record.dailyRate = targetStatus === 'Absent' ? 0 : (targetStatus === 'Half-day' ? Math.round(userDailyRate / 2) : userDailyRate);
      record.hourlyRate = userHourlyRate;
      record.overtimeHours = targetStatus === 'Absent' ? 0 : otHours;
      record.overtimePay = targetStatus === 'Absent' ? 0 : calculatedOtPay;
      record.wageType = otHours > 0 ? 'overtime' : 'daily';
      record.wageMultiplier = 1;

      if (projectId !== undefined) {
        record.projectId = (projectId && mongoose.Types.ObjectId.isValid(projectId)) ? projectId : null;
      }
      if (overtimeProjectId !== undefined) {
        record.overtimeProjectId = (overtimeProjectId && mongoose.Types.ObjectId.isValid(overtimeProjectId)) ? overtimeProjectId : null;
      }
      if (effectiveNotes !== undefined) {
        record.notes = effectiveNotes;
      }

      if (targetStatus === 'Absent') {
        record.checkIn = undefined;
        record.checkOut = undefined;
      } else if (targetStatus === 'Permit') {
        record.checkIn = undefined;
        record.checkOut = undefined;
        record.permit = {
          reason: cleanReason || 'Izin / Sakit via Rekapitulasi',
          status: 'Approved',
        };
      } else {
        if (!record.checkIn) record.checkIn = {};
        if (checkInDate) record.checkIn.time = checkInDate;

        if (!record.checkOut) record.checkOut = {};
        if (checkOutDate) record.checkOut.time = checkOutDate;
      }

      record.invalidatedBy = undefined;
      record.invalidatedAt = undefined;
      await record.save();
    } else {
      record = new Attendance({
        userId,
        date: startOfTargetDay,
        status: targetStatus,
        entrySource: 'manual_override',
        trustStatus: targetStatus === 'Permit' ? 'permit' : 'manual_override',
        manualAdjustment: manualAdjustmentData,
        dailyRate: targetStatus === 'Absent' ? 0 : (targetStatus === 'Half-day' ? Math.round(userDailyRate / 2) : userDailyRate),
        hourlyRate: userHourlyRate,
        overtimeHours: targetStatus === 'Absent' ? 0 : otHours,
        overtimePay: targetStatus === 'Absent' ? 0 : calculatedOtPay,
        wageType: otHours > 0 ? 'overtime' : 'daily',
        wageMultiplier: 1,
        paymentStatus: 'Unpaid',
        projectId: (projectId && mongoose.Types.ObjectId.isValid(projectId)) ? projectId : undefined,
        overtimeProjectId: (overtimeProjectId && mongoose.Types.ObjectId.isValid(overtimeProjectId)) ? overtimeProjectId : undefined,
        notes: effectiveNotes || undefined,
        permit: targetStatus === 'Permit' ? {
          reason: cleanReason || 'Izin / Sakit via Rekapitulasi',
          status: 'Approved',
        } : undefined,
        checkIn: ['Present', 'Late', 'Half-day'].includes(targetStatus) && checkInDate ? {
          time: checkInDate,
        } : undefined,
        checkOut: ['Present', 'Late', 'Half-day'].includes(targetStatus) && checkOutDate ? {
          time: checkOutDate,
        } : undefined,
      });
      await record.save();
    }

    try {
      await AuditLog.create({
        action: 'MANUAL_RECAP_ATTENDANCE_ADJUST',
        module: 'attendance',
        method: 'PUT',
        endpoint: '/api/attendance/recap-table/adjust',
        actorId: req.user._id,
        actorName: req.user.fullName,
        actorUsername: req.user.username,
        actorRole: req.user.role,
        entityType: 'Attendance',
        entityId: record._id.toString(),
        summary: `Manual Override Presensi (${stepUp.method.toUpperCase()}): ${req.user.fullName} mengubah status ${targetUser?.fullName || userId} pada ${date} (${previousStatus} -> ${targetStatus}). Alasan: ${cleanReason}`,
        statusCode: 200,
        success: true,
      });
    } catch (auditErr) {
      console.error('AuditLog manual recap adjust error:', auditErr.message);
    }

    const populatedRecord = await Attendance.findById(record._id)
      .populate('userId', 'fullName role position profileImage')
      .populate('projectId', 'nama lokasi')
      .populate('overtimeProjectId', 'nama lokasi');

    res.json({
      msg: 'Attendance adjusted successfully',
      record: populatedRecord,
    });
  } catch (error) {
    console.error('Adjust attendance error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Legacy POST /api/attendance - for backwards compatibility

router.post('/', auth, uploadLimiter, upload.single('photo'), async (req, res) => {
  try {
    const { wageType, projectId, lat, lng } = req.body;

    const todayRange = wibDayRange(nowWIB()) || wibDayRange();
    if (!todayRange) {
      return res.status(500).json({ msg: 'Gagal mendeteksi tanggal sistem' });
    }
    const today = todayRange.start;

    let attendance = await Attendance.findOne({
      userId: req.user._id,
      date: { $gte: todayRange.start, $lte: todayRange.end },
    });

    if (attendance && attendance.checkIn?.time) {
      return res.status(400).json({ msg: 'Already checked in today' });
    }

    const wageMultipliers = {
      'daily': 1,
      'overtime_1.5': 1.5,
      'overtime_2': 2,
      'overtime': 1,
    };

    if (!req.file) {
      return res.status(400).json({ msg: 'Foto selfie langsung wajib dilampirkan untuk check-in. Foto lama atau URL tidak diperbolehkan.' });
    }
    const photoCheck = await verifyFreshUniqueAttendancePhoto(req.file.path, Attendance, req.user._id);
    if (!photoCheck.valid) {
      return res.status(400).json({ msg: photoCheck.msg });
    }
    const checkInPhoto = req.file.path;

    const checkInData = {
      time: nowWIB(),
      photo: checkInPhoto,
      photoHash: photoCheck.photoHash,
      photoDHash: photoCheck.photoDHash,
      location: lat && lng ? { lat: Number(lat), lng: Number(lng) } : undefined,
    };

    if (attendance) {
      attendance.checkIn = checkInData;
      attendance.wageType = wageType || 'daily';
      attendance.wageMultiplier = wageMultipliers[wageType] || 1;
    } else {
      attendance = new Attendance({
        userId: req.user._id,
        date: today,
        checkIn: checkInData,
        wageType: wageType || 'daily',
        wageMultiplier: wageMultipliers[wageType] || 1,
        projectId: projectId || undefined,
        status: 'Present',
      });
    }

    await attendance.save();
    await attendance.populate('userId', 'fullName');

    res.status(201).json(attendance);
  } catch (error) {
    console.error('Check in error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

router.runForgotCheckoutReminderJob = runForgotCheckoutReminderJob;
router.sweepIncompletePastCheckouts = sweepIncompletePastCheckouts;

module.exports = router;


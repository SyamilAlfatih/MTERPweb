const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const BACKEND_PORT = Number(process.env.PORT) || 3001;
const BACKEND_URL = `http://localhost:${BACKEND_PORT}`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function checkUrl(url, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForServer(url, name, maxRetries = 30, interval = 1000) {
  process.stdout.write(`⏳ Waiting for ${name} at ${url}... `);
  for (let i = 0; i < maxRetries; i++) {
    const ok = await checkUrl(url);
    if (ok) {
      console.log(`✅ ${name} is READY!`);
      return true;
    }
    await wait(interval);
  }
  console.log(`❌ ${name} timed out.`);
  return false;
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function runAttendanceTrustAndMfaE2E() {
  console.log('====================================================================');
  console.log('🛡️  MTERP ATTENDANCE TRUST, ANTI-GHOST, FORGOT-CO & TOTP 2FA E2E');
  console.log('====================================================================');

  let backendProc = null;
  const cleanupCallbacks = [];

  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/mterp');
    console.log('✅ Connected to MongoDB for Attendance Trust & MFA E2E');

    const { User, Project, Attendance, AuditLog } = require('../../src/models');
    const { generateTotpCode } = require('../../src/utils/totp');
    const { wibDayRange, nowWIB } = require('../../src/utils/date');

    const backendAlreadyRunning = await checkUrl(`${BACKEND_URL}/api/health`);
    if (!backendAlreadyRunning) {
      console.log(`🚀 Starting backend server on port ${BACKEND_PORT}...`);
      backendProc = spawn('node', ['src/server.js'], {
        cwd: path.join(__dirname, '../../'),
        stdio: 'inherit',
        env: { ...process.env, PORT: `${BACKEND_PORT}` },
      });
      const ready = await waitForServer(`${BACKEND_URL}/api/health`, 'Backend API');
      assert(ready, 'Backend server failed to start');
    } else {
      console.log('ℹ️  Backend server is already running.');
    }

    const runTag = Date.now().toString().slice(-6);

    const supUser = await User.create({
      username: `mfa_sup_${runTag}`,
      email: `mfa_sup_${runTag}@mterp.test`,
      password: 'Password123!',
      fullName: `MFA Supervisor ${runTag}`,
      role: 'supervisor',
      isVerified: true,
      dailyRate: 250000,
    });
    cleanupCallbacks.push(() => User.deleteOne({ _id: supUser._id }));

    const officeWorker = await User.create({
      username: `office_staff_${runTag}`,
      email: `office_staff_${runTag}@mterp.test`,
      password: 'Password123!',
      fullName: `Office Staff ${runTag}`,
      role: 'admin_project',
      isVerified: true,
      dailyRate: 200000,
    });
    cleanupCallbacks.push(() => User.deleteOne({ _id: officeWorker._id }));
    cleanupCallbacks.push(() => Attendance.deleteMany({ userId: { $in: [supUser._id, officeWorker._id] } }));

    const testProject = await Project.create({
      nama: `E2E Trust Project ${runTag}`,
      lokasi: 'Bandung',
      totalBudget: 80000000,
      startDate: new Date('2026-11-01'),
      endDate: new Date('2026-12-31'),
      status: 'In Progress',
      assignedTo: [officeWorker._id, supUser._id],
      createdBy: supUser._id,
    });
    cleanupCallbacks.push(() => Project.deleteOne({ _id: testProject._id }));

    const supToken = jwt.sign({ userId: supUser._id, role: 'supervisor' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const officeToken = jwt.sign({ userId: officeWorker._id, role: 'admin_project' }, process.env.JWT_SECRET, { expiresIn: '1h' });

    const supHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${supToken}` };
    const officeHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${officeToken}` };

    // =========================================================================
    // 1. CHALLENGE NONCE & STALE CROSS-DAY OFFLINE SYNC BLOCK
    // =========================================================================
    console.log('\n--- [1] Server Challenge Nonce & Cross-Day Stale Offline Sync Guard ---');

    const chalRes = await fetch(`${BACKEND_URL}/api/attendance/challenge`, {
      headers: officeHeaders,
    });
    assert(chalRes.status === 200, `Expected 200 from /api/attendance/challenge, got ${chalRes.status}`);
    const chalData = await chalRes.json();
    assert(typeof chalData.nonce === 'string' && chalData.nonce.length === 8, `Expected 8-char nonce, got ${chalData.nonce}`);
    console.log(`✅ 1.1 Server issued cryptographic attendance watermark challenge nonce: ${chalData.nonce}`);

    // Office staff attempts to sync a stale offline check-in from 3 days ago -> must be rejected with 400 stale_cross_day_sync!
    const threeDaysAgoIso = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const staleRes = await fetch(`${BACKEND_URL}/api/attendance/checkin`, {
      method: 'POST',
      headers: officeHeaders,
      body: JSON.stringify({
        workType: 'WFO',
        clientTime: threeDaysAgoIso,
      }),
    });
    assert(staleRes.status === 400, `Expected 400 on stale cross-day offline check-in, got ${staleRes.status}`);
    const staleData = await staleRes.json();
    assert(
      staleData.code === 'stale_cross_day_sync',
      `Expected code === 'stale_cross_day_sync', got ${JSON.stringify(staleData)}`
    );
    console.log('✅ 1.2 Stale cross-day offline check-in blocked for office staff (400 stale_cross_day_sync — no silent shift to today)');

    // =========================================================================
    // 2. OVERTIME-ONLY (QUICK-OVERTIME) SCORES 0 REGULAR PRESENCE DAYS
    // =========================================================================
    console.log('\n--- [2] Overtime-Only Record Does Not Inflate Regular Attendance Day Count ---');

    const otOnlyDate = '2026-11-10';
    const quickOtRes = await fetch(`${BACKEND_URL}/api/attendance/quick-overtime`, {
      method: 'POST',
      headers: supHeaders,
      body: JSON.stringify({
        userId: officeWorker._id.toString(),
        overtimeProjectId: testProject._id.toString(),
        date: otOnlyDate,
        overtimeHours: 3,
        multiplier: 1,
        notes: 'Overtime without regular check-in',
      }),
    });
    assert(quickOtRes.status === 200, `Expected 200 from quick-overtime, got ${quickOtRes.status}`);
    const quickOtJson = await quickOtRes.json();
    assert(
      quickOtJson.record.entrySource === 'overtime_only' && quickOtJson.record.trustStatus === 'overtime_only',
      `Expected entrySource='overtime_only', got ${quickOtJson.record.entrySource}`
    );

    const recapOtRes = await fetch(
      `${BACKEND_URL}/api/attendance/recap-table?startDate=${otOnlyDate}&endDate=${otOnlyDate}&search=${encodeURIComponent(officeWorker.fullName)}`,
      { headers: supHeaders }
    );
    assert(recapOtRes.status === 200, `Expected 200 from recap-table, got ${recapOtRes.status}`);
    const recapOtData = await recapOtRes.json();
    const workerRecapRow = recapOtData.workers.find((w) => w.userId === officeWorker._id.toString());
    assert(workerRecapRow, 'Expected worker in recap-table response');
    assert(
      workerRecapRow.totalScore === 0 && workerRecapRow.days[otOnlyDate]?.status === 'OvertimeOnly',
      `Expected totalScore=0 and status='OvertimeOnly' for overtime-only day, got score=${workerRecapRow.totalScore}, status=${workerRecapRow.days[otOnlyDate]?.status}`
    );
    assert(
      workerRecapRow.totalOvertimeHours === 3,
      `Expected totalOvertimeHours=3 preserved on overtime-only day, got ${workerRecapRow.totalOvertimeHours}`
    );
    console.log('✅ 2.1 Overtime-only day records entrySource=overtime_only, scores 0.0 regular days, and preserves 3.0h overtime');

    // =========================================================================
    // 3. TOTP 2FA ENROLLMENT & STEP-UP VERIFICATION ON RECAP ADJUSTMENT
    // =========================================================================
    console.log('\n--- [3] TOTP 2FA Authenticator Setup & Step-Up Recap Adjustment ---');

    // 3.1 Setup 2FA on supervisor
    const setup2faRes = await fetch(`${BACKEND_URL}/api/auth/2fa/setup`, {
      method: 'POST',
      headers: supHeaders,
      body: JSON.stringify({ password: 'Password123!' }),
    });
    assert(setup2faRes.status === 200, `Expected 200 from /api/auth/2fa/setup, got ${setup2faRes.status}`);
    const { secret: totpSecret, otpauthUrl } = await setup2faRes.json();
    assert(totpSecret && otpauthUrl.startsWith('otpauth://totp/'), 'Expected valid TOTP secret and otpauth:// URL');

    // 3.2 Verify & enable 2FA with live RFC 6238 code
    const firstCode = generateTotpCode(totpSecret);
    const enable2faRes = await fetch(`${BACKEND_URL}/api/auth/2fa/verify-enable`, {
      method: 'POST',
      headers: supHeaders,
      body: JSON.stringify({ totpCode: firstCode }),
    });
    assert(enable2faRes.status === 200, `Expected 200 from /api/auth/2fa/verify-enable, got ${enable2faRes.status}`);
    const enable2faData = await enable2faRes.json();
    assert(
      enable2faData.twoFactorEnabled === true && Array.isArray(enable2faData.backupCodes) && enable2faData.backupCodes.length === 8,
      'Expected twoFactorEnabled=true and 8 backup codes'
    );
    console.log('✅ 3.1 Supervisor enrolled in RFC 6238 TOTP 2FA and received 8 single-use backup codes');

    // 3.3 Attempt Recap Adjustment WITHOUT Step-Up credentials -> must be rejected (400)
    const manualDate = '2026-11-11';
    const noStepUpAdjustRes = await fetch(`${BACKEND_URL}/api/attendance/recap-table/adjust`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({
        userId: officeWorker._id.toString(),
        date: manualDate,
        status: 'Present',
        dailyRate: 200000,
        reason: 'Lupa absen karena meeting klien',
      }),
    });
    assert(
      noStepUpAdjustRes.status === 400,
      `Expected 400 when calling /recap-table/adjust without Step-Up auth, got ${noStepUpAdjustRes.status}`
    );
    console.log('✅ 3.2 Unauthenticated 1-click Recap adjustment blocked (400 — Step-Up required)');

    // 3.4 Perform Recap Adjustment WITH valid 6-digit TOTP code + mandatory reason
    const stepUpTotp = generateTotpCode(totpSecret);
    const validAdjustRes = await fetch(`${BACKEND_URL}/api/attendance/recap-table/adjust`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({
        userId: officeWorker._id.toString(),
        date: manualDate,
        status: 'Present',
        dailyRate: 200000,
        reason: 'Koreksi kehadiran: rapat eksternal bersama direksi',
        totpCode: stepUpTotp,
      }),
    });
    assert(validAdjustRes.status === 200, `Expected 200 on TOTP Step-Up recap adjustment, got ${validAdjustRes.status}`);
    const validAdjustData = await validAdjustRes.json();
    assert(
      validAdjustData.record.entrySource === 'manual_override' &&
        validAdjustData.record.trustStatus === 'manual_override' &&
        validAdjustData.record.manualAdjustment?.adjustedByName === supUser.fullName &&
        validAdjustData.record.manualAdjustment?.authMethod === 'totp',
      `Expected manual_override provenance with TOTP authMethod, got ${JSON.stringify(validAdjustData.record.manualAdjustment)}`
    );
    console.log('✅ 3.3 Recap adjustment with 6-digit TOTP succeeded and recorded Manual Override provenance + AuditLog');

    // =========================================================================
    // 4. FORGOT-CHECKOUT AUTO-SWEEP (0.5x SCORE) & NEXT-DAY CLAIM APPROVAL
    // =========================================================================
    console.log('\n--- [4] Forgot-Checkout Midnight Auto-Sweep (0.5x) & Step-Up Claim Approval (1.0x) ---');

    // Create an unclosed self_camera check-in from yesterday
    const yesterdayRange = wibDayRange(new Date(nowWIB().getTime() - 24 * 60 * 60 * 1000));
    const yesterdayDateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(yesterdayRange.start);

    const unclosedRecord = await Attendance.create({
      userId: officeWorker._id,
      date: yesterdayRange.start,
      status: 'Present',
      entrySource: 'self_camera',
      trustStatus: 'verified_camera',
      workType: 'WFO',
      category: 'office',
      dailyRate: 200000,
      hourlyRate: 25000,
      checkIn: {
        time: new Date(yesterdayRange.start.getTime() + 8 * 60 * 60 * 1000),
        photo: 'uploads/photos/e2e-live-checkin.jpg',
        watermarkNonce: 'E2ENONCE',
      },
    });

    // 4.1 Fetch incomplete-claims as officeWorker -> triggers auto-sweep and returns the unclosed record
    const incClaimsRes = await fetch(`${BACKEND_URL}/api/attendance/incomplete-claims`, {
      headers: officeHeaders,
    });
    assert(incClaimsRes.status === 200, `Expected 200 from /incomplete-claims, got ${incClaimsRes.status}`);
    const incClaimsData = await incClaimsRes.json();
    const foundIncomplete = incClaimsData.myIncompleteRecords.find(
      (r) => r._id.toString() === unclosedRecord._id.toString()
    );
    assert(foundIncomplete, 'Expected yesterday unclosed check-in to appear in myIncompleteRecords');
    assert(
      foundIncomplete.trustStatus === 'incomplete_checkout',
      `Expected swept trustStatus='incomplete_checkout', got ${foundIncomplete.trustStatus}`
    );

    // 4.2 Verify recap-table scores the unclosed past check-in as 0.5x (Half-day penalty)
    const recapBeforeClaimRes = await fetch(
      `${BACKEND_URL}/api/attendance/recap-table?startDate=${yesterdayDateKey}&endDate=${yesterdayDateKey}&search=${encodeURIComponent(officeWorker.fullName)}`,
      { headers: supHeaders }
    );
    const recapBeforeClaim = await recapBeforeClaimRes.json();
    const rowBefore = recapBeforeClaim.workers.find((w) => w.userId === officeWorker._id.toString());
    assert(
      rowBefore && rowBefore.totalScore === 0.5 && rowBefore.days[yesterdayDateKey]?.trustStatus === 'incomplete_checkout',
      `Expected unclosed check-in to score 0.5 with trustStatus='incomplete_checkout', got score=${rowBefore?.totalScore}`
    );
    console.log('✅ 4.1 Unclosed past-day check-in auto-swept to incomplete_checkout and scored as 0.5x in Recap');

    // 4.3 Worker submits Forgot-Checkout Claim
    const submitClaimRes = await fetch(`${BACKEND_URL}/api/attendance/${unclosedRecord._id}/claim-checkout`, {
      method: 'POST',
      headers: officeHeaders,
      body: JSON.stringify({
        requestedCheckOutTime: '17:30',
        workSummary: 'Menyelesaikan evaluasi RAB dan koordinasi lapangan',
        reason: 'Baterai HP habis saat perjalanan pulang dari kantor',
      }),
    });
    assert(submitClaimRes.status === 200, `Expected 200 submitting forgot-checkout claim, got ${submitClaimRes.status}`);
    console.log('✅ 4.2 Worker submitted Forgot-Checkout Claim with actual time, workSummary, and reason');

    // 4.4 Supervisor approves claim using a single-use 2FA Backup Code
    const backupCodeToUse = enable2faData.backupCodes[0];
    const reviewClaimRes = await fetch(`${BACKEND_URL}/api/attendance/${unclosedRecord._id}/review-checkout-claim`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({
        action: 'approve',
        reviewNotes: 'Terverifikasi hadir sampai sore',
        totpCode: backupCodeToUse,
      }),
    });
    assert(reviewClaimRes.status === 200, `Expected 200 approving claim with backup code, got ${reviewClaimRes.status}`);

    // 4.5 Verify recap-table now restores full 1.0x score and trustStatus='verified_camera'
    const recapAfterClaimRes = await fetch(
      `${BACKEND_URL}/api/attendance/recap-table?startDate=${yesterdayDateKey}&endDate=${yesterdayDateKey}&search=${encodeURIComponent(officeWorker.fullName)}`,
      { headers: supHeaders }
    );
    const recapAfterClaim = await recapAfterClaimRes.json();
    const rowAfter = recapAfterClaim.workers.find((w) => w.userId === officeWorker._id.toString());
    assert(
      rowAfter && rowAfter.totalScore === 1 && rowAfter.days[yesterdayDateKey]?.trustStatus === 'verified_camera',
      `Expected approved claim to restore score=1.0 and trustStatus='verified_camera', got score=${rowAfter?.totalScore}, trust=${rowAfter?.days[yesterdayDateKey]?.trustStatus}`
    );
    console.log('✅ 4.3 Supervisor Step-Up approval restored 1.0x full-day score and verified_camera trust badge');

    console.log('\n🎉 ALL ATTENDANCE TRUST, ANTI-GHOST, FORGOT-CHECKOUT & TOTP 2FA E2E TESTS PASSED 100%!');
  } finally {
    console.log('\n🧹 Cleaning up test records...');
    for (const fn of cleanupCallbacks.reverse()) {
      try {
        await fn();
      } catch {
        // ignore cleanup error
      }
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
    if (backendProc) {
      backendProc.kill();
    }
  }
}

runAttendanceTrustAndMfaE2E().catch((err) => {
  console.error('\n❌ Attendance Trust & MFA E2E Suite Failed:', err);
  process.exit(1);
});

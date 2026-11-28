const express = require('express');
const http = require('http');
const mongoose = require('mongoose');

// Create test express app
const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Mock auth middleware to supply a valid test user
const mockUser = {
  _id: new mongoose.Types.ObjectId(),
  username: 'testworker',
  role: 'site_manager',
  fullName: 'Test Worker Photo Mandatory',
};

// Override auth middleware for testing
const authMiddleware = require('../src/middleware/auth');
authMiddleware.auth = (req, res, next) => {
  req.user = mockUser;
  next();
};

const attendanceRouter = require('../src/routes/attendance');
app.use('/api/attendance', attendanceRouter);

const server = http.createServer(app);

async function runTests() {
  await mongoose.connect('mongodb://localhost:27017/mterp');
  console.log('✅ Connected to MongoDB');

  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://localhost:${port}/api/attendance`;
  console.log(`🧪 Test server running on ${baseUrl}`);

  let failed = false;

  // Test 1: POST /api/attendance/checkin without photo must return 400
  console.log('\n--- Test 1: Check-In without photo must return 400 Bad Request ---');
  try {
    const res = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: new mongoose.Types.ObjectId().toString(),
        clientTime: new Date().toISOString(),
      }),
    });
    const data = await res.json();
    console.log(`Status: ${res.status}, Body:`, data);
    if (
      res.status === 400 &&
      data.msg &&
      (data.msg.includes('Foto bukti kehadiran wajib dilampirkan') ||
        data.msg.includes('Foto selfie langsung wajib dilampirkan'))
    ) {
      console.log('✅ Test 1 PASSED: Rejected check-in with mandatory photo error.');
    } else {
      console.error('❌ Test 1 FAILED: Expected 400 with photo mandatory msg');
      failed = true;
    }
  } catch (err) {
    console.error('❌ Test 1 ERROR:', err);
    failed = true;
  }

  // Test 2: POST /api/attendance (legacy) without photo must return 400
  console.log('\n--- Test 2: Legacy Check-In without photo must return 400 Bad Request ---');
  try {
    const res = await fetch(`${baseUrl}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: new mongoose.Types.ObjectId().toString(),
      }),
    });
    const data = await res.json();
    console.log(`Status: ${res.status}, Body:`, data);
    if (
      res.status === 400 &&
      data.msg &&
      (data.msg.includes('Foto bukti kehadiran wajib dilampirkan') ||
        data.msg.includes('Foto selfie langsung wajib dilampirkan'))
    ) {
      console.log('✅ Test 2 PASSED: Rejected legacy check-in with mandatory photo error.');
    } else {
      console.error('❌ Test 2 FAILED: Expected 400 with photo mandatory msg');
      failed = true;
    }
  } catch (err) {
    console.error('❌ Test 2 ERROR:', err);
    failed = true;
  }

  const todayDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
  const todayMorningWib = `${todayDateStr}T09:00:00.000+07:00`;

  // Test 3: POST /api/attendance/checkin with photoUrl (legacy URL without live file) must be rejected (400)
  console.log('\n--- Test 3: Check-In with legacy photoUrl (no live file) is rejected with 400 ---');
  try {
    const res = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: new mongoose.Types.ObjectId().toString(),
        clientTime: todayMorningWib,
        photoUrl: 'uploads/attendance/selfie-test.jpg',
      }),
    });
    const data = await res.json();
    console.log(`Status: ${res.status}, Body:`, data);
    if (res.status === 400 && data.msg && data.msg.includes('Foto selfie langsung wajib dilampirkan')) {
      console.log('✅ Test 3 PASSED: Legacy photoUrl check-in properly rejected in favor of live selfie.');
    } else {
      console.error('❌ Test 3 FAILED: Unexpected response:', data);
      failed = true;
    }
  } catch (err) {
    console.error('❌ Test 3 ERROR:', err);
    failed = true;
  }

  // Test 4: POST /api/attendance/checkin with a solid-black/blank image must return 400
  console.log('\n--- Test 4: Blank/Solid-black selfie upload must return 400 Bad Request ---');
  try {
    const sharp = require('sharp');
    const blankBuffer = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .jpeg()
      .toBuffer();

    const form = new FormData();
    form.append('projectId', new mongoose.Types.ObjectId().toString());
    form.append('clientTime', todayMorningWib);
    form.append('photo', new Blob([blankBuffer], { type: 'image/jpeg' }), 'blank.jpg');

    const res = await fetch(`${baseUrl}/checkin`, {
      method: 'POST',
      body: form,
    });
    const data = await res.json();
    console.log(`Status: ${res.status}, Body:`, data);
    if (res.status === 400 && data.msg && data.msg.includes('wajah terlihat jelas')) {
      console.log('✅ Test 4 PASSED: Rejected solid-black/blank selfie image.');
    } else {
      console.error('❌ Test 4 FAILED: Expected 400 blank selfie rejection');
      failed = true;
    }
  } catch (err) {
    console.error('❌ Test 4 ERROR:', err);
    failed = true;
  }

  await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();

  if (failed) {
    console.error('\n❌ SOME TESTS FAILED');
    process.exitCode = 1;
  } else {
    console.log('\n🎉 ALL MANDATORY PHOTO VALIDATION TESTS PASSED 100%!');
  }
}

runTests();

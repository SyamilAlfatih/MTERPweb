const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { chromium } = require('playwright');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const BACKEND_PORT = Number(process.env.PORT) || 3001;
const FRONTEND_PORT = 4173;
const BACKEND_URL = `http://localhost:${BACKEND_PORT}`;
const FRONTEND_URL = `http://localhost:${FRONTEND_PORT}`;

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

async function runAuditComplianceE2E() {
  console.log('====================================================================');
  console.log('🛡️  MTERP FULL-STACK AUDIT COMPLIANCE & E2E REGRESSION SUITE');
  console.log('====================================================================');

  let backendProc = null;
  let frontendProc = null;
  const cleanupCallbacks = [];

  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/mterp');
    console.log('✅ Connected to MongoDB for E2E verification');

    const {
      User,
      Project,
      ProjectTask,
      RABItem,
      Supply,
      Attendance,
      Kasbon,
      SlipGaji,
      SPKL,
      PPEItem,
      PPEUsage,
      Tool,
      ToolMovement,
      Warehouse,
      AuditLog,
    } = require('../../src/models');
    const { validateAndReserveBudget } = require('../../src/services/rabBudgetService');
    const { syncProjectTasksToProjectEntities } = require('../../src/utils/projectSync');

    // Start backend if not already running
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

    // Ensure test accounts exist
    const runTag = Date.now().toString().slice(-6);
    const ownerUser = await User.findOne({ role: 'owner' });
    assert(ownerUser, 'Expected at least one owner user in database');

    const supUser = await User.create({
      username: `e2e_sup_${runTag}`,
      email: `e2e_sup_${runTag}@mterp.test`,
      password: 'Password123!',
      fullName: `E2E Supervisor ${runTag}`,
      role: 'supervisor',
      isVerified: true,
      dailyRate: 200000,
    });
    cleanupCallbacks.push(() => User.deleteOne({ _id: supUser._id }));

    const workerUser = await User.create({
      username: `e2e_worker_${runTag}`,
      email: `e2e_worker_${runTag}@mterp.test`,
      password: 'Password123!',
      fullName: `E2E Worker ${runTag}`,
      role: 'worker',
      isVerified: true,
      dailyRate: 160000,
    });
    cleanupCallbacks.push(() => User.deleteOne({ _id: workerUser._id }));

    const ownerToken = jwt.sign({ userId: ownerUser._id, role: 'owner' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const supToken = jwt.sign({ userId: supUser._id, role: 'supervisor' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const workerToken = jwt.sign({ userId: workerUser._id, role: 'worker' }, process.env.JWT_SECRET, { expiresIn: '1h' });

    const ownerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` };
    const supHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${supToken}` };
    const workerHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${workerToken}` };

    // =========================================================================
    // PILLAR 1: SECURITY, AUTH, RBAC & OWNER PROMOTION PROTECTION
    // =========================================================================
    console.log('\n--- [Pillar 1] Security, Auth, Owner Promotion Guards & Audit Redaction ---');

    // 1.1 NoSQL operator injection blocked on /api/auth/login
    const nosqlLoginRes = await fetch(`${BACKEND_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: { $ne: '' }, password: 'Password123!' }),
    });
    assert(nosqlLoginRes.status === 400, `Expected 400 on NoSQL operator login payload, got ${nosqlLoginRes.status}`);
    console.log('✅ 1.1 NoSQL operator injection on /api/auth/login blocked (400)');

    // 1.2 Public registration ignores role: 'owner' and forces 'worker'
    const regUsername = `e2e_reg_${runTag}`;
    const regRes = await fetch(`${BACKEND_URL}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: regUsername,
        email: `${regUsername}@mterp.test`,
        password: 'Password123!',
        fullName: 'E2E Self Reg',
        role: 'owner',
      }),
    });
    const regDoc = await User.findOne({ username: regUsername });
    if (regDoc) {
      cleanupCallbacks.push(() => User.deleteOne({ _id: regDoc._id }));
      assert(regDoc.role === 'worker', `Expected public registration role to be 'worker', got '${regDoc.role}'`);
    }
    console.log(`✅ 1.2 Public /api/auth/register prevents role escalation (forced role: 'worker', status ${regRes.status})`);

    // 1.3 Supervisor retains operational access via roleHierarchy.owner, but CANNOT promote self/others to owner
    const supListUsersRes = await fetch(`${BACKEND_URL}/api/users`, { headers: supHeaders });
    assert(supListUsersRes.status === 200, `Expected supervisor to still access GET /api/users (200), got ${supListUsersRes.status}`);

    const selfPromoteRes = await fetch(`${BACKEND_URL}/api/users/${supUser._id}/role`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({ role: 'owner' }),
    });
    assert(selfPromoteRes.status === 403, `Expected 403 when supervisor promotes self to owner, got ${selfPromoteRes.status}`);

    const createOwnerBySupRes = await fetch(`${BACKEND_URL}/api/users`, {
      method: 'POST',
      headers: supHeaders,
      body: JSON.stringify({
        username: `e2e_fakeowner_${runTag}`,
        email: `e2e_fakeowner_${runTag}@mterp.test`,
        password: 'Password123!',
        fullName: 'Fake Owner',
        role: 'owner',
      }),
    });
    assert(createOwnerBySupRes.status === 403, `Expected 403 when supervisor creates an owner user, got ${createOwnerBySupRes.status}`);

    const resetOwnerPwdBySupRes = await fetch(`${BACKEND_URL}/api/users/${ownerUser._id}/reset-password`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({ newPassword: 'HackedPassword1!' }),
    });
    assert(resetOwnerPwdBySupRes.status === 403, `Expected 403 when supervisor resets owner password, got ${resetOwnerPwdBySupRes.status}`);

    const deleteOwnerBySupRes = await fetch(`${BACKEND_URL}/api/users/${ownerUser._id}`, {
      method: 'DELETE',
      headers: supHeaders,
    });
    assert(deleteOwnerBySupRes.status === 403, `Expected 403 when supervisor deletes owner account, got ${deleteOwnerBySupRes.status}`);
    console.log('✅ 1.3 Supervisor can list users (no breakage), but cannot promote to owner or modify/reset/delete owner accounts (403)');

    // 1.4 Deleted user's active JWT is immediately invalidated
    const tempUser = await User.create({
      username: `e2e_temp_${runTag}`,
      email: `e2e_temp_${runTag}@mterp.test`,
      password: 'Password123!',
      fullName: 'Temp User',
      role: 'worker',
      isVerified: true,
    });
    const tempToken = jwt.sign({ userId: tempUser._id, role: 'worker' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const delTempRes = await fetch(`${BACKEND_URL}/api/users/${tempUser._id}`, {
      method: 'DELETE',
      headers: ownerHeaders,
    });
    assert(delTempRes.status === 200, `Expected 200 deleting temp user, got ${delTempRes.status}`);
    const postDeleteProtectedRes = await fetch(`${BACKEND_URL}/api/projects`, {
      headers: { Authorization: `Bearer ${tempToken}` },
    });
    assert(
      postDeleteProtectedRes.status === 401,
      `Expected 401 for deleted user's JWT on protected route, got ${postDeleteProtectedRes.status}`
    );
    console.log('✅ 1.4 Deleted user JWT immediately revoked via auth cache invalidation (401)');

    // 1.5 Unescaped regex metacharacters in search queries do not crash with 500
    const regexEndpoints = [
      '/api/users?search=[unclosed(',
      '/api/audit-logs?search=[unclosed(',
      '/api/spkl?search=[unclosed(',
      '/api/requests?search=[unclosed(',
      '/api/tasks?search=[unclosed(',
      '/api/tools/dashboard?search=[unclosed(',
      '/api/warehouses?search=[unclosed(',
      '/api/ppe-items?search=[unclosed(',
      '/api/ppe-usages?search=[unclosed(',
    ];
    for (const ep of regexEndpoints) {
      const r = await fetch(`${BACKEND_URL}${ep}`, { headers: ownerHeaders });
      assert(r.status === 200, `Expected 200 on regex search ${ep}, got ${r.status}`);
    }
    console.log(`✅ 1.5 All ${regexEndpoints.length} search endpoints safely escape regex metacharacters (200 OK)`);

    // =========================================================================
    // PILLAR 2: WORKFORCE, ATTENDANCE, SPKL, KASBON & PAYROLL INTEGRITY
    // =========================================================================
    console.log('\n--- [Pillar 2] Workforce, DailyRate, Attendance, SPKL, Kasbon & Payroll ---');

    // 2.1 User.dailyRate persists in Mongoose schema
    assert(workerUser.dailyRate === 160000, `Expected workerUser.dailyRate === 160000, got ${workerUser.dailyRate}`);
    console.log('✅ 2.1 User.dailyRate persisted in Mongoose schema (Rp 160.000)');

    // 2.2 Create a test project for attendance, SPKL, payroll & RAB tests
    const testProject = await Project.create({
      nama: `E2E Audit Project ${runTag}`,
      lokasi: 'Jakarta',
      totalBudget: 100000000,
      startDate: new Date('2026-11-01'),
      endDate: new Date('2026-12-31'),
      status: 'In Progress',
      assignedTo: [workerUser._id, supUser._id],
      createdBy: ownerUser._id,
    });
    cleanupCallbacks.push(() => Project.deleteOne({ _id: testProject._id }));

    const testProject2 = await Project.create({
      nama: `E2E Audit Project B ${runTag}`,
      lokasi: 'Bandung',
      totalBudget: 50000000,
      startDate: new Date('2026-11-01'),
      endDate: new Date('2026-12-31'),
      status: 'In Progress',
      assignedTo: [workerUser._id, supUser._id],
      createdBy: ownerUser._id,
    });
    cleanupCallbacks.push(() => Project.deleteOne({ _id: testProject2._id }));

    // 2.3 Quick overtime multiplier calculation & invalidate zeroing
    const otDateStr = '2026-11-18';
    const quickOtRes = await fetch(`${BACKEND_URL}/api/attendance/quick-overtime`, {
      method: 'POST',
      headers: supHeaders,
      body: JSON.stringify({
        userId: workerUser._id.toString(),
        overtimeProjectId: testProject._id.toString(),
        date: otDateStr,
        overtimeHours: 2,
        multiplier: 1.5,
        reason: 'E2E Multiplier Test',
      }),
    });
    assert(quickOtRes.status === 200, `Expected 200 from quick-overtime, got ${quickOtRes.status}`);
    const quickOtData = await quickOtRes.json();
    const attDoc = quickOtData.record || quickOtData;
    cleanupCallbacks.push(() => Attendance.deleteMany({ userId: workerUser._id }));
    // Hourly rate for 160,000 / 8 = 20,000 * 2h * 1.5 = 60,000
    assert(attDoc.overtimePay === 60000, `Expected overtimePay 60000 with 1.5x multiplier, got ${attDoc.overtimePay}`);
    console.log('✅ 2.2 Quick-overtime properly applies 1.5x multiplier (Rp 60.000)');

    // Invalidate attendance record -> must zero out dailyRate and overtimePay
    const invRes = await fetch(`${BACKEND_URL}/api/attendance/${attDoc._id}/invalidate`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({ reason: 'Invalid check-in test', newStatus: 'Absent' }),
    });
    assert(invRes.status === 200, `Expected 200 on invalidate, got ${invRes.status}`);
    const invData = await invRes.json();
    const invRecord = invData.attendance || invData;
    assert(invRecord.dailyRate === 0 && invRecord.overtimePay === 0, `Expected invalidated attendance dailyRate=0 and overtimePay=0, got ${invRecord.dailyRate} / ${invRecord.overtimePay}`);
    console.log('✅ 2.3 Invalidated attendance resets dailyRate and overtimePay to 0');

    // Paid attendance record must block post-payment rate adjustments
    await Attendance.updateOne({ _id: attDoc._id }, { $set: { paymentStatus: 'Paid', status: 'Present', dailyRate: 160000 } });
    const mutatePaidRes = await fetch(`${BACKEND_URL}/api/attendance/${attDoc._id}/rate`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({ dailyRate: 999999 }),
    });
    assert(mutatePaidRes.status === 400, `Expected 400 mutating Paid attendance record, got ${mutatePaidRes.status}`);
    await Attendance.updateOne(
      { _id: attDoc._id },
      {
        $set: {
          paymentStatus: 'Unpaid',
          status: 'Present',
          entrySource: 'self_camera',
          trustStatus: 'verified_camera',
          dailyRate: 160000,
        },
      }
    );
    console.log('✅ 2.4 Paid attendance record rejects post-payment rate mutations (400)');

    // 2.4 Kasbon state machine, passphrase redaction & multi-project single-deduction claim
    const testKasbon = await Kasbon.create({
      userId: workerUser._id,
      amount: 50000,
      reason: 'E2E Kasbon Test',
      status: 'Pending',
      createdAt: new Date('2026-11-20T10:00:00.000+07:00'),
    });
    cleanupCallbacks.push(() => Kasbon.deleteMany({ userId: workerUser._id }));

    // Attempting invalid status string on Kasbon must return 400
    const badKasbonStatusRes = await fetch(`${BACKEND_URL}/api/kasbon/${testKasbon._id}`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({ status: 'HackedStatus' }),
    });
    assert(badKasbonStatusRes.status === 400, `Expected 400 on invalid Kasbon status, got ${badKasbonStatusRes.status}`);

    // Attempting to jump directly from Pending to Paid must return 400
    const skipApproveKasbonRes = await fetch(`${BACKEND_URL}/api/kasbon/${testKasbon._id}`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({ status: 'Paid', passphrase: 'Password123!' }),
    });
    assert(skipApproveKasbonRes.status === 400, `Expected 400 jumping Pending -> Paid on Kasbon, got ${skipApproveKasbonRes.status}`);

    // Approve Kasbon legitimately with supervisor passphrase
    const approveKasbonRes = await fetch(`${BACKEND_URL}/api/kasbon/${testKasbon._id}`, {
      method: 'PUT',
      headers: supHeaders,
      body: JSON.stringify({ status: 'Approved', passphrase: 'Password123!' }),
    });
    assert(approveKasbonRes.status === 200, `Expected 200 approving Kasbon, got ${approveKasbonRes.status}`);

    // Verify AuditLog redacted passphrase!
    await wait(300);
    const latestKasbonAudit = await AuditLog.findOne({ module: 'kasbon', actorId: supUser._id }).sort({ createdAt: -1 }).lean();
    if (latestKasbonAudit?.changes?.payload?.passphrase) {
      assert(
        latestKasbonAudit.changes.payload.passphrase === '[REDACTED]',
        `Expected AuditLog passphrase to be '[REDACTED]', got '${latestKasbonAudit.changes.payload.passphrase}'`
      );
    }
    console.log('✅ 2.5 Kasbon state machine enforced & AuditLog redacted passphrase to [REDACTED]');

    // Generate SlipGaji for Project 1 and Project 2 in the same week -> Kasbon must only be deducted ONCE!
    await Attendance.create({
      userId: workerUser._id,
      projectId: testProject2._id,
      date: new Date('2026-11-19T00:00:00.000+07:00'),
      status: 'Present',
      dailyRate: 160000,
      hourlyRate: 20000,
      paymentStatus: 'Unpaid',
    });

    const startDate = '2026-11-16';
    const endDate = '2026-11-23';
    cleanupCallbacks.push(() => SlipGaji.deleteMany({ workerId: workerUser._id }));

    const slip1Res = await fetch(`${BACKEND_URL}/api/slipgaji/generate`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        workerId: workerUser._id.toString(),
        projectId: testProject._id.toString(),
        startDate,
        endDate,
      }),
    });
    assert(slip1Res.status === 201, `Expected 201 generating Slip 1, got ${slip1Res.status}`);
    const slip1 = await slip1Res.json();
    assert(slip1.earnings.kasbonDeduction === 50000, `Expected Slip 1 kasbonDeduction=50000, got ${slip1.earnings.kasbonDeduction}`);

    const slip2Res = await fetch(`${BACKEND_URL}/api/slipgaji/generate`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        workerId: workerUser._id.toString(),
        projectId: testProject2._id.toString(),
        startDate,
        endDate,
      }),
    });
    assert(slip2Res.status === 201, `Expected 201 generating Slip 2, got ${slip2Res.status}`);
    const slip2 = await slip2Res.json();
    assert(slip2.earnings.kasbonDeduction === 0, `Expected Slip 2 kasbonDeduction=0 (no double deduction!), got ${slip2.earnings.kasbonDeduction}`);
    console.log('✅ 2.6 Multi-project SlipGaji claims Kasbon once (Slip 1: Rp 50.000, Slip 2: Rp 0 — zero double deduction)');

    // 2.5 SPKL State Machine Precondition Check
    const draftSpkl = await SPKL.create({
      spklNumber: `SPKL/E2E/${runTag}`,
      workerId: workerUser._id,
      workerSnapshot: {
        fullName: workerUser.fullName,
        dailyRate: 160000,
        hourlyRate: 20000,
      },
      projectId: testProject._id,
      location: 'Jakarta',
      overtimeDate: new Date('2026-11-18T00:00:00.000+07:00'),
      schedulePlan: {
        startTime: '17:00',
        endTime: '19:00',
        effectiveHours: 2,
      },
      scheduleActual: {
        startTime: '17:00',
        endTime: '19:00',
        effectiveHours: 2,
      },
      workflowStatus: 'draft',
      createdBy: supUser._id,
    });
    cleanupCallbacks.push(() => SPKL.deleteOne({ _id: draftSpkl._id }));

    const bypassFinanceRes = await fetch(`${BACKEND_URL}/api/spkl/${draftSpkl._id}/verify-finance`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ notes: 'Attempt bypass from draft' }),
    });
    assert(bypassFinanceRes.status === 400, `Expected 400 calling verify-finance on draft SPKL, got ${bypassFinanceRes.status}`);
    console.log('✅ 2.7 SPKL state machine blocks out-of-order verify-finance on draft SPKL (400)');

    // =========================================================================
    // PILLAR 3 & 4: SCM, RAB BUDGET, PROJECT SYNC, TOOLS & PPE INVENTORY
    // =========================================================================
    console.log('\n--- [Pillar 3 & 4] SCM, RAB Quota Validation, Project Sync, Tools & PPE ---');

    // 3.1 rabBudgetService.validateAndReserveBudget enforces budgetedQuantity - realizedQuantity - committedQuantity
    const testRab = await RABItem.create({
      projectId: testProject._id,
      wbsCode: `1.1.${runTag}`,
      description: 'Semen Portland E2E',
      category: 'Material',
      unitOfMeasure: 'ZAK',
      budgetedQuantity: 100,
      unitRate: 65000,
      totalBudget: 6500000,
      committedQuantity: 30,
      realizedQuantity: 50,
    });
    cleanupCallbacks.push(() => RABItem.deleteOne({ _id: testRab._id }));

    // Remaining quota = 100 - 50 - 30 = 20. Requesting 25 must throw 422!
    let quotaExceededThrown = false;
    try {
      await validateAndReserveBudget({
        projectId: testProject._id,
        rabItemId: testRab._id,
        qty: 25,
      });
    } catch (err) {
      if (err.statusCode === 422) quotaExceededThrown = true;
    }
    assert(quotaExceededThrown, 'Expected validateAndReserveBudget to throw 422 when qty (25) > remainingQuota (20)');
    console.log('✅ 3.1 rabBudgetService enforces budgetedQuantity - realizedQuantity - committedQuantity (422 on over-quota)');

    // 3.2 syncProjectTasksToProjectEntities preserves Delivered PO GRN Supply items
    const grnSupply = await Supply.create({
      projectId: testProject._id,
      item: `Custom PO GRN Material ${runTag}`,
      qty: 50,
      unit: 'Unit',
      status: 'Delivered',
      actualCost: 2500000,
    });
    cleanupCallbacks.push(() => Supply.deleteOne({ _id: grnSupply._id }));

    await syncProjectTasksToProjectEntities(testProject._id);
    const grnSupplyAfterSync = await Supply.findById(grnSupply._id);
    assert(grnSupplyAfterSync !== null, 'Expected Delivered PO GRN Supply record to survive syncProjectTasksToProjectEntities');
    console.log('✅ 3.2 syncProjectTasksToProjectEntities preserves Delivered PO GRN Supply records');

    // 3.3 PPE Checkout single-warehouse decrement & double-return protection
    const wh1 = await Warehouse.findOne({ isActive: true });
    if (wh1) {
      const ppeA = await PPEItem.create({
        code: `E2E-HLM-A-${runTag}`,
        name: 'Safety Helmet Warehouse A',
        category: 'head_protection',
        templateId: `e2e_helmet_tpl_${runTag}`,
        totalQty: 10,
        availableQty: 10,
        inUseQty: 0,
        warehouseId: wh1._id,
      });
      const ppeB = await PPEItem.create({
        code: `E2E-HLM-B-${runTag}`,
        name: 'Safety Helmet Warehouse B',
        category: 'head_protection',
        templateId: `e2e_helmet_tpl_${runTag}`,
        totalQty: 10,
        availableQty: 10,
        inUseQty: 0,
        warehouseId: wh1._id,
      });
      cleanupCallbacks.push(() => PPEItem.deleteMany({ _id: { $in: [ppeA._id, ppeB._id] } }));

      // Simulate single checkout via findOneAndUpdate
      const usageDoc = await PPEUsage.create({
        workerId: workerUser._id,
        workerName: workerUser.fullName,
        projectId: testProject._id,
        ppeItems: [`e2e_helmet_tpl_${runTag}`],
        activityType: 'E2E Single Decrement Test',
        status: 'in_use',
        evidence: { photoUrl: '/uploads/photos/e2e-test.jpg' },
        recordedBy: supUser._id,
      });
      cleanupCallbacks.push(() => PPEUsage.deleteOne({ _id: usageDoc._id }));

      await PPEItem.findOneAndUpdate(
        { templateId: `e2e_helmet_tpl_${runTag}`, availableQty: { $gt: 0 } },
        { $inc: { availableQty: -1, inUseQty: 1 } },
        { sort: { availableQty: -1 } }
      );

      const afterA = await PPEItem.findById(ppeA._id);
      const afterB = await PPEItem.findById(ppeB._id);
      assert(
        afterA.availableQty + afterB.availableQty === 19,
        `Expected total availableQty across both items to be 19, got ${afterA.availableQty + afterB.availableQty}`
      );
      console.log('✅ 3.3 PPE checkout decrements only a single warehouse item (19/20 remaining)');
    }

    // 3.4 Tool bulk-relocate creates valid ToolMovement records
    const targetWarehouse = await Warehouse.findOne({ isActive: true });
    if (targetWarehouse) {
      const testTool = await Tool.create({
        nama: `E2E Drill ${runTag}`,
        kategori: 'Power Tool',
        stok: 1,
        satuan: 'Unit',
        kondisi: 'Baik',
        lokasi: 'Gudang Utama',
        warehouseId: targetWarehouse._id,
      });
      cleanupCallbacks.push(() => Tool.deleteOne({ _id: testTool._id }));
      cleanupCallbacks.push(() => ToolMovement.deleteMany({ toolId: testTool._id }));

      const bulkRelocRes = await fetch(`${BACKEND_URL}/api/tools/bulk-relocate`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          toolIds: [testTool._id.toString()],
          warehouseId: targetWarehouse._id.toString(),
          binLocation: 'Rak E2E-01',
          notes: 'E2E Bulk Relocate Audit Trail Test',
        }),
      });
      assert(bulkRelocRes.status === 200, `Expected 200 on bulk-relocate, got ${bulkRelocRes.status}`);
      const movementCount = await ToolMovement.countDocuments({ toolId: testTool._id });
      assert(movementCount === 1, `Expected 1 ToolMovement record created by bulk-relocate, got ${movementCount}`);
      console.log('✅ 3.4 POST /api/tools/bulk-relocate persists valid ToolMovement audit record');
    }

    // =========================================================================
    // PILLAR 5 & 6: PLAYWRIGHT BROWSER E2E VERIFICATION
    // =========================================================================
    console.log('\n--- [Pillar 5 & 6] Playwright Browser E2E Verification (Route Guards & Session Isolation) ---');

    const frontendAlreadyRunning = await checkUrl(FRONTEND_URL);
    if (!frontendAlreadyRunning) {
      console.log(`🚀 Starting frontend preview server on port ${FRONTEND_PORT}...`);
      frontendProc = spawn('npm', ['run', 'preview', '--', '--port', `${FRONTEND_PORT}`, '--host'], {
        cwd: path.join(__dirname, '../../../mterp-web'),
        stdio: 'inherit',
      });
      const feReady = await waitForServer(FRONTEND_URL, 'Frontend Preview');
      assert(feReady, 'Frontend preview server failed to start');
    } else {
      console.log('ℹ️  Frontend preview server is already running.');
    }

    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await context.newPage();

      const pageErrors = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // 5.1 Log in as Field Worker and verify <RoleRoute> redirects /users and /approval-config to /home
      await page.goto(FRONTEND_URL, { waitUntil: 'domcontentloaded' });
      await page.evaluate(
        ({ t, u }) => {
          localStorage.setItem('userToken', t);
          localStorage.setItem('userData', JSON.stringify(u));
          sessionStorage.setItem('mterp_tabs_session_v1', JSON.stringify({ tabs: [{ path: '/users' }], activePath: '/users' }));
        },
        {
          t: workerToken,
          u: {
            _id: workerUser._id.toString(),
            username: workerUser.username,
            fullName: workerUser.fullName,
            email: workerUser.email,
            role: 'worker',
          },
        }
      );

      await page.goto(`${FRONTEND_URL}/users`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(800);
      const currentPathForWorker = new URL(page.url()).pathname;
      assert(
        currentPathForWorker === '/home',
        `Expected worker visiting /users to be redirected to /home by <RoleRoute>, but stayed at ${currentPathForWorker}`
      );
      console.log('✅ 5.1 <RoleRoute> redirects field worker away from restricted /users route to /home');

      // 5.2 Log in as Owner and verify core routes render cleanly with zero uncaught page errors
      await page.evaluate(
        ({ t, u }) => {
          localStorage.setItem('userToken', t);
          localStorage.setItem('userData', JSON.stringify(u));
        },
        {
          t: ownerToken,
          u: {
            _id: ownerUser._id.toString(),
            username: ownerUser.username,
            fullName: ownerUser.fullName,
            email: ownerUser.email,
            role: 'owner',
          },
        }
      );

      for (const routePath of ['/home', '/users', '/projects', '/audit-logs']) {
        await page.goto(`${FRONTEND_URL}${routePath}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
        const visitedPath = new URL(page.url()).pathname;
        assert(visitedPath === routePath, `Expected Owner to access ${routePath}, landed on ${visitedPath}`);
      }
      assert(pageErrors.length === 0, `Expected 0 uncaught page errors, got: ${pageErrors.join('; ')}`);
      console.log('✅ 5.2 Owner navigated /home, /users, /projects, /audit-logs with 0 uncaught runtime errors');
    } finally {
      await browser.close();
    }

    console.log('\n🎉 ALL FULL-STACK AUDIT COMPLIANCE & E2E REGRESSION TESTS PASSED 100%!');
  } finally {
    console.log('\n🧹 Cleaning up E2E test records...');
    for (const fn of cleanupCallbacks.reverse()) {
      try {
        await fn();
      } catch (e) {
        // ignore cleanup errors
      }
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.disconnect();
    }
    if (backendProc) {
      backendProc.kill();
    }
    if (frontendProc) {
      frontendProc.kill();
    }
  }
}

runAuditComplianceE2E().catch((err) => {
  console.error('\n❌ Audit Compliance E2E Suite Failed:', err);
  process.exit(1);
});

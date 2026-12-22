/**
 * E2E API test for the Jira/ClickUp + Scrum redesign of /api/tasks, /api/task-spaces, /api/sprints.
 * Runs against an isolated disposable database and isolated port so live data is never touched.
 *
 * Usage: node tests/e2e/tasksScrum.e2e.js
 */
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const PORT = 3099;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_DB_URI = 'mongodb://127.0.0.1:27017/mterp_e2e_tasks_tmp';
const JWT_SECRET = process.env.JWT_SECRET || 'mterp-e2e-secret';

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function checkHealth() {
  return new Promise(resolve => {
    const req = http.get(`${BASE_URL}/api/health`, { timeout: 1500 }, res => {
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function waitForServer() {
  for (let i = 0; i < 40; i += 1) {
    if (await checkHealth()) return;
    await wait(500);
  }
  throw new Error('Isolated backend failed to start on port ' + PORT);
}

async function apiFetch(pathname, { method = 'GET', token, body, isFormData = false } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !isFormData) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${pathname}`, {
    method,
    headers,
    body: isFormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, data: json };
}

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

async function main() {
  let serverProc = null;
  try {
    await mongoose.connect(TEST_DB_URI);
    await mongoose.connection.dropDatabase();

    const { User, Project } = require('../../src/models');
    const owner = await User.create({
      username: 'e2e_owner',
      email: 'e2e_owner@test.local',
      password: 'hashed_dummy_password_123',
      fullName: 'E2E Owner',
      role: 'owner',
      isVerified: true,
      phone: '08111111111',
    });
    const worker = await User.create({
      username: 'e2e_worker',
      email: 'e2e_worker@test.local',
      password: 'hashed_dummy_password_123',
      fullName: 'E2E Worker',
      role: 'worker',
      isVerified: true,
      phone: '0812-3456-7890',
    });
    const project = await Project.create({
      nama: 'Proyek E2E Dam',
      lokasi: 'Bandung',
      status: 'In Progress',
      ownerId: owner._id,
    });

    const ownerToken = jwt.sign({ userId: owner._id, role: owner.role }, JWT_SECRET, { expiresIn: '1h' });
    const workerToken = jwt.sign({ userId: worker._id, role: worker.role }, JWT_SECRET, { expiresIn: '1h' });

    serverProc = spawn('node', ['src/server.js'], {
      cwd: path.join(__dirname, '../../'),
      env: {
        ...process.env,
        PORT: String(PORT),
        MONGODB_URI: TEST_DB_URI,
        JWT_SECRET,
        SYNC_ON_BOOT: 'false',
        NODE_ENV: 'test',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForServer();
    console.log('✅ Isolated backend started on port', PORT);

    // 1. Spaces auto-creation
    const spacesRes = await apiFetch('/api/task-spaces', { token: ownerToken });
    assert(spacesRes.status === 200, `GET /api/task-spaces expected 200, got ${spacesRes.status}`);
    const projectSpace = spacesRes.data.find(s => s.scope === 'project' && String(s.projectId?._id || s.projectId) === String(project._id));
    assert(projectSpace, 'Project space was not auto-created');
    const doneCol = projectSpace.columns.find(c => c.category === 'done');
    const todoCol = projectSpace.columns.find(c => c.category === 'todo');
    assert(doneCol && todoCol, 'Default columns missing');
    console.log('✅ TaskSpace auto-creation verified');

    // 2. Custom columns update (+ guard requiring Done)
    const badColsRes = await apiFetch(`/api/task-spaces/${projectSpace._id}/columns`, {
      method: 'PUT',
      token: ownerToken,
      body: { columns: projectSpace.columns.filter(c => c.category !== 'done') },
    });
    assert(badColsRes.status === 400, 'Expected 400 when removing all Done columns');

    const newCols = [
      ...projectSpace.columns.map(c => ({ ...c })),
      { key: 'qc_lapangan', name: 'QC Lapangan', category: 'review', color: '#8b5cf6', wipLimit: 3 },
    ];
    const updateColsRes = await apiFetch(`/api/task-spaces/${projectSpace._id}/columns`, {
      method: 'PUT',
      token: ownerToken,
      body: { columns: newCols },
    });
    assert(updateColsRes.status === 200, `PUT columns failed: ${updateColsRes.status}`);
    const qcCol = updateColsRes.data.columns.find(c => c.key === 'qc_lapangan');
    assert(qcCol, 'Custom QC Lapangan column not saved');
    console.log('✅ Custom column CRUD & Done guard verified');

    // 3. Create tasks (with multi-assignee + phone + storyPoints)
    const t1Res = await apiFetch('/api/tasks', {
      method: 'POST',
      token: ownerToken,
      body: {
        title: 'Cor kolom lantai 1',
        scope: 'project',
        projectId: project._id,
        spaceId: projectSpace._id,
        assignees: [worker._id],
        storyPoints: 5,
        priority: 'high',
      },
    });
    assert(t1Res.status === 201, `Create task 1 failed: ${t1Res.status}`);
    const task1 = t1Res.data;
    assert(task1.issueKey && task1.issueKey.endsWith('-1'), `Unexpected issueKey: ${task1.issueKey}`);
    assert(String(task1.assignedTo?._id) === String(worker._id), 'assignedTo not synced');
    assert(task1.assignees?.[0]?.phone === '0812-3456-7890', 'assignee phone not populated');

    const t2Res = await apiFetch('/api/tasks', {
      method: 'POST',
      token: ownerToken,
      body: {
        title: 'Inspeksi bekisting',
        scope: 'project',
        projectId: project._id,
        spaceId: projectSpace._id,
        assignees: [worker._id],
        storyPoints: 3,
      },
    });
    assert(t2Res.status === 201, 'Create task 2 failed');
    const task2 = t2Res.data;

    // 4. GET /api/tasks & GET /api/tasks/:id (verifies populateTask fix!)
    const listRes = await apiFetch('/api/tasks', { token: ownerToken });
    assert(listRes.status === 200 && listRes.data.length === 2, `GET /api/tasks failed: ${listRes.status}`);
    const singleRes = await apiFetch(`/api/tasks/${task1._id}`, { token: ownerToken });
    assert(singleRes.status === 200 && singleRes.data._id === task1._id, `GET /api/tasks/:id failed: ${singleRes.status}`);
    console.log('✅ GET /api/tasks and /:id populate verified');

    // 5. Move to custom review column succeeds; move to Done without evidence fails 400
    const moveQc = await apiFetch(`/api/tasks/${task1._id}/move`, {
      method: 'PUT',
      token: ownerToken,
      body: { columnId: qcCol._id },
    });
    assert(moveQc.status === 200 && moveQc.data.status === 'in_progress', 'Move to QC failed');

    const moveDoneNoEv = await apiFetch(`/api/tasks/${task1._id}/move`, {
      method: 'PUT',
      token: ownerToken,
      body: { columnId: doneCol._id },
    });
    assert(
      moveDoneNoEv.status === 400 && moveDoneNoEv.data.code === 'EVIDENCE_REQUIRED',
      `Expected 400 EVIDENCE_REQUIRED, got ${moveDoneNoEv.status}`
    );
    console.log('✅ Mandatory Done evidence guard verified');

    // 6. Complete task1 with real PNG evidence
    const completeForm = new FormData();
    completeForm.append('evidence', new Blob([TINY_PNG], { type: 'image/png' }), 'proof.png');
    completeForm.append('notes', 'Pengecoran selesai');
    const completeRes = await apiFetch(`/api/tasks/${task1._id}/complete`, {
      method: 'POST',
      token: workerToken,
      body: completeForm,
      isFormData: true,
    });
    assert(completeRes.status === 200 && completeRes.data.status === 'completed', `Complete failed: ${completeRes.status}`);
    assert(completeRes.data.completionEvidence?.photoUrl, 'completionEvidence.photoUrl missing');
    console.log('✅ Task completion with photo evidence verified');

    // 7. Comments + Activity log
    const cRes = await apiFetch(`/api/tasks/${task1._id}/comments`, {
      method: 'POST',
      token: ownerToken,
      body: { body: 'Mantap, lanjut QC.' },
    });
    assert(cRes.status === 201, 'Add comment failed');
    const actRes = await apiFetch(`/api/tasks/${task1._id}/activity`, { token: ownerToken });
    assert(actRes.status === 200 && actRes.data.length >= 3, 'Activity log entries missing');
    console.log('✅ Comments and activity log verified');

    // 8. Sprints, Burndown, Rollover, Velocity
    const sp1Res = await apiFetch('/api/sprints', {
      method: 'POST',
      token: ownerToken,
      body: { spaceId: projectSpace._id, name: 'Sprint 1', goal: 'Struktur lantai 1' },
    });
    const sp2Res = await apiFetch('/api/sprints', {
      method: 'POST',
      token: ownerToken,
      body: { spaceId: projectSpace._id, name: 'Sprint 2', goal: 'Struktur lantai 2' },
    });
    assert(sp1Res.status === 201 && sp2Res.status === 201, 'Create sprints failed');
    const sp1 = sp1Res.data;
    const sp2 = sp2Res.data;

    await apiFetch(`/api/tasks/${task1._id}/move`, { method: 'PUT', token: ownerToken, body: { sprintId: sp1._id } });
    await apiFetch(`/api/tasks/${task2._id}/move`, { method: 'PUT', token: ownerToken, body: { sprintId: sp1._id } });

    const startRes = await apiFetch(`/api/sprints/${sp1._id}/start`, {
      method: 'POST',
      token: ownerToken,
      body: {},
    });
    assert(startRes.status === 200 && startRes.data.committedPoints === 8, `Start sprint committedPoints expected 8, got ${startRes.data.committedPoints}`);

    const bdRes = await apiFetch(`/api/sprints/${sp1._id}/burndown`, { token: ownerToken });
    assert(bdRes.status === 200 && bdRes.data.completedPoints === 5 && bdRes.data.remainingPoints === 3, 'Burndown points mismatch');

    const compSpRes = await apiFetch(`/api/sprints/${sp1._id}/complete`, {
      method: 'POST',
      token: ownerToken,
      body: { rolloverSprintId: sp2._id },
    });
    assert(compSpRes.status === 200 && compSpRes.data.rolledOverCount === 1, 'Expected 1 task rolled over to Sprint 2');

    const velRes = await apiFetch(`/api/sprints/velocity?spaceId=${projectSpace._id}`, { token: ownerToken });
    assert(velRes.status === 200 && velRes.data.averageVelocity === 5, `Velocity expected 5, got ${velRes.data.averageVelocity}`);
    console.log('✅ Sprint lifecycle, burndown, rollover, and velocity verified');

    // 9. Bulk update guard
    const bulkRes = await apiFetch('/api/tasks/bulk', {
      method: 'POST',
      token: ownerToken,
      body: { taskIds: [task2._id], columnId: doneCol._id, priority: 'urgent' },
    });
    assert(bulkRes.status === 200 && bulkRes.data.skipped.length === 1, 'Bulk update should skip un-evidenced task for Done');
    console.log('✅ Bulk update Done-guard verified');

    // 10. RBAC checks for field worker
    const rbacCol = await apiFetch(`/api/task-spaces/${projectSpace._id}/columns`, {
      method: 'PUT',
      token: workerToken,
      body: { columns: newCols },
    });
    const rbacSprint = await apiFetch('/api/sprints', {
      method: 'POST',
      token: workerToken,
      body: { spaceId: projectSpace._id, name: 'Illegal Sprint' },
    });
    assert(rbacCol.status === 403 && rbacSprint.status === 403, 'RBAC failed for worker');
    console.log('✅ Worker RBAC checks verified');

    console.log('\n🎉 ALL TASKS + SCRUM E2E CHECKS PASSED!');
  } finally {
    if (serverProc) serverProc.kill('SIGTERM');
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
}

main().catch(err => {
  console.error('❌ E2E FAILED:', err);
  process.exit(1);
});

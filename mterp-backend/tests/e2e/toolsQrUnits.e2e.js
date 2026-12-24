/**
 * E2E API test for per-unit ToolUnit QR tags, scan lookup, and simple-move no-GPS policy.
 * Runs against an isolated Express server (:3098) and disposable DB.
 *
 * Usage: node tests/e2e/toolsQrUnits.e2e.js
 */
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });

const PORT = 3098;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const TEST_DB_URI = 'mongodb://127.0.0.1:27017/mterp_e2e_tools_tmp';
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

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

async function main() {
  let serverProc = null;
  try {
    await mongoose.connect(TEST_DB_URI);
    await mongoose.connection.dropDatabase();

    const { User, Tool, Warehouse } = require('../../src/models');
    const admin = await User.create({
      username: 'e2e_tool_admin',
      email: 'e2e_tool_admin@test.local',
      password: 'hashed_dummy_password_123',
      fullName: 'E2E Tool Admin',
      role: 'asset_admin',
      isVerified: true,
    });
    const wh = await Warehouse.create({
      name: 'Gudang E2E',
      code: 'GDE2E',
      isDefault: true,
    });
    const tool = await Tool.create({
      nama: 'Helm Safety E2E',
      kategori: 'Safety',
      stok: 3,
      satuan: 'pcs',
      kondisi: 'Baik',
      warehouseId: wh._id,
      lokasi: wh.name,
    });

    const adminToken = jwt.sign({ userId: admin._id, role: admin.role }, JWT_SECRET, { expiresIn: '1h' });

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

    // 1. Generate 3 per-unit QR records
    const genRes = await apiFetch(`/api/tools/${tool._id}/units/generate`, {
      method: 'POST',
      token: adminToken,
    });
    assert(genRes.status === 200, `Generate units failed: ${genRes.status}`);
    assert(genRes.data.created === 3 && genRes.data.units.length === 3, 'Expected 3 generated units');
    const tags = new Set(genRes.data.units.map(u => u.assetTag));
    assert(tags.size === 3, 'Asset tags must be unique');
    const firstUnit = genRes.data.units[0];
    console.log('✅ Per-unit ToolUnit generation verified:', [...tags].join(', '));

    // 2. Scan lookup
    const scanRes = await apiFetch(`/api/tools/scan/${firstUnit.assetTag}`, { token: adminToken });
    assert(scanRes.status === 200, `Scan lookup failed: ${scanRes.status}`);
    assert(String(scanRes.data.unit._id) === String(firstUnit._id), 'Scanned unit mismatch');
    assert(String(scanRes.data.tool._id) === String(tool._id), 'Scanned tool mismatch');
    console.log('✅ QR scan lookup verified');

    // 3. Simple move (relocation) WITHOUT GPS/photo succeeds
    const relocForm = new FormData();
    relocForm.append('toolId', String(tool._id));
    relocForm.append('unitId', String(firstUnit._id));
    relocForm.append('action', 'relocation');
    relocForm.append('toWarehouseId', String(wh._id));
    relocForm.append('toBin', 'Rak B2');
    const relocRes = await apiFetch('/api/tools/movement', {
      method: 'POST',
      token: adminToken,
      body: relocForm,
      isFormData: true,
    });
    assert(relocRes.status === 200, `Simple relocation without GPS failed: ${relocRes.status} ${JSON.stringify(relocRes.data)}`);
    assert(relocRes.data.unit && relocRes.data.unit.binRef === 'Rak B2', 'Unit binRef did not update');
    console.log('✅ Simple relocation without GPS/photo verified');

    // 4. High-risk check_out WITHOUT GPS fails 400
    const badOutForm = new FormData();
    badOutForm.append('toolId', String(tool._id));
    badOutForm.append('unitId', String(firstUnit._id));
    badOutForm.append('action', 'check_out');
    badOutForm.append('assignedTo', String(admin._id));
    const badOutRes = await apiFetch('/api/tools/movement', {
      method: 'POST',
      token: adminToken,
      body: badOutForm,
      isFormData: true,
    });
    assert(badOutRes.status === 400, `Expected 400 for check_out without GPS, got ${badOutRes.status}`);
    console.log('✅ High-risk check_out GPS guard verified');

    // 5. High-risk check_out WITH GPS + PNG photo updates unit.status = 'in_use'
    const okOutForm = new FormData();
    okOutForm.append('toolId', String(tool._id));
    okOutForm.append('unitId', String(firstUnit._id));
    okOutForm.append('action', 'check_out');
    okOutForm.append('assignedTo', String(admin._id));
    okOutForm.append('lat', '-6.9175');
    okOutForm.append('lng', '107.6191');
    okOutForm.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'checkout.png');
    const okOutRes = await apiFetch('/api/tools/movement', {
      method: 'POST',
      token: adminToken,
      body: okOutForm,
      isFormData: true,
    });
    assert(okOutRes.status === 200, `check_out with GPS+photo failed: ${okOutRes.status}`);
    assert(okOutRes.data.unit && okOutRes.data.unit.status === 'in_use', 'Unit status should be in_use');
    console.log('✅ check_out with GPS + photo updated ToolUnit to in_use');

    console.log('\n🎉 ALL TOOLS QR & UNITS E2E CHECKS PASSED!');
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

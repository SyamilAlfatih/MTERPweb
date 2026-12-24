/**
 * Idempotent backfill: creates ToolUnit records (1 per physical unit up to tool.stok)
 * with unique assetTag values (TL-000001, TL-000002, ...).
 *
 * Usage: node src/scripts/backfillToolUnits.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const { Tool, ToolUnit } = require('../models');

function formatAssetTag(num) {
  return `TL-${String(num).padStart(6, '0')}`;
}

async function getNextSeq() {
  const last = await ToolUnit.findOne({}).sort({ assetTag: -1 }).select('assetTag').lean();
  if (!last?.assetTag) return 1;
  const match = last.assetTag.match(/(\d+)$/);
  return match ? parseInt(match[1], 10) + 1 : 1;
}

async function backfill() {
  const uri = process.env.MONGODB_URI || 'mongodb://localhost:27017/mterp';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB:', mongoose.connection.name);

  let seq = await getNextSeq();
  const tools = await Tool.find({}).sort({ createdAt: 1 }).lean();
  let created = 0;

  for (const tool of tools) {
    const targetCount = Math.max(1, Number(tool.stok) || 1);
    const existing = await ToolUnit.find({ toolId: tool._id }).select('unitIndex').lean();
    const existingSet = new Set(existing.map(u => u.unitIndex));

    const docs = [];
    for (let idx = 1; idx <= targetCount; idx += 1) {
      if (existingSet.has(idx)) continue;
      docs.push({
        toolId: tool._id,
        assetTag: formatAssetTag(seq++),
        unitIndex: idx,
        kondisi: tool.kondisi || 'Baik',
        status: tool.kondisi === 'Maintenance'
          ? 'maintenance'
          : tool.assignedTo
          ? 'in_use'
          : 'available',
        warehouseId: tool.warehouseId || null,
        binRef: tool.binRef || '',
        lokasi: tool.lokasi || '',
        assignedTo: tool.assignedTo || null,
        projectId: tool.projectId || null,
        lastMovedAt: tool.lastMovedAt || null,
        lastChecked: tool.lastChecked || null,
      });
    }

    if (docs.length > 0) {
      await ToolUnit.insertMany(docs);
      created += docs.length;
    }
  }

  console.log(`Backfill complete. Checked ${tools.length} tools, created ${created} units.`);
  await mongoose.disconnect();
}

backfill().catch(err => {
  console.error('Backfill failed:', err);
  process.exit(1);
});

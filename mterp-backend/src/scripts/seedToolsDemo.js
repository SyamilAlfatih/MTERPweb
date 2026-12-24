/**
 * Idempotent demo seed for Tools + per-unit ToolUnit QR stickers.
 * Usage: node src/scripts/seedToolsDemo.js
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
const mongoose = require('mongoose');
const { Tool, ToolUnit, Warehouse, User, Project } = require('../models');

function formatAssetTag(num) {
  return `TL-${String(num).padStart(6, '0')}`;
}

async function getNextSeq() {
  const last = await ToolUnit.findOne({}).sort({ assetTag: -1 }).select('assetTag').lean();
  if (!last?.assetTag) return 1;
  const match = last.assetTag.match(/(\d+)$/);
  return match ? parseInt(match[1], 10) + 1 : 1;
}

async function main() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mterp';
  await mongoose.connect(uri);
  console.log('Connected to MongoDB:', mongoose.connection.name);

  const wh = await Warehouse.findOne({ isDefault: true }) || await Warehouse.findOne({});
  const users = await User.find({ isVerified: true }).sort({ createdAt: 1 }).limit(3).lean();
  const projects = await Project.find({}).sort({ createdAt: 1 }).limit(2).lean();

  const u1 = users[0]?._id || null;
  const u2 = users[1]?._id || u1;
  const p1 = projects[0]?._id || null;
  const p2 = projects[1]?._id || p1;

  const catalog = [
    {
      nama: 'Bor Beton Bosch GBH 2-26 DRE',
      kategori: 'Power Tool',
      stok: 3,
      satuan: 'unit',
      kondisi: 'Baik',
      binRef: 'A-01-1',
      lokasi: wh ? `${wh.name} (A-01-1)` : 'Gudang Utama',
      assignedTo: null,
      projectId: null,
      notes: 'Include mata bor SDS-Plus set',
    },
    {
      nama: 'Gerinda Tangan Makita 4"',
      kategori: 'Power Tool',
      stok: 4,
      satuan: 'unit',
      kondisi: 'Baik',
      binRef: 'A-01-2',
      lokasi: wh ? `${wh.name} (A-01-2)` : 'Gudang Utama',
      assignedTo: u1,
      projectId: p1,
      notes: 'Dipakai tim baja ringan',
    },
    {
      nama: 'Genset Silent 5 kVA',
      kategori: 'Heavy Equipment',
      stok: 1,
      satuan: 'unit',
      kondisi: 'Maintenance',
      binRef: 'B-02-1',
      lokasi: 'Workshop Service',
      assignedTo: null,
      projectId: null,
      notes: 'Ganti oli dan cek busi',
    },
    {
      nama: 'Waterpass Laser Bosch GLL 3-80',
      kategori: 'Measuring',
      stok: 2,
      satuan: 'unit',
      kondisi: 'Baik',
      binRef: 'C-01-1',
      lokasi: wh ? `${wh.name} (C-01-1)` : 'Gudang Utama',
      assignedTo: u2,
      projectId: p2,
      notes: 'Kalibrasi terakhir 2 bulan lalu',
    },
    {
      nama: 'Mesin Las Inverter 160A',
      kategori: 'Welding',
      stok: 2,
      satuan: 'unit',
      kondisi: 'Baik',
      binRef: 'B-01-2',
      lokasi: wh ? `${wh.name} (B-01-2)` : 'Gudang Utama',
      assignedTo: null,
      projectId: null,
      notes: 'Lengkap kabel massa & holder',
    },
    {
      nama: 'Helm Safety Proyek (Kuning)',
      kategori: 'Safety',
      stok: 5,
      satuan: 'pcs',
      kondisi: 'Baik',
      binRef: 'D-01-1',
      lokasi: wh ? `${wh.name} (D-01-1)` : 'Gudang Utama',
      assignedTo: null,
      projectId: null,
      notes: 'Standar SNI',
    },
    {
      nama: 'Concrete Vibrator Elektrik',
      kategori: 'Concrete',
      stok: 2,
      satuan: 'unit',
      kondisi: 'Rusak',
      binRef: 'B-03-1',
      lokasi: 'Area Karantina Rusak',
      assignedTo: null,
      projectId: null,
      notes: 'Selang vibrator putus, tunggu sparepart',
    },
    {
      nama: 'Scaffolding Set (Frame + Cross Brace)',
      kategori: 'Scaffolding',
      stok: 3,
      satuan: 'set',
      kondisi: 'Baik',
      binRef: 'YARD-01',
      lokasi: wh ? `${wh.name} (YARD-01)` : 'Yard Luar',
      assignedTo: u1,
      projectId: p1,
      notes: 'Terpasang di area facade',
    },
  ];

  let createdTools = 0;
  let createdUnits = 0;
  let seq = await getNextSeq();

  for (const item of catalog) {
    let tool = await Tool.findOne({ nama: item.nama });
    if (!tool) {
      tool = await Tool.create({
        ...item,
        warehouseId: wh?._id || null,
        lastChecked: new Date(),
      });
      createdTools += 1;
    }

    const existingUnits = await ToolUnit.find({ toolId: tool._id }).select('unitIndex').lean();
    const existingSet = new Set(existingUnits.map(u => u.unitIndex));
    const docs = [];

    for (let idx = 1; idx <= tool.stok; idx += 1) {
      if (existingSet.has(idx)) continue;
      docs.push({
        toolId: tool._id,
        assetTag: formatAssetTag(seq++),
        unitIndex: idx,
        kondisi: tool.kondisi,
        status:
          tool.kondisi === 'Maintenance'
            ? 'maintenance'
            : tool.assignedTo
            ? 'in_use'
            : 'available',
        warehouseId: tool.warehouseId || null,
        binRef: tool.binRef || '',
        lokasi: tool.lokasi || '',
        assignedTo: tool.assignedTo || null,
        projectId: tool.projectId || null,
        lastChecked: new Date(),
      });
    }

    if (docs.length > 0) {
      await ToolUnit.insertMany(docs);
      createdUnits += docs.length;
    }
  }

  const totalTools = await Tool.countDocuments();
  const totalUnits = await ToolUnit.countDocuments();
  const sampleUnits = await ToolUnit.find({}).sort({ assetTag: 1 }).limit(6).select('assetTag status').lean();

  console.log(`Seed complete. Created ${createdTools} tools, ${createdUnits} units.`);
  console.log(`Totals -> Tools: ${totalTools}, ToolUnits: ${totalUnits}`);
  console.log('Sample QR codes:', sampleUnits.map(u => `${u.assetTag} (${u.status})`).join(', '));

  await mongoose.disconnect();
}

main().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});

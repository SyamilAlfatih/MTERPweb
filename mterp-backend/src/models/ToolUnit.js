const mongoose = require('mongoose');

const toolUnitSchema = new mongoose.Schema({
  toolId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Tool',
    required: true,
    index: true,
  },
  assetTag: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
  },
  unitIndex: {
    type: Number,
    required: true,
    min: 1,
    default: 1,
  },
  kondisi: {
    type: String,
    enum: ['Baik', 'Rusak', 'Maintenance'],
    default: 'Baik',
  },
  status: {
    type: String,
    enum: ['available', 'in_use', 'maintenance', 'retired'],
    default: 'available',
    index: true,
  },
  warehouseId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Warehouse',
    default: null,
  },
  binRef: {
    type: String,
    trim: true,
    default: '',
  },
  lokasi: {
    type: String,
    trim: true,
    default: '',
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  projectId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Project',
    default: null,
  },
  expectedReturnAt: {
    type: Date,
    default: null,
  },
  lastMovedAt: {
    type: Date,
    default: null,
  },
  lastChecked: {
    type: Date,
    default: null,
  },
}, { timestamps: true });

toolUnitSchema.index({ toolId: 1, unitIndex: 1 }, { unique: true });

module.exports = mongoose.model('ToolUnit', toolUnitSchema);

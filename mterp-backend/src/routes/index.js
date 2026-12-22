const authRoutes = require('./auth');
const projectRoutes = require('./projects');
const requestRoutes = require('./requests');
const toolRoutes = require('./tools');
const attendanceRoutes = require('./attendance');
const kasbonRoutes = require('./kasbon');
const taskRoutes = require('./tasks');
const slipGajiRoutes = require('./slipgaji');
const userRoutes = require('./users');
const attendanceSessionRoutes = require('./attendanceSession');
const pekerjaRoutes = require('./pekerja');
const apiKeyRoutes = require('./apikeys');
const projectPlanRoutes = require('./projectPlan');
const rabRoutes = require('./rab');
const localPurchaseRoutes = require('./localPurchases');
const spklRoutes = require('./spkl');
const approvalConfigRoutes = require('./approvalConfig');
const warehouseRoutes = require('./warehouses');
const ppeUsageRoutes = require('./ppeUsage');
const ppeItemRoutes = require('./ppeItems');
const auditLogRoutes = require('./auditLogs');
const taskSpaceRoutes = require('./taskSpaces');
const sprintRoutes = require('./sprints');

module.exports = {
  authRoutes,
  projectRoutes,
  projectPlanRoutes,
  requestRoutes,
  toolRoutes,
  attendanceRoutes,
  kasbonRoutes,
  taskRoutes,
  slipGajiRoutes,
  userRoutes,
  attendanceSessionRoutes,
  pekerjaRoutes,
  apiKeyRoutes,
  rabRoutes,
  localPurchaseRoutes,
  spklRoutes,
  approvalConfigRoutes,
  warehouseRoutes,
  ppeUsageRoutes,
  ppeItemRoutes,
  auditLogRoutes,
  taskSpaceRoutes,
  sprintRoutes,
};

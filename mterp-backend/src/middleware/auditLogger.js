const AuditLog = require('../models/AuditLog');
const User = require('../models/User');

const ACTOR_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_ACTOR_CACHE_SIZE = 500;
const actorCache = new Map();

/**
 * Resolves full actor identity (fullName, username, role) from req.user / res.locals,
 * querying User once (with a short-lived in-memory cache) when JWT only provides _id and role.
 */
async function resolveActorDetails(actor, locals = {}) {
  const actorId = actor?._id ? String(actor._id) : null;
  let fullName = actor?.fullName || actor?.name || locals.auditActorName || '';
  let username = actor?.username || locals.auditActorUsername || '';
  let role = actor?.role || locals.auditActorRole || '';

  if (actorId && (!fullName || !username)) {
    const cached = actorCache.get(actorId);
    if (cached && Date.now() - cached.cachedAt < ACTOR_CACHE_TTL_MS) {
      fullName = fullName || cached.fullName;
      username = username || cached.username;
      role = role || cached.role;
    } else if (/^[0-9a-fA-F]{24}$/.test(actorId)) {
      try {
        const userDoc = await User.findById(actorId)
          .select('fullName username role')
          .lean();
        if (userDoc) {
          fullName = fullName || userDoc.fullName || userDoc.username || '';
          username = username || userDoc.username || '';
          role = role || userDoc.role || '';
          if (actorCache.size >= MAX_ACTOR_CACHE_SIZE) {
            const firstKey = actorCache.keys().next().value;
            actorCache.delete(firstKey);
          }
          actorCache.set(actorId, {
            fullName,
            username,
            role,
            cachedAt: Date.now(),
          });
        }
      } catch (err) {
        console.warn('[AuditLogger] Failed to resolve actor details:', err.message);
      }
    }
  }

  if (!fullName) {
    if (username) {
      fullName = username;
    } else if (actor?.isApiKey) {
      fullName = 'API Key';
    } else if (actorId) {
      fullName = `User #${actorId.slice(-6)}`;
    } else {
      fullName = 'Unauthenticated';
    }
  }

  return {
    actorId: actor?._id || null,
    actorName: fullName,
    actorUsername: username,
    actorRole: role || 'unauthenticated',
  };
}

const SENSITIVE_KEY_PATTERN = /(password|passphrase|passcode|pin|otp|token|secret|apikey|api_key|authorization|cookie|privatekey|cvv|p256dh)/i;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const MAX_STRING_LENGTH = 500;
const MAX_ARRAY_ITEMS = 25;
const MAX_DEPTH = 5;

const MODULE_LABELS = {
  auth: 'Autentikasi',
  users: 'User Management',
  projects: 'Proyek',
  requests: 'Pengadaan & Material',
  tools: 'Peralatan & Gudang',
  attendance: 'Presensi',
  'attendance-session': 'Sesi Presensi',
  kasbon: 'Kasbon',
  tasks: 'Tugas',
  slipgaji: 'Slip Gaji',
  spkl: 'Surat Lembur (SPKL)',
  'approval-config': 'Kebijakan Approval',
  warehouses: 'Gudang',
  'ppe-usages': 'Penggunaan APD',
  ppe: 'Penggunaan APD',
  'ppe-items': 'Master Katalog APD',
  rab: 'RAB',
  'local-purchases': 'Pembelian Lokal',
  pekerja: 'Data Pekerja',
  apikeys: 'API Keys',
  notifications: 'Notifikasi',
  'audit-logs': 'Audit Logs',
};

/**
 * Recursively sanitizes request payloads so passwords, OTPs, tokens, and secrets
 * are never stored in plain text in the audit trail.
 */
function sanitizePayload(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > MAX_DEPTH) return '[MAX_DEPTH]';
  if (Buffer.isBuffer(value)) return '[BINARY_DATA]';

  if (typeof value === 'string') {
    if (value.length > MAX_STRING_LENGTH) {
      return `${value.slice(0, MAX_STRING_LENGTH)}... [truncated ${value.length - MAX_STRING_LENGTH} chars]`;
    }
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    const sliced = value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizePayload(item, depth + 1));
    if (value.length > MAX_ARRAY_ITEMS) {
      sliced.push(`... (+${value.length - MAX_ARRAY_ITEMS} more items)`);
    }
    return sliced;
  }

  if (typeof value === 'object') {
    const sanitized = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        sanitized[key] = '[REDACTED]';
      } else {
        sanitized[key] = sanitizePayload(val, depth + 1);
      }
    }
    return sanitized;
  }

  return String(value);
}

/**
 * Extracts client IP address safely behind proxies.
 */
function getClientIp(req) {
  if (req.ip || req.socket?.remoteAddress) {
    return req.ip || req.socket?.remoteAddress || '';
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim() !== '') {
    return forwarded.split(',')[0].trim();
  }
  return '';
}

// One-time non-blocking boot cleanup on AuditLog to scrub historical plaintext passphrases
AuditLog.updateMany(
  { 'changes.payload.passphrase': { $exists: true, $ne: '[REDACTED]' } },
  { $set: { 'changes.payload.passphrase': '[REDACTED]' } }
).catch(() => {});

/**
 * Normalizes uploaded file metadata without storing binary buffers.
 */
function extractFileMetadata(req) {
  if (req.file) {
    return {
      fieldname: req.file.fieldname,
      originalname: req.file.originalname,
      filename: req.file.filename,
      mimetype: req.file.mimetype,
      size: req.file.size,
    };
  }
  if (Array.isArray(req.files) && req.files.length > 0) {
    return req.files.slice(0, 10).map((f) => ({
      fieldname: f.fieldname,
      originalname: f.originalname,
      filename: f.filename,
      mimetype: f.mimetype,
      size: f.size,
    }));
  }
  return null;
}

/**
 * Infers normalized module, action, entityId, and summary from an Express request.
 */
function inferModuleAndAction(req, res) {
  const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
  const segments = cleanPath.split('/').filter(Boolean);

  // Strip leading 'api' prefix
  const apiSegments = segments[0] === 'api' ? segments.slice(1) : segments;
  let moduleName = apiSegments[0] || 'system';

  // Map nested project sub-resources to clearer module names
  if (moduleName === 'projects' && apiSegments.length >= 3) {
    const subResource = apiSegments[2];
    if (['plan', 'rab', 'local-purchases'].includes(subResource)) {
      moduleName = subResource;
    }
  }

  const entitySegment = apiSegments.find((seg) => OBJECT_ID_REGEX.test(seg));
  const entityId = res.locals.auditEntityId || entitySegment || '';

  const lowerPath = cleanPath.toLowerCase();
  let action = res.locals.auditAction || 'OTHER';

  if (!res.locals.auditAction) {
    if (moduleName === 'auth' && lowerPath.includes('/login')) {
      action = res.statusCode >= 400 ? 'LOGIN_FAILED' : 'LOGIN';
    } else if (moduleName === 'auth' && lowerPath.includes('/logout')) {
      action = 'LOGOUT';
    } else if (lowerPath.includes('/approve')) {
      action = 'APPROVE';
    } else if (lowerPath.includes('/reject')) {
      action = 'REJECT';
    } else if (lowerPath.includes('/return')) {
      action = 'RETURN';
    } else if (lowerPath.includes('/export')) {
      action = 'EXPORT';
    } else if (req.method === 'POST') {
      action = 'CREATE';
    } else if (req.method === 'PUT' || req.method === 'PATCH') {
      action = 'UPDATE';
    } else if (req.method === 'DELETE') {
      action = 'DELETE';
    }
  }

  const moduleLabel = MODULE_LABELS[moduleName] || moduleName;
  const defaultSummary = `${action} ${moduleLabel}${entityId ? ` (#${entityId.slice(-6)})` : ''} via ${req.method} ${cleanPath}`;

  return {
    module: moduleName,
    action,
    entityId: String(entityId || ''),
    endpoint: cleanPath,
    summary: res.locals.auditSummary || defaultSummary,
  };
}

/**
 * Persists an audit log entry asynchronously without interrupting application flow.
 */
async function recordAuditEvent(entry) {
  try {
    await AuditLog.create(entry);
  } catch (err) {
    console.warn('[AuditLogger] Failed to persist audit log:', err.message);
  }
}

/**
 * Global Express middleware that captures all API mutations (POST/PUT/PATCH/DELETE)
 * and export downloads after response completion.
 */
function auditMiddleware(req, res, next) {
  const cleanPath = (req.originalUrl || req.path || '').split('?')[0];
  if (!cleanPath.startsWith('/api/')) {
    return next();
  }

  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method);
  const isExport = req.method === 'GET' && cleanPath.toLowerCase().includes('/export');

  if (!isMutation && !isExport) {
    return next();
  }

  const startTime = Date.now();

  res.on('finish', () => {
    if (res.locals.skipAudit) return;

    const actor = res.locals.auditActor || req.user || null;
    const localsSnapshot = {
      auditActorName: res.locals.auditActorName,
      auditActorUsername: res.locals.auditActorUsername,
      auditActorRole: res.locals.auditActorRole,
    };
    const { module, action, entityId, endpoint, summary } = inferModuleAndAction(req, res);

    const sanitizedBody = req.body && Object.keys(req.body).length > 0 ? sanitizePayload(req.body) : null;
    const fileMeta = extractFileMetadata(req);

    let changes = null;
    if (sanitizedBody || fileMeta) {
      changes = {
        ...(sanitizedBody ? { payload: sanitizedBody } : {}),
        ...(fileMeta ? { file: fileMeta } : {}),
      };
    }

    const durationMs = Date.now() - startTime;
    const ipAddress = getClientIp(req);
    const userAgent = (req.headers['user-agent'] || '').slice(0, 300);

    (async () => {
      const resolvedActor = await resolveActorDetails(actor, localsSnapshot);
      await recordAuditEvent({
        ...resolvedActor,
        action,
        module,
        entityId,
        method: req.method,
        endpoint,
        statusCode: res.statusCode,
        success: res.statusCode < 400,
        summary,
        changes,
        ipAddress,
        userAgent,
        durationMs,
      });
    })();
  });

  next();
}

module.exports = {
  auditMiddleware,
  recordAuditEvent,
  sanitizePayload,
  getClientIp,
};


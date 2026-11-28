const jwt = require('jsonwebtoken');
const { User } = require('../models');

const USER_AUTH_CACHE_TTL_MS = 30 * 1000;
const userAuthCache = new Map();

function invalidateUserAuthCache(userId) {
  if (!userId) return;
  userAuthCache.delete(String(userId));
}

async function resolveAuthenticatedUser(decoded) {
  const userId = decoded?.userId ? String(decoded.userId) : '';
  if (!/^[0-9a-fA-F]{24}$/.test(userId)) {
    return { _id: decoded.userId, role: decoded.role };
  }

  const cached = userAuthCache.get(userId);
  if (cached && Date.now() - cached.cachedAt < USER_AUTH_CACHE_TTL_MS) {
    return cached.user;
  }

  const dbUser = await User.findById(userId).select('role isVerified fullName username').lean();
  if (!dbUser) {
    userAuthCache.set(userId, { user: null, cachedAt: Date.now() });
    return null;
  }

  const user = {
    _id: decoded.userId,
    role: dbUser.role,
    fullName: dbUser.fullName,
    username: dbUser.username,
  };
  userAuthCache.set(userId, { user, cachedAt: Date.now() });
  return user;
}

// Verify JWT token middleware
const auth = async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ msg: 'No token, authorization denied' });
    }
    const token = authHeader.replace('Bearer ', '');
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const resolvedUser = await resolveAuthenticatedUser(decoded);
    if (!resolvedUser) {
      return res.status(401).json({ msg: 'User account no longer exists' });
    }

    req.user = resolvedUser;
    req.token = token;
    next();
  } catch (error) {
    console.error('Auth middleware error:', error.message);
    res.status(401).json({ msg: 'Token is not valid' });
  }
};

// Role-based access control middleware
const roleHierarchy = {
  owner: ['owner', 'director', 'president_director', 'operational_director', 'admin', 'admin_project', 'supervisor', 'site_manager'],
  director: ['director', 'president_director', 'operational_director', 'owner'],
  project_manager: ['project_manager', 'site_manager', 'director', 'operational_director', 'president_director', 'owner'],
  supervisor: ['supervisor', 'site_manager', 'admin_project', 'foreman', 'owner'],
  finance: ['finance', 'admin_project', 'director', 'operational_director', 'president_director', 'owner'],
  admin: ['admin', 'admin_project', 'owner']
};

const authorize = (...roles) => {
  return (req, res, next) => {
    const userRole = (req.user?.role || '').toLowerCase();
    
    // Owner always has universal system access
    if (userRole === 'owner') {
      return next();
    }

    let expandedRoles = new Set(roles.map(r => r.toLowerCase()));

    roles.forEach(role => {
      const lowerRole = role.toLowerCase();
      if (roleHierarchy[lowerRole]) {
        roleHierarchy[lowerRole].forEach(r => expandedRoles.add(r.toLowerCase()));
      }
    });

    if (!expandedRoles.has(userRole)) {
      return res.status(403).json({ msg: 'Access denied. Insufficient permissions.' });
    }
    next();
  };
};

// Optional auth - doesn't fail if no token
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.header('Authorization');
    
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.replace('Bearer ', '');
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const resolvedUser = await resolveAuthenticatedUser(decoded);
      if (resolvedUser) {
        req.user = resolvedUser;
        req.token = token;
      }
    }
    next();
  } catch (error) {
    // Continue without auth
    next();
  }
};

// Tolerant middleware: accepts JWT Bearer OR X-API-Key
const apiKeyAuth = require('./apiKeyAuth');
const authOrApiKey = (req, res, next) => {
  if (req.header('X-API-Key') || req.header('x-api-key')) {
    return apiKeyAuth(req, res, () => {
      req.user = {
        _id: req.apiKey?.createdBy || null,
        role: 'admin',
        isApiKey: true,
        fullName: req.apiKey?.name ? `API Key: ${req.apiKey.name}` : 'API Key',
        username: req.apiKey?.keyPrefix || 'api-key',
      };
      next();
    });
  }
  return auth(req, res, next);
};

module.exports = { auth, authorize, optionalAuth, authOrApiKey, invalidateUserAuthCache };

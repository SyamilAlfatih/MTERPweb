const rateLimit = require('express-rate-limit');
const { ipKeyGenerator } = rateLimit;

// Rate limiter for file/document uploads
// Max 10 uploads per user per 15-minute window
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  keyGenerator: (req, res) => {
    // Rate limit per authenticated user. If not authenticated, fall back to IPv6-safe IP key
    if (req.user?._id) return req.user._id.toString();
    return ipKeyGenerator(req.ip || req.socket?.remoteAddress || '127.0.0.1');
  },
  message: { msg: 'Too many uploads. Please try again after 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Rate limiter for auth endpoints (login, register)
// Max 10 attempts per IP per 15-minute window
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { msg: 'Too many attempts. Please try again after 15 minutes.' },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = { uploadLimiter, authLimiter };

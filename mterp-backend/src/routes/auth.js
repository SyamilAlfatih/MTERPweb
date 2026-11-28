const express = require('express');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const crypto = require('crypto');
const { User, AuditLog } = require('../models');
const { auth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { uploadLimiter } = require('../middleware/rateLimiter');
const {
  generateTotpSecret,
  encryptTotpSecret,
  decryptTotpSecret,
  verifyTotpToken,
  buildOtpAuthUrl,
  generateBackupCodes,
  verifyStepUpAuth,
} = require('../utils/totp');

const router = express.Router();

// Generate JWT token
const generateToken = (userId, role) => {
  return jwt.sign({ userId, role }, process.env.JWT_SECRET, { expiresIn: '7d' });
};

// Generate OTP
const generateOTP = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

// Email transporter (configure in production)
const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST || 'smtp.gmail.com',
  port: process.env.EMAIL_PORT || 587,
  secure: false,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, fullName } = req.body;

    if (
      typeof username !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      (fullName !== undefined && typeof fullName !== 'string')
    ) {
      return res.status(400).json({ msg: 'Invalid input types' });
    }

    // Check if user exists
    const existingUser = await User.findOne({
      $or: [{ email }, { username }]
    });

    if (existingUser) {
      return res.status(400).json({ msg: 'User already exists' });
    }

    // Generate OTP
    const otp = generateOTP();
    const otpExpiry = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Create user
    const user = new User({
      username,
      email,
      password,
      fullName,
      role: 'worker',
      otp: {
        code: otp,
        expiresAt: otpExpiry,
      },
    });

    await user.save();

    res.locals.auditActor = user;
    res.locals.auditEntityId = user._id.toString();
    res.locals.auditSummary = `Registrasi akun baru: ${user.fullName} (@${user.username})`;

    // Send OTP email (in production)
    if (process.env.EMAIL_USER) {
      transporter.sendMail({
        from: process.env.EMAIL_USER,
        to: email,
        subject: 'MTERP - Verifikasi Email',
        html: `
          <h2>Verifikasi Email MTERP</h2>
          <p>Kode OTP Anda: <strong>${otp}</strong></p>
          <p>Kode berlaku selama 10 menit.</p>
        `,
      }).catch(emailError => console.log('Email sending failed:', emailError.message));
    }

    res.status(201).json({
      msg: 'Registration successful. Check your email for OTP.',
    });
  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/auth/verify
router.post('/verify', async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (typeof email !== 'string' || typeof otp !== 'string') {
      return res.status(400).json({ msg: 'Invalid input types' });
    }

    res.locals.auditActorUsername = email || '';

    const user = await User.findOne({ email });

    if (!user) {
      res.locals.auditActorName = email ? `Unknown (${email})` : 'Unknown User';
      return res.status(404).json({ msg: 'User not found' });
    }

    res.locals.auditActor = user;
    res.locals.auditEntityId = user._id.toString();

    if (user.isVerified) {
      return res.status(400).json({ msg: 'User already verified' });
    }

    if (!user.otp || !user.otp.code) {
      return res.status(400).json({ msg: 'Invalid OTP' });
    }

    if (user.otp.code !== otp) {
      user.otp.attempts = (user.otp.attempts || 0) + 1;
      if (user.otp.attempts >= 5) {
        user.otp = undefined;
      }
      user.markModified('otp');
      await user.save();
      return res.status(400).json({ msg: 'Invalid OTP' });
    }

    if (new Date() > user.otp.expiresAt) {
      return res.status(400).json({ msg: 'OTP expired' });
    }

    // Verify user
    user.isVerified = true;
    user.otp = undefined;
    await user.save();

    res.json({ msg: 'Email verified successfully' });
  } catch (error) {
    console.error('Verify error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ msg: 'Invalid input types' });
    }

    // Find user by username or email
    const user = await User.findOne({
      $or: [{ username }, { email: username }]
    });

    if (!user) {
      res.locals.auditActorName = username ? `Unknown (${username})` : 'Unknown User';
      res.locals.auditActorUsername = username || '';
      res.locals.auditSummary = `Login gagal: akun "${username || '-'}" tidak ditemukan`;
      return res.status(401).json({ msg: 'Invalid credentials' });
    }

    // Check password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      res.locals.auditActor = user;
      res.locals.auditEntityId = user._id.toString();
      res.locals.auditSummary = `Login gagal: password salah untuk ${user.username}`;
      return res.status(401).json({ msg: 'Invalid credentials' });
    }

    // Check if email is verified
    if (!user.isVerified) {
      res.locals.auditActor = user;
      res.locals.auditEntityId = user._id.toString();
      res.locals.auditSummary = `Login gagal: akun ${user.username} belum diverifikasi`;
      return res.status(401).json({ msg: 'Please verify your email first' });
    }

    // Generate token
    const token = generateToken(user._id, user.role);

    res.locals.auditActor = user;
    res.locals.auditEntityId = user._id.toString();
    res.locals.auditSummary = `Login berhasil: ${user.fullName} (${user.role})`;

    res.json({
      ...user.toJSON(),
      token,
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/auth/me - Get current user
router.get('/me', async (req, res) => {
  try {
    const authHeader = req.header('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ msg: 'No token' });
    }

    const token = authHeader.replace('Bearer ', '');
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.userId);

    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    res.status(401).json({ msg: 'Invalid token' });
  }
});

// PUT /api/auth/profile - Update user profile
router.put('/profile', auth, async (req, res) => {
  try {
    const { fullName, email, phone, address, paymentInfo } = req.body;

    const updateData = {};
    if (fullName) updateData.fullName = fullName;
    if (email) updateData.email = email;
    if (phone) updateData.phone = phone;
    if (address) updateData.address = address;
    if (req.body.bpjsTk !== undefined) updateData.bpjsTk = req.body.bpjsTk ? String(req.body.bpjsTk).trim() : '';
    if (req.body.bpjsKesehatan !== undefined) updateData.bpjsKesehatan = req.body.bpjsKesehatan ? String(req.body.bpjsKesehatan).trim() : '';
    if (paymentInfo) {
      if (paymentInfo.bankAccount !== undefined) updateData['paymentInfo.bankAccount'] = paymentInfo.bankAccount;
      if (paymentInfo.bankPlatform !== undefined) updateData['paymentInfo.bankPlatform'] = paymentInfo.bankPlatform;
      if (paymentInfo.accountName !== undefined) updateData['paymentInfo.accountName'] = paymentInfo.accountName;
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: updateData },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// PUT /api/auth/profile/photo - Update profile photo
router.put('/profile/photo', auth, uploadLimiter, upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ msg: 'No photo uploaded' });
    }

    const photoUrl = req.file.path;

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { profileImage: photoUrl } },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('Update photo error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// DELETE /api/auth/profile/photo - Remove profile photo
router.delete('/profile/photo', auth, async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $unset: { profileImage: 1 } },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ msg: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('Delete photo error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// GET /api/auth/2fa/status - Check current user's 2FA Authenticator status
router.get('/2fa/status', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('+twoFactorBackupCodes');
    if (!user) return res.status(404).json({ msg: 'User not found' });
    res.json({
      twoFactorEnabled: Boolean(user.twoFactorEnabled),
      backupCodesRemaining: Array.isArray(user.twoFactorBackupCodes) ? user.twoFactorBackupCodes.length : 0,
    });
  } catch (error) {
    console.error('2FA status error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/auth/2fa/setup - Generate encrypted pending TOTP secret & otpauth URL
router.post('/2fa/setup', auth, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password || typeof password !== 'string') {
      return res.status(400).json({ msg: 'Password akun wajib diisi untuk memulai konfigurasi 2FA.' });
    }

    const user = await User.findById(req.user._id).select('+password +twoFactorPendingSecretEnc');
    if (!user) return res.status(404).json({ msg: 'User not found' });

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ msg: 'Password akun salah.' });
    }

    const secret = generateTotpSecret(20);
    user.twoFactorPendingSecretEnc = encryptTotpSecret(secret);
    await user.save();

    const accountName = user.email || user.username;
    const otpauthUrl = buildOtpAuthUrl({ secret, accountName, issuer: 'MTERP' });

    res.json({
      secret,
      otpauthUrl,
      issuer: 'MTERP',
      accountName,
    });
  } catch (error) {
    console.error('2FA setup error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/auth/2fa/verify-enable - Verify first 6-digit TOTP code & enable 2FA with backup codes
router.post('/2fa/verify-enable', auth, async (req, res) => {
  try {
    const { totpCode } = req.body;
    if (!totpCode || typeof totpCode !== 'string') {
      return res.status(400).json({ msg: 'Kode 6-digit dari aplikasi Authenticator wajib diisi.' });
    }

    const user = await User.findById(req.user._id).select(
      '+twoFactorPendingSecretEnc +twoFactorSecretEnc +twoFactorBackupCodes'
    );
    if (!user || !user.twoFactorPendingSecretEnc) {
      return res.status(400).json({ msg: 'Sesi setup 2FA belum dimulai. Klik Setup 2FA terlebih dahulu.' });
    }

    const plainSecret = decryptTotpSecret(user.twoFactorPendingSecretEnc);
    const isValid = verifyTotpToken(plainSecret, totpCode, { window: 1 });
    if (!isValid) {
      return res.status(400).json({ msg: 'Kode 6-digit tidak cocok. Pastikan waktu perangkat Anda sinkron.' });
    }

    const { plainCodes, hashedCodes } = generateBackupCodes(8);
    user.twoFactorSecretEnc = user.twoFactorPendingSecretEnc;
    user.twoFactorPendingSecretEnc = null;
    user.twoFactorEnabled = true;
    user.twoFactorBackupCodes = hashedCodes;
    await user.save();

    try {
      await AuditLog.create({
        action: 'ENABLE_2FA_TOTP',
        module: 'auth',
        method: 'POST',
        endpoint: '/api/auth/2fa/verify-enable',
        actorId: user._id,
        actorName: user.fullName,
        actorUsername: user.username,
        actorRole: user.role,
        entityType: 'User',
        entityId: user._id.toString(),
        summary: `${user.fullName} mengaktifkan autentikasi dua faktor (TOTP 2FA Authenticator)`,
        statusCode: 200,
        success: true,
      });
    } catch (auditErr) {
      console.error('Failed to log 2FA enable audit:', auditErr.message);
    }

    res.json({
      msg: '2FA Authenticator berhasil diaktifkan.',
      twoFactorEnabled: true,
      backupCodes: plainCodes,
    });
  } catch (error) {
    console.error('2FA verify-enable error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

// POST /api/auth/2fa/disable - Disable 2FA (requires Step-Up verification)
router.post('/2fa/disable', auth, async (req, res) => {
  try {
    const { password, totpCode } = req.body;
    const user = await User.findById(req.user._id).select(
      '+password +twoFactorSecretEnc +twoFactorBackupCodes +stepUpFailedAttempts +stepUpLockedUntil'
    );
    if (!user) return res.status(404).json({ msg: 'User not found' });

    const stepUp = await verifyStepUpAuth(user, { passphrase: password, totpCode });
    if (!stepUp.verified) {
      return res.status(stepUp.status || 401).json({ msg: stepUp.msg });
    }

    user.twoFactorEnabled = false;
    user.twoFactorSecretEnc = null;
    user.twoFactorPendingSecretEnc = null;
    user.twoFactorBackupCodes = [];
    await user.save();

    res.json({
      msg: '2FA Authenticator berhasil dinonaktifkan.',
      twoFactorEnabled: false,
    });
  } catch (error) {
    console.error('2FA disable error:', error);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;


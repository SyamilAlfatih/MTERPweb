const crypto = require('crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const MAX_STEP_UP_ATTEMPTS = 5;
const STEP_UP_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

function getEncryptionKey() {
  const rawSecret = process.env.JWT_SECRET || 'mterp-fallback-totp-secret-key-2026';
  return crypto.scryptSync(rawSecret, 'mterp-totp-aes-256-gcm-salt', 32);
}

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

function base32Decode(base32Str) {
  const clean = String(base32Str || '')
    .toUpperCase()
    .replace(/=+$/, '')
    .replace(/[^A-Z2-7]/g, '');

  let bits = 0;
  let value = 0;
  const bytes = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

function generateTotpSecret(byteLength = 20) {
  return base32Encode(crypto.randomBytes(byteLength));
}

function encryptTotpSecret(plainSecret) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainSecret), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptTotpSecret(cipherPayload) {
  if (!cipherPayload || typeof cipherPayload !== 'string') return null;
  const parts = cipherPayload.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, encHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function computeHotp(secretBase32, counter, digits = 6) {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  let tmp = BigInt(counter);
  for (let i = 7; i >= 0; i--) {
    buf[i] = Number(tmp & 0xffn);
    tmp >>= 8n;
  }

  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % Math.pow(10, digits);
  return String(otp).padStart(digits, '0');
}

function generateTotpCode(secretBase32, timestampMs = Date.now(), stepSeconds = 30, digits = 6) {
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  return computeHotp(secretBase32, counter, digits);
}

function constantTimeEquals(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (strA.length !== strB.length) return false;
  return crypto.timingSafeEqual(Buffer.from(strA, 'utf8'), Buffer.from(strB, 'utf8'));
}

function verifyTotpToken(secretBase32, candidateToken, { window = 1, timestampMs = Date.now(), stepSeconds = 30 } = {}) {
  const normalized = String(candidateToken || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized) || !secretBase32) return false;

  const currentCounter = Math.floor(timestampMs / 1000 / stepSeconds);
  for (let errorWindow = -window; errorWindow <= window; errorWindow++) {
    const expected = computeHotp(secretBase32, currentCounter + errorWindow, 6);
    if (constantTimeEquals(expected, normalized)) {
      return true;
    }
  }
  return false;
}

function buildOtpAuthUrl({ secret, accountName, issuer = 'MTERP' }) {
  const safeIssuer = encodeURIComponent(issuer);
  const safeAccount = encodeURIComponent(accountName || 'user');
  return `otpauth://totp/${safeIssuer}:${safeAccount}?secret=${encodeURIComponent(secret)}&issuer=${safeIssuer}&algorithm=SHA1&digits=6&period=30`;
}

function hashBackupCode(code) {
  const normalized = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return crypto.createHash('sha256').update(`mterp-backup:${normalized}`).digest('hex');
}

function generateBackupCodes(count = 8) {
  const plainCodes = [];
  const hashedCodes = [];
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  for (let i = 0; i < count; i++) {
    let raw = '';
    const bytes = crypto.randomBytes(8);
    for (let j = 0; j < 8; j++) {
      raw += chars[bytes[j] % chars.length];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    plainCodes.push(formatted);
    hashedCodes.push(hashBackupCode(formatted));
  }

  return { plainCodes, hashedCodes };
}

/**
 * Verifies Step-Up Authentication for a user using either:
 * 1. A 6-digit TOTP code (or 8-char backup code) if the user has 2FA enabled, OR
 * 2. The user's account passphrase.
 *
 * Enforces a 5-attempt / 15-minute lockout on the user document to prevent brute-forcing.
 */
async function verifyStepUpAuth(userDoc, { passphrase, totpCode } = {}) {
  if (!userDoc) {
    return { verified: false, status: 403, msg: 'User tidak ditemukan untuk verifikasi Step-Up.' };
  }

  const now = new Date();
  if (userDoc.stepUpLockedUntil && new Date(userDoc.stepUpLockedUntil) > now) {
    const remainingMin = Math.ceil((new Date(userDoc.stepUpLockedUntil).getTime() - now.getTime()) / 60000);
    return {
      verified: false,
      status: 429,
      msg: `Verifikasi Step-Up dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${remainingMin} menit.`,
    };
  }

  const trimmedTotp = typeof totpCode === 'string' ? totpCode.trim() : '';
  const trimmedPass = typeof passphrase === 'string' ? passphrase : '';

  if (!trimmedTotp && !trimmedPass) {
    return {
      verified: false,
      status: 400,
      msg: 'Verifikasi Step-Up wajib diisi (masukkan Kode 6-Digit Authenticator 2FA atau Passphrase akun Anda).',
    };
  }

  // 1. Try TOTP or Backup Code if totpCode was supplied
  if (trimmedTotp) {
    if (!userDoc.twoFactorEnabled || !userDoc.twoFactorSecretEnc) {
      return {
        verified: false,
        status: 400,
        msg: '2FA Authenticator belum diaktifkan pada akun Anda. Gunakan Passphrase akun atau aktifkan 2FA di menu Profil.',
      };
    }

    const secret = decryptTotpSecret(userDoc.twoFactorSecretEnc);
    const isTotpValid = verifyTotpToken(secret, trimmedTotp, { window: 1 });

    if (isTotpValid) {
      if (userDoc.stepUpFailedAttempts > 0 || userDoc.stepUpLockedUntil) {
        userDoc.stepUpFailedAttempts = 0;
        userDoc.stepUpLockedUntil = null;
        await userDoc.save();
      }
      return { verified: true, method: 'totp' };
    }

    // Check single-use backup codes
    const candidateHash = hashBackupCode(trimmedTotp);
    const backupList = Array.isArray(userDoc.twoFactorBackupCodes) ? userDoc.twoFactorBackupCodes : [];
    const matchIdx = backupList.findIndex((h) => constantTimeEquals(h, candidateHash));
    if (matchIdx !== -1) {
      userDoc.twoFactorBackupCodes.splice(matchIdx, 1);
      userDoc.stepUpFailedAttempts = 0;
      userDoc.stepUpLockedUntil = null;
      await userDoc.save();
      return { verified: true, method: 'totp' };
    }
  }

  // 2. Try account passphrase if provided
  if (trimmedPass) {
    const isPassMatch = await userDoc.comparePassword(trimmedPass);
    if (isPassMatch) {
      if (userDoc.stepUpFailedAttempts > 0 || userDoc.stepUpLockedUntil) {
        userDoc.stepUpFailedAttempts = 0;
        userDoc.stepUpLockedUntil = null;
        await userDoc.save();
      }
      return { verified: true, method: 'passphrase' };
    }
  }

  // Record failed attempt
  userDoc.stepUpFailedAttempts = (userDoc.stepUpFailedAttempts || 0) + 1;
  if (userDoc.stepUpFailedAttempts >= MAX_STEP_UP_ATTEMPTS) {
    userDoc.stepUpLockedUntil = new Date(Date.now() + STEP_UP_LOCKOUT_MS);
    await userDoc.save();
    return {
      verified: false,
      status: 429,
      msg: 'Terlalu banyak percobaan verifikasi gagal (5x). Akun dikunci untuk tindakan Step-Up selama 15 menit.',
    };
  }
  await userDoc.save();

  return {
    verified: false,
    status: 403,
    msg: trimmedTotp
      ? 'Kode 2FA Authenticator / Backup Code tidak valid.'
      : 'Passphrase otorisasi salah.',
  };
}

module.exports = {
  generateTotpSecret,
  encryptTotpSecret,
  decryptTotpSecret,
  generateTotpCode,
  verifyTotpToken,
  buildOtpAuthUrl,
  generateBackupCodes,
  hashBackupCode,
  verifyStepUpAuth,
};

import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { logger } from './logger.js';

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtp(email, otp) {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.scryptSync(`${email.toLowerCase()}:${otp}`, salt, 32).toString('hex');
  return `${salt}:${digest}`;
}

export function verifyOtpHash(email, otp, storedHash) {
  const [salt, key] = String(storedHash || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(`${email.toLowerCase()}:${otp}`, salt, 32);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

// ── Security Headers Middleware ──────────────────────────────────────────────
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );
  next();
}

// ── CSRF Origin / Referer Verification ───────────────────────────────────────
export function csrfOriginCheck(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

  const host = req.headers.host;
  const origin = req.headers.origin;
  const referer = req.headers.referer;

  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        logger.warn('SECURITY', 'Blocked cross-origin state-changing request', {
          method: req.method,
          path: req.path,
          origin,
          host,
        });
        return res.status(403).json({ error: 'Cross-origin request blocked.' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  } else if (referer) {
    try {
      const refHost = new URL(referer).host;
      if (refHost !== host) {
        logger.warn('SECURITY', 'Blocked cross-site referer request', {
          method: req.method,
          path: req.path,
          referer,
          host,
        });
        return res.status(403).json({ error: 'Cross-site request blocked.' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid request referer.' });
    }
  }
  next();
}

// ── Sliding-Window Rate Limiter ──────────────────────────────────────────────
export function createRateLimiter({ windowMs, maxRequests, scope = 'RATE_LIMIT' }) {
  const hits = new Map();

  // Periodic cleanup every 5 minutes
  setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) hits.delete(key);
      else hits.set(key, fresh);
    }
  }, 5 * 60 * 1000).unref();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);

    if (list.length >= maxRequests) {
      const retrySec = Math.ceil((windowMs - (now - list[0])) / 1000);
      res.setHeader('Retry-After', String(retrySec));
      logger.warn('SECURITY', `Rate limit exceeded (${scope})`, { ip, path: req.path, retrySec });
      return res.status(429).json({
        error: `Too many requests. Please wait ${retrySec} seconds and try again.`,
      });
    }

    list.push(now);
    hits.set(ip, list);
    next();
  };
}

// ── Account Login Brute-Force Lockout ────────────────────────────────────────
const failedLogins = new Map();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

export function checkLoginLockout(email) {
  const key = String(email || '').toLowerCase();
  const record = failedLogins.get(key);
  if (!record) return { locked: false };
  if (record.lockedUntil && Date.now() < record.lockedUntil) {
    const mins = Math.ceil((record.lockedUntil - Date.now()) / 60000);
    return { locked: true, retryMinutes: mins };
  }
  if (record.lockedUntil && Date.now() >= record.lockedUntil) {
    failedLogins.delete(key);
  }
  return { locked: false };
}

export function recordFailedLogin(email) {
  const key = String(email || '').toLowerCase();
  const record = failedLogins.get(key) || { count: 0, lockedUntil: null };
  record.count += 1;
  if (record.count >= MAX_FAILED_ATTEMPTS) {
    record.lockedUntil = Date.now() + LOCKOUT_MS;
    logger.warn('SECURITY', 'Account temporarily locked after repeated failed logins', {
      email: key,
      attempts: record.count,
      lockoutMinutes: 15,
    });
  }
  failedLogins.set(key, record);
}

export function clearFailedLogins(email) {
  failedLogins.delete(String(email || '').toLowerCase());
}

// ── Password Strength Validation ─────────────────────────────────────────────
export function validatePasswordStrength(password) {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password is too long (max 128 characters).';
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include both letters and numbers.';
  }
  return null;
}

// ── Email OTP Delivery (SMTP via Nodemailer + Safe Dev Fallback) ─────────────
export async function sendOtpEmail(email, name, otp) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;

  if (SMTP_HOST && SMTP_USER && SMTP_PASS) {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      secure: Number(SMTP_PORT) === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });

    await transporter.sendMail({
      from: SMTP_FROM || `"FixTrack Security" <${SMTP_USER}>`,
      to: email,
      subject: `Your FixTrack Verification Code: ${otp}`,
      text: `Hello ${name || 'Technician'},\n\nYour FixTrack signup verification code is: ${otp}\n\nThis code expires in 10 minutes. If you did not request this, please ignore this email.`,
      html: `
        <div style="font-family:sans-serif;max-width:460px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;">
          <h2 style="margin:0 0 12px;color:#111827;">FixTrack Verification Code</h2>
          <p style="color:#374151;">Hello ${name || 'Technician'},</p>
          <p style="color:#374151;">Use the 6-digit code below to verify your email and complete your account setup:</p>
          <div style="font-size:32px;font-weight:800;letter-spacing:6px;text-align:center;padding:16px;background:#fef3c7;color:#92400e;border-radius:10px;margin:18px 0;">${otp}</div>
          <p style="font-size:13px;color:#6b7280;">This code expires in 10 minutes. Never share this code with anyone.</p>
        </div>
      `,
    });

    logger.info('AUTH', 'OTP email sent via SMTP', { email, smtpHost: SMTP_HOST });
    return { delivery: 'smtp' };
  }

  // Dev/Local fallback when SMTP environment variables are not configured yet
  logger.warn('AUTH', 'SMTP not configured — OTP generated in local verification mode', { email });
  return { delivery: 'dev_preview', devOtp: otp };
}

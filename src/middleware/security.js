const crypto = require('crypto');
const { getSecretKey, loadUsers, verifyPassword } = require('../config/store');

const SESSION_COOKIE_NAME = 'moph_erp_session';
const SESSION_TTL_MS = Number(process.env.SESSION_TTL_HOURS || 12) * 60 * 60 * 1000;
const FALLBACK_DEFAULT_PASSWORD = 'admin1234';

function isAuthEnabled() {
  return String(process.env.AUTH_ENABLED || 'true').trim().toLowerCase() !== 'false';
}

function isUsingDefaultPassword() {
  const configured = (process.env.ADMIN_PASSWORD || '').trim();
  return !configured || configured === FALLBACK_DEFAULT_PASSWORD || configured === 'change_this_strong_admin_password';
}

function getAdminCredentials() {
  const configured = (process.env.ADMIN_PASSWORD || '').trim();
  return {
    username: (process.env.ADMIN_USERNAME || 'admin').trim(),
    password: configured && configured !== 'change_this_strong_admin_password'
      ? configured
      : FALLBACK_DEFAULT_PASSWORD
  };
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) {
    // Constant-time dummy comparison to avoid timing leak on length
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function signSessionToken(username, role = 'admin') {
  const payloadObj = {
    u: username,
    r: role,
    exp: Date.now() + SESSION_TTL_MS
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSecretKey())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;

  const expectedSig = crypto
    .createHmac('sha256', getSecretKey())
    .update(payloadB64)
    .digest('base64url');

  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload.u || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function setSessionCookie(res, token, req) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https' ||
    process.env.COOKIE_SECURE === 'true';

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`
  );
}

function authenticateCredentials(username, password) {
  const cleanUser = String(username || '').trim();
  const cleanPass = String(password || '');
  if (!cleanUser || !cleanPass) return null;

  // 1. Check primary admin from docker-compose.yml / env
  const envAdmin = getAdminCredentials();
  if (safeEqual(cleanUser, envAdmin.username) && safeEqual(cleanPass, envAdmin.password)) {
    return {
      username: envAdmin.username,
      role: 'admin',
      isEnvAdmin: true,
      usingDefaultPassword: isUsingDefaultPassword()
    };
  }

  // 2. Check custom users stored in /app/data/users.json
  const users = loadUsers();
  const matched = users.find((u) => String(u.username || '').toLowerCase() === cleanUser.toLowerCase());
  if (!matched || matched.active === false) {
    return null;
  }

  if (!verifyPassword(cleanPass, matched.passwordHash)) {
    return null;
  }

  return {
    username: matched.username,
    displayName: matched.displayName || matched.username,
    role: matched.role === 'admin' ? 'admin' : 'user',
    isEnvAdmin: false,
    usingDefaultPassword: false
  };
}

function getAuthenticatedUser(req) {
  if (!isAuthEnabled()) return { username: 'local-admin', role: 'admin', authEnabled: false };
  const cookies = parseCookies(req);
  const payload = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  if (!payload) return null;
  return {
    username: payload.u,
    role: payload.r === 'user' ? 'user' : 'admin',
    authEnabled: true
  };
}

function requireAuth(req, res, next) {
  if (!isAuthEnabled()) {
    req.user = { username: 'local-admin', role: 'admin', authEnabled: false };
    return next();
  }
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({
      ok: false,
      authRequired: true,
      error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน'
    });
  }
  req.user = user;
  return next();
}

function requireAdmin(req, res, next) {
  if (!isAuthEnabled()) return next();
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      ok: false,
      error: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถจัดการผู้ใช้งานได้'
    });
  }
  return next();
}

function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "connect-src 'self'",
      "font-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; ')
  );
  next();
}

function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now > entry.resetAt) hits.delete(key);
    }
  }, Math.max(windowMs, 60000));
  if (timer.unref) timer.unref();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(ip);

    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }

    entry.count += 1;
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        ok: false,
        error: message || `คำขอมากเกินกำหนด กรุณารอ ${retrySec} วินาที`
      });
    }
    return next();
  };
}

function buildCorsOptions() {
  const raw = (process.env.CORS_ORIGINS || '').trim();
  if (!raw) {
    // Deny cross-origin browser requests by default; same-origin works without CORS headers
    return { origin: false };
  }
  const allowed = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    origin(origin, callback) {
      if (!origin || allowed.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true
  };
}

module.exports = {
  isAuthEnabled,
  isUsingDefaultPassword,
  getAdminCredentials,
  authenticateCredentials,
  safeEqual,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  getAuthenticatedUser,
  requireAuth,
  requireAdmin,
  securityHeaders,
  createRateLimiter,
  buildCorsOptions
};

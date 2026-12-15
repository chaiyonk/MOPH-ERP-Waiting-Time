const express = require('express');
const {
  isAuthEnabled,
  isUsingDefaultPassword,
  getAdminCredentials,
  safeEqual,
  signSessionToken,
  setSessionCookie,
  clearSessionCookie,
  getAuthenticatedUser,
  createRateLimiter
} = require('../middleware/security');

const router = express.Router();

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'พยายามเข้าสู่ระบบผิดพลาดเกินกำหนด กรุณารอ 15 นาทีแล้วลองใหม่'
});

router.get('/status', (req, res) => {
  const authEnabled = isAuthEnabled();
  const user = getAuthenticatedUser(req);
  res.json({
    ok: true,
    authEnabled,
    authenticated: Boolean(user),
    username: user?.username || null,
    usingDefaultPassword: authEnabled && isUsingDefaultPassword()
  });
});

router.post('/login', loginRateLimiter, (req, res) => {
  if (!isAuthEnabled()) {
    return res.json({
      ok: true,
      authEnabled: false,
      authenticated: true,
      username: 'local-admin'
    });
  }

  const { username, password } = req.body || {};
  const expected = getAdminCredentials();

  const userOk = safeEqual(String(username || '').trim(), expected.username);
  const passOk = safeEqual(String(password || ''), expected.password);

  if (!userOk || !passOk) {
    return res.status(401).json({
      ok: false,
      error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'
    });
  }

  const token = signSessionToken(expected.username);
  setSessionCookie(res, token, req);
  return res.json({
    ok: true,
    authEnabled: true,
    authenticated: true,
    username: expected.username,
    usingDefaultPassword: isUsingDefaultPassword()
  });
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

module.exports = router;

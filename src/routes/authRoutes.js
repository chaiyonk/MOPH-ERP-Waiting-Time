const express = require('express');
const {
  isAuthEnabled,
  isUsingDefaultPassword,
  getAdminCredentials,
  authenticateCredentials,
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
  const envAdmin = getAdminCredentials();
  const isEnvAdminSession = Boolean(user && user.username === envAdmin.username);

  res.json({
    ok: true,
    authEnabled,
    authenticated: Boolean(user),
    username: user?.username || null,
    role: user?.role || null,
    usingDefaultPassword: authEnabled && isEnvAdminSession && isUsingDefaultPassword()
  });
});

router.post('/login', loginRateLimiter, (req, res) => {
  if (!isAuthEnabled()) {
    return res.json({
      ok: true,
      authEnabled: false,
      authenticated: true,
      username: 'local-admin',
      role: 'admin',
      usingDefaultPassword: false
    });
  }

  const { username, password } = req.body || {};
  const result = authenticateCredentials(username, password);

  if (!result) {
    return res.status(401).json({
      ok: false,
      error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'
    });
  }

  const token = signSessionToken(result.username, result.role);
  setSessionCookie(res, token, req);
  return res.json({
    ok: true,
    authEnabled: true,
    authenticated: true,
    username: result.username,
    role: result.role,
    usingDefaultPassword: Boolean(result.usingDefaultPassword)
  });
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

module.exports = router;

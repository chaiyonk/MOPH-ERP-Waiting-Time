const express = require('express');
const { loadUsers, saveUsers, hashPassword } = require('../config/store');
const { getAdminCredentials } = require('../middleware/security');
const logger = require('../utils/logger');

const router = express.Router();
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,32}$/;

function sanitizeUser(u) {
  return {
    username: u.username,
    displayName: u.displayName || u.username,
    role: u.role === 'admin' ? 'admin' : 'user',
    active: u.active !== false,
    isEnvAdmin: false,
    createdAt: u.createdAt || null,
    updatedAt: u.updatedAt || null
  };
}

router.get('/', (_req, res) => {
  const envAdmin = getAdminCredentials();
  const primaryEntry = {
    username: envAdmin.username,
    displayName: 'Primary Admin (docker-compose.yml)',
    role: 'admin',
    active: true,
    isEnvAdmin: true,
    createdAt: null,
    updatedAt: null
  };

  const customUsers = loadUsers().map(sanitizeUser);
  return res.json({
    ok: true,
    data: [primaryEntry, ...customUsers]
  });
});

router.post('/', (req, res) => {
  const { username, displayName, password, role } = req.body || {};
  const cleanUser = String(username || '').trim();
  const cleanDisplay = String(displayName || '').trim() || cleanUser;
  const cleanPass = String(password || '');
  const cleanRole = role === 'admin' ? 'admin' : 'user';

  if (!USERNAME_REGEX.test(cleanUser)) {
    return res.status(400).json({
      ok: false,
      error: 'Username ต้องยาว 3–32 ตัวอักษร และใช้ได้เฉพาะ a-z, A-Z, 0-9, ., _, -'
    });
  }
  if (cleanPass.length < 6) {
    return res.status(400).json({
      ok: false,
      error: 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร'
    });
  }

  const envAdmin = getAdminCredentials();
  if (cleanUser.toLowerCase() === envAdmin.username.toLowerCase()) {
    return res.status(409).json({
      ok: false,
      error: `ชื่อผู้ใช้ "${cleanUser}" ซ้ำกับบัญชี Admin หลักใน docker-compose.yml`
    });
  }

  const users = loadUsers();
  if (users.some((u) => String(u.username || '').toLowerCase() === cleanUser.toLowerCase())) {
    return res.status(409).json({
      ok: false,
      error: `ชื่อผู้ใช้ "${cleanUser}" มีอยู่ในระบบแล้ว`
    });
  }

  const nowIso = new Date().toISOString();
  const newUser = {
    username: cleanUser,
    displayName: cleanDisplay,
    role: cleanRole,
    active: true,
    passwordHash: hashPassword(cleanPass),
    createdAt: nowIso,
    updatedAt: nowIso
  };

  users.push(newUser);
  saveUsers(users);
  logger.info('USERS', 'CREATE', { username: cleanUser, role: cleanRole, by: req.user?.username });

  return res.status(201).json({
    ok: true,
    message: `เพิ่มผู้ใช้งาน "${cleanUser}" เรียบร้อยแล้ว`,
    data: sanitizeUser(newUser)
  });
});

router.put('/:username', (req, res) => {
  const targetUser = String(req.params.username || '').trim();
  const envAdmin = getAdminCredentials();

  if (targetUser.toLowerCase() === envAdmin.username.toLowerCase()) {
    return res.status(400).json({
      ok: false,
      error: 'บัญชี Admin หลักต้องแก้ไขในไฟล์ docker-compose.yml'
    });
  }

  const users = loadUsers();
  const idx = users.findIndex((u) => String(u.username || '').toLowerCase() === targetUser.toLowerCase());
  if (idx === -1) {
    return res.status(404).json({ ok: false, error: `ไม่พบผู้ใช้งาน "${targetUser}"` });
  }

  const { displayName, role, active, password } = req.body || {};
  const user = users[idx];

  if (typeof displayName === 'string' && displayName.trim()) {
    user.displayName = displayName.trim();
  }
  if (role === 'admin' || role === 'user') {
    user.role = role;
  }
  if (typeof active === 'boolean') {
    if (!active && req.user?.username?.toLowerCase() === user.username.toLowerCase()) {
      return res.status(400).json({ ok: false, error: 'ไม่สามารถปิดการใช้งานบัญชีที่กำลังล็อกอินอยู่ได้' });
    }
    user.active = active;
  }
  if (typeof password === 'string' && password.length > 0) {
    if (password.length < 6) {
      return res.status(400).json({ ok: false, error: 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร' });
    }
    user.passwordHash = hashPassword(password);
  }

  user.updatedAt = new Date().toISOString();
  users[idx] = user;
  saveUsers(users);
  logger.info('USERS', 'UPDATE', { username: user.username, role: user.role, active: user.active, by: req.user?.username });

  return res.json({
    ok: true,
    message: `อัปเดตผู้ใช้งาน "${user.username}" เรียบร้อยแล้ว`,
    data: sanitizeUser(user)
  });
});

router.delete('/:username', (req, res) => {
  const targetUser = String(req.params.username || '').trim();
  const envAdmin = getAdminCredentials();

  if (targetUser.toLowerCase() === envAdmin.username.toLowerCase()) {
    return res.status(400).json({ ok: false, error: 'ไม่สามารถลบบัญชี Admin หลักได้' });
  }
  if (req.user?.username?.toLowerCase() === targetUser.toLowerCase()) {
    return res.status(400).json({ ok: false, error: 'ไม่สามารถลบบัญชีที่กำลังล็อกอินอยู่ได้' });
  }

  const users = loadUsers();
  const filtered = users.filter((u) => String(u.username || '').toLowerCase() !== targetUser.toLowerCase());
  if (filtered.length === users.length) {
    return res.status(404).json({ ok: false, error: `ไม่พบผู้ใช้งาน "${targetUser}"` });
  }

  saveUsers(filtered);
  logger.warn('USERS', 'DELETE', { username: targetUser, by: req.user?.username });

  return res.json({
    ok: true,
    message: `ลบผู้ใช้งาน "${targetUser}" เรียบร้อยแล้ว`
  });
});

module.exports = router;

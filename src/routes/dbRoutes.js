const express = require('express');
const { getSafeConfig, testConnection, updateAndReloadPool } = require('../db/poolManager');

const router = express.Router();

router.get('/config', (_req, res) => {
  res.json({
    ok: true,
    data: getSafeConfig()
  });
});

router.post('/test', async (req, res) => {
  try {
    const override = req.body && Object.keys(req.body).length > 0 ? req.body : null;
    const result = await testConnection(override);
    return res.json({ ok: true, data: result });
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err.message || 'ไม่สามารถเชื่อมต่อฐานข้อมูล MariaDB ได้',
      code: err.code || null
    });
  }
});

router.put('/config', async (req, res) => {
  const { host, port, database, user, password, clearPassword, charset, collation, connectionLimit, connectTimeout } = req.body || {};

  if (!host || !String(host).trim()) {
    return res.status(400).json({ ok: false, error: 'กรุณาระบุ Host ของ MariaDB' });
  }
  if (!database || !String(database).trim()) {
    return res.status(400).json({ ok: false, error: 'กรุณาระบุชื่อ Database' });
  }
  if (!user || !String(user).trim()) {
    return res.status(400).json({ ok: false, error: 'กรุณาระบุ Username' });
  }

  const numericPort = Number(port || 3306);
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
    return res.status(400).json({ ok: false, error: 'Port ต้องเป็นตัวเลขระหว่าง 1 - 65535' });
  }

  try {
    const updated = await updateAndReloadPool({
      host: String(host).trim(),
      port: numericPort,
      database: String(database).trim(),
      user: String(user).trim(),
      password: typeof password === 'string' ? password : '',
      clearPassword: Boolean(clearPassword),
      charset: charset || 'utf8mb4',
      collation: collation || '',
      connectionLimit: Number(connectionLimit || 10),
      connectTimeout: Number(connectTimeout || 10000)
    });

    return res.json({
      ok: true,
      message: 'บันทึกการตั้งค่าและอัปเดต Connection Pool เรียบร้อยแล้ว (ไม่ต้องรีสตาร์ทระบบ)',
      data: updated
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถบันทึกการตั้งค่าฐานข้อมูลได้'
    });
  }
});

module.exports = router;

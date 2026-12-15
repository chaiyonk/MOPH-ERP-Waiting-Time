const express = require('express');
const { getSystemVersion, requestSystemUpdate } = require('../services/systemService');

const router = express.Router();

router.get('/version', async (req, res) => {
  const checkRemote = req.query.remote !== 'false';
  try {
    const data = await getSystemVersion({ checkRemote });
    return res.json({ ok: true, data });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถตรวจสอบเวอร์ชันได้'
    });
  }
});

router.post('/update', (_req, res) => {
  try {
    const data = requestSystemUpdate();
    return res.status(202).json({
      ok: true,
      message: 'ส่งคำสั่งอัปเดตไปยังเครื่อง Host แล้ว ระบบจะดึงโค้ดและ Rebuild อัตโนมัติภายใน ~1 นาที',
      data
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'ไม่สามารถสั่งอัปเดตระบบได้'
    });
  }
});

module.exports = router;

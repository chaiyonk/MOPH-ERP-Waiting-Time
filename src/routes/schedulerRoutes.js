const express = require('express');
const {
  getSchedulerStatus,
  updateSchedulerConfig,
  triggerRunNow
} = require('../services/schedulerService');
const { isValidDate } = require('../utils/validators');

const router = express.Router();

router.get('/status', (_req, res) => {
  res.json({
    ok: true,
    data: getSchedulerStatus()
  });
});

router.put('/config', (req, res) => {
  try {
    const status = updateSchedulerConfig(req.body || {});
    return res.json({
      ok: true,
      message: status.config.enabled
        ? `เปิดใช้งาน Auto-Submit อัตโนมัติเวลา ${status.config.times.join(', ')} น. เรียบร้อยแล้ว`
        : 'ปิดใช้งาน Auto-Submit อัตโนมัติเรียบร้อยแล้ว',
      data: status
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      ok: false,
      error: err.message || 'ไม่สามารถบันทึกการตั้งค่าเวลาอัตโนมัติได้'
    });
  }
});

router.post('/run-now', (req, res) => {
  const dateStr = req.body?.date || null;
  if (dateStr && !isValidDate(dateStr)) {
    return res.status(400).json({ ok: false, error: 'รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD' });
  }

  try {
    const result = triggerRunNow(dateStr);
    return res.status(202).json({ ok: true, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'ไม่สามารถเริ่มรัน Pipeline ได้'
    });
  }
});

module.exports = router;

const express = require('express');
const {
  getMophConfig,
  updateMophConfig,
  restoreDefaultMophConfig,
  submitToMophErp,
  submitDateRangeToMophErp,
  getHistory
} = require('../services/mophService');
const { isValidDate, getTodayBangkok, expandDateRange } = require('../utils/validators');

const router = express.Router();

router.get('/config', (_req, res) => {
  res.json({
    ok: true,
    data: getMophConfig()
  });
});

router.put('/config', (req, res) => {
  try {
    const updated = updateMophConfig(req.body || {});
    return res.json({
      ok: true,
      message: 'บันทึกการตั้งค่า MOPH-ERP API เรียบร้อยแล้ว',
      data: updated
    });
  } catch (err) {
    return res.status(err.statusCode || 400).json({
      ok: false,
      error: err.message || 'ไม่สามารถบันทึกการตั้งค่า API ได้'
    });
  }
});

router.post('/config/reset', (_req, res) => {
  const restored = restoreDefaultMophConfig();
  return res.json({
    ok: true,
    message: 'กู้คืนค่าเริ่มต้น MOPH-ERP API เรียบร้อยแล้ว',
    data: restored
  });
});

router.post('/submit', async (req, res) => {
  const dateStr = req.body?.date || req.query?.date || getTodayBangkok();
  if (!isValidDate(dateStr)) {
    return res.status(400).json({ ok: false, error: 'รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD' });
  }

  try {
    const result = await submitToMophErp(dateStr);
    return res.json({ ok: result.ok, data: result });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถส่งข้อมูลไปยัง MOPH-ERP ได้'
    });
  }
});

router.post('/submit-range', async (req, res) => {
  const { startDate, endDate } = req.body || {};
  const check = expandDateRange(startDate, endDate);
  if (!check.valid) {
    return res.status(400).json({ ok: false, error: check.error });
  }

  try {
    const result = await submitDateRangeToMophErp(startDate, endDate);
    return res.json({ ok: result.failedCount === 0, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'ไม่สามารถส่งข้อมูลช่วงวันที่ไปยัง MOPH-ERP ได้'
    });
  }
});

router.get('/history', (_req, res) => {
  res.json({
    ok: true,
    data: getHistory()
  });
});

module.exports = router;

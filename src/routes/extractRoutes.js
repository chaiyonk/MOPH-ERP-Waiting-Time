const express = require('express');
const { extractStage, clearStage, extractAll } = require('../services/extractService');
const { isValidDate, getTodayBangkok, normalizeStage } = require('../utils/validators');

const router = express.Router();

function resolveDate(req) {
  const raw = req.body?.date || req.query?.date || getTodayBangkok();
  if (!isValidDate(raw)) {
    return { valid: false, error: 'รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD' };
  }
  return { valid: true, date: raw };
}

function createStageExtractHandler(stageCode) {
  return async (req, res) => {
    const dt = resolveDate(req);
    if (!dt.valid) {
      return res.status(400).json({ ok: false, error: dt.error });
    }
    try {
      const result = await extractStage(stageCode, dt.date);
      return res.json({ ok: true, data: result });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        stage_code: stageCode,
        error: err.message || 'ไม่สามารถดึงข้อมูลได้'
      });
    }
  };
}

// Explicit per-service extract routes
router.post('/scr', createStageExtractHandler('SCR'));
router.post('/pe', createStageExtractHandler('PE'));
router.post('/lab', createStageExtractHandler('LAB'));
router.post('/xray', createStageExtractHandler('XRAY'));
router.post('/drug', createStageExtractHandler('DRUG'));

// Run all stages sequentially
router.post('/all', async (req, res) => {
  const dt = resolveDate(req);
  if (!dt.valid) {
    return res.status(400).json({ ok: false, error: dt.error });
  }
  try {
    const result = await extractAll(dt.date);
    return res.json({ ok: result.failedCount === 0, data: result });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถดึงข้อมูลทั้งหมดได้'
    });
  }
});

// Safely clear a single stage for a specific date when toggling a switch OFF
router.delete('/:stage', async (req, res) => {
  const stageCode = normalizeStage(req.params.stage);
  if (!stageCode) {
    return res.status(400).json({ ok: false, error: 'stage_code ไม่ถูกต้อง (รองรับ SCR, PE, LAB, XRAY, DRUG)' });
  }
  const dt = resolveDate(req);
  if (!dt.valid) {
    return res.status(400).json({ ok: false, error: dt.error });
  }
  try {
    const result = await clearStage(stageCode, dt.date);
    return res.json({ ok: true, data: result });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      stage_code: stageCode,
      error: err.message || 'ไม่สามารถล้างข้อมูลจุดบริการได้'
    });
  }
});

module.exports = router;

const express = require('express');
const {
  runPreExtractTriageUpdate,
  extractStage,
  clearStage,
  extractAll,
  extractDateRange
} = require('../services/extractService');
const { isValidDate, getTodayBangkok, normalizeStage, expandDateRange } = require('../utils/validators');
const { loadExtractConfig, saveExtractConfig } = require('../config/store');
const { STAGE_ORDER } = require('../config/defaultQueries');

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
      const preExtract = await runPreExtractTriageUpdate(dt.date);
      const result = await extractStage(stageCode, dt.date);
      return res.json({ ok: true, data: { ...result, preExtract } });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        stage_code: stageCode,
        error: err.message || 'ไม่สามารถดึงข้อมูลได้'
      });
    }
  };
}

// Get/Update extract options (e.g. completeScrToDrugOnly switch)
router.get('/options', (_req, res) => {
  res.json({
    ok: true,
    data: loadExtractConfig()
  });
});

router.put('/options', (req, res) => {
  const { completeScrToDrugOnly } = req.body || {};
  const saved = saveExtractConfig({
    completeScrToDrugOnly: Boolean(completeScrToDrugOnly)
  });
  return res.json({
    ok: true,
    message: saved.completeScrToDrugOnly
      ? 'เปิดโหมดดึงและส่งเฉพาะ VN ที่ข้อมูลครบ SCR–DRUG แล้ว'
      : 'ปิดโหมดกรอง SCR–DRUG (ดึงข้อมูลทั้งหมดตามปกติ)',
    data: saved
  });
});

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
    const completeScrToDrugOnly =
      typeof req.body?.completeScrToDrugOnly === 'boolean'
        ? req.body.completeScrToDrugOnly
        : undefined;
    const result = await extractAll(dt.date, { completeScrToDrugOnly });
    return res.json({ ok: result.failedCount === 0, data: result });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถดึงข้อมูลทั้งหมดได้'
    });
  }
});

// Run extraction across a date range (YYYY-MM-DD .. YYYY-MM-DD)
router.post('/range', async (req, res) => {
  const { startDate, endDate, stages, completeScrToDrugOnly } = req.body || {};
  const check = expandDateRange(startDate, endDate);
  if (!check.valid) {
    return res.status(400).json({ ok: false, error: check.error });
  }

  let targetStages = STAGE_ORDER;
  if (Array.isArray(stages) && stages.length > 0) {
    const normalized = stages.map(normalizeStage);
    if (normalized.some((s) => !s)) {
      return res.status(400).json({ ok: false, error: 'พบ stage_code ไม่ถูกต้อง (รองรับ SCR, PE, LAB, XRAY, DRUG)' });
    }
    targetStages = [...new Set(normalized)];
  }

  try {
    const opts = typeof completeScrToDrugOnly === 'boolean' ? { completeScrToDrugOnly } : {};
    const result = await extractDateRange(startDate, endDate, targetStages, opts);
    return res.json({ ok: result.failedCount === 0, data: result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'ไม่สามารถดึงข้อมูลช่วงวันที่ได้'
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

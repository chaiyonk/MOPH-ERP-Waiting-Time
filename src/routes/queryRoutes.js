const express = require('express');
const { loadQueries, saveQuery, resetQuery } = require('../config/store');
const { QUERY_TAB_ORDER } = require('../config/defaultQueries');
const { previewStageQuery } = require('../services/extractService');
const {
  getTodayBangkok,
  normalizeQueryStage,
  validateStageQuerySql,
  expandDateRange
} = require('../utils/validators');

const router = express.Router();

router.get('/', (_req, res) => {
  const queries = loadQueries();
  res.json({
    ok: true,
    stageOrder: QUERY_TAB_ORDER,
    data: queries
  });
});

router.put('/:stage', (req, res) => {
  const stageCode = normalizeQueryStage(req.params.stage);
  if (!stageCode) {
    return res.status(400).json({ ok: false, error: 'stage_code ไม่ถูกต้อง (รองรับ SCR, PE, LAB, XRAY, DRUG, ER_TRIAGE)' });
  }

  const check = validateStageQuerySql(stageCode, req.body?.sql);
  if (!check.valid) {
    return res.status(400).json({ ok: false, error: check.error });
  }

  const updated = saveQuery(stageCode, check.cleanSql);
  return res.json({
    ok: true,
    message: `บันทึก SQL Query ของ ${stageCode} เรียบร้อยแล้ว`,
    data: updated
  });
});

router.post('/:stage/preview', async (req, res) => {
  const stageCode = normalizeQueryStage(req.params.stage);
  if (!stageCode) {
    return res.status(400).json({ ok: false, error: 'stage_code ไม่ถูกต้อง (รองรับ SCR, PE, LAB, XRAY, DRUG, ER_TRIAGE)' });
  }

  const startDate = req.body?.startDate || req.body?.date || req.query?.startDate || req.query?.date || getTodayBangkok();
  const endDate = req.body?.endDate || req.query?.endDate || startDate;
  const rangeCheck = expandDateRange(startDate, endDate);
  if (!rangeCheck.valid) {
    return res.status(400).json({ ok: false, error: rangeCheck.error });
  }

  const sqlOverride = typeof req.body?.sql === 'string' ? req.body.sql : null;
  if (sqlOverride !== null) {
    const check = validateStageQuerySql(stageCode, sqlOverride);
    if (!check.valid) {
      return res.status(400).json({ ok: false, error: check.error });
    }
  }

  try {
    const preview = await previewStageQuery(stageCode, startDate, endDate, sqlOverride);
    return res.json({ ok: true, data: preview });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถทดสอบรัน SQL Query ได้'
    });
  }
});

router.post('/:stage/reset', (req, res) => {
  const stageCode = normalizeQueryStage(req.params.stage);
  if (!stageCode) {
    return res.status(400).json({ ok: false, error: 'stage_code ไม่ถูกต้อง (รองรับ SCR, PE, LAB, XRAY, DRUG, ER_TRIAGE)' });
  }

  const restored = resetQuery(stageCode);
  return res.json({
    ok: true,
    message: `กู้คืน SQL Query เริ่มต้นของ ${stageCode} เรียบร้อยแล้ว`,
    data: restored
  });
});

module.exports = router;

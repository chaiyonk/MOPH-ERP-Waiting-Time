const express = require('express');
const { loadQueries, saveQuery, resetQuery } = require('../config/store');
const { QUERY_TAB_ORDER } = require('../config/defaultQueries');
const { previewStageQuery } = require('../services/extractService');
const { isValidDate, getTodayBangkok, normalizeQueryStage, validateStageQuerySql } = require('../utils/validators');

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

  const dateStr = req.body?.date || req.query?.date || getTodayBangkok();
  if (!isValidDate(dateStr)) {
    return res.status(400).json({ ok: false, error: 'รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD' });
  }

  const sqlOverride = typeof req.body?.sql === 'string' ? req.body.sql : null;
  if (sqlOverride !== null) {
    const check = validateStageQuerySql(stageCode, sqlOverride);
    if (!check.valid) {
      return res.status(400).json({ ok: false, error: check.error });
    }
  }

  try {
    const preview = await previewStageQuery(stageCode, dateStr, sqlOverride);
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

const express = require('express');
const { getDashboardSummary, getRawRecords, deleteAnomalyRecordsByIds } = require('../services/dashboardService');
const { isValidDate, getTodayBangkok, normalizeStage } = require('../utils/validators');
const { loadExtractConfig } = require('../config/store');

const router = express.Router();

router.get('/summary', async (req, res) => {
  const dateStr = req.query.date || getTodayBangkok();
  if (!isValidDate(dateStr)) {
    return res.status(400).json({ ok: false, error: 'รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD' });
  }

  try {
    const extractCfg = loadExtractConfig();
    const scrClinics = Array.isArray(extractCfg.clinicsByStage?.SCR) ? extractCfg.clinicsByStage.SCR : [];
    const data = await getDashboardSummary(dateStr, dateStr, { heatmapClinicFilter: scrClinics });
    return res.json({ ok: true, data });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถโหลดข้อมูลสรุปจาก visit_timestamp ได้',
      code: err.code || null
    });
  }
});

router.get('/raw', async (req, res) => {
  const dateStr = req.query.date || getTodayBangkok();
  if (!isValidDate(dateStr)) {
    return res.status(400).json({ ok: false, error: 'รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD' });
  }

  const stageParam = req.query.stage ? normalizeStage(req.query.stage) : null;
  if (req.query.stage && !stageParam) {
    return res.status(400).json({ ok: false, error: 'stage_code ไม่ถูกต้อง' });
  }

  try {
    const data = await getRawRecords({
      dateStr,
      stage: stageParam,
      clinic: req.query.clinic ? String(req.query.clinic).trim() : null,
      anomalyOnly: req.query.anomalyOnly === 'true' || req.query.anomalyOnly === '1',
      search: req.query.search ? String(req.query.search).trim() : null,
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 50)
    });
    return res.json({ ok: true, data });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถโหลดข้อมูลดิบได้',
      code: err.code || null
    });
  }
});

router.post('/raw/delete-anomalies', async (req, res) => {
  try {
    const result = await deleteAnomalyRecordsByIds(req.body?.ids);
    return res.json({
      ok: true,
      message: `ลบรายการเวลาผิดปกติแล้ว ${result.deletedRows} รายการ`,
      data: result
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'ไม่สามารถลบรายการเวลาผิดปกติได้'
    });
  }
});

module.exports = router;

const express = require('express');
const {
  runPreExtractTriageUpdate,
  extractStage,
  clearStage,
  extractAll,
  extractDateRange
} = require('../services/extractService');
const {
  isValidDate,
  getTodayBangkok,
  normalizeStage,
  normalizeQueryStage,
  expandDateRange
} = require('../utils/validators');
const { loadExtractConfig, saveExtractConfig } = require('../config/store');
const { STAGE_ORDER, QUERY_TAB_ORDER } = require('../config/defaultQueries');
const { getPool } = require('../db/poolManager');
const logger = require('../utils/logger');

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

// Get clinic list from HIS (SELECT cln, namecln FROM cln) + currently selected clinics
router.get('/clinics', async (_req, res) => {
  try {
    const pool = getPool();
    const [rows] = await pool.query('SELECT cln, namecln FROM cln ORDER BY cln');
    const clinics = (rows || []).map((r) => ({
      cln: String(r.cln ?? '').trim(),
      namecln: String(r.namecln ?? '').trim()
    })).filter((r) => r.cln !== '');

    const cfg = loadExtractConfig();
    return res.json({
      ok: true,
      data: {
        clinics,
        clinicsByStage: cfg.clinicsByStage || {},
        stageOrder: QUERY_TAB_ORDER,
        updatedAt: cfg.updatedAt
      }
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: `ไม่สามารถดึงรายชื่อคลินิกจากตาราง cln ได้: ${err.message}`
    });
  }
});

// Get/Update extract options (completeScrToDrugOnly switch + per-stage clinicsByStage filter)
router.get('/options', (_req, res) => {
  res.json({
    ok: true,
    data: loadExtractConfig()
  });
});

router.put('/options', (req, res) => {
  const { completeScrToDrugOnly, stage, selectedClinics, clinicsByStage } = req.body || {};
  const payload = {};
  let normalizedStage = null;

  if (typeof completeScrToDrugOnly === 'boolean') {
    payload.completeScrToDrugOnly = completeScrToDrugOnly;
  }

  if (clinicsByStage !== undefined) {
    if (!clinicsByStage || typeof clinicsByStage !== 'object' || Array.isArray(clinicsByStage)) {
      return res.status(400).json({ ok: false, error: 'clinicsByStage ต้องเป็น Object แยกตามจุดบริการ' });
    }
    const cleanMap = {};
    for (const [key, val] of Object.entries(clinicsByStage)) {
      const st = normalizeQueryStage(key);
      if (!st) {
        return res.status(400).json({ ok: false, error: `stage_code ไม่ถูกต้อง: ${key}` });
      }
      if (!Array.isArray(val)) {
        return res.status(400).json({ ok: false, error: `รายการคลินิกของ ${st} ต้องเป็น Array` });
      }
      if (val.length > 500) {
        return res.status(400).json({ ok: false, error: `เลือกคลินิกของ ${st} ได้สูงสุด 500 รายการ` });
      }
      cleanMap[st] = val.map((c) => String(c ?? '').trim()).filter(Boolean);
    }
    payload.clinicsByStage = cleanMap;
  } else if (selectedClinics !== undefined) {
    if (!Array.isArray(selectedClinics)) {
      return res.status(400).json({ ok: false, error: 'selectedClinics ต้องเป็นรายการ Array' });
    }
    if (selectedClinics.length > 500) {
      return res.status(400).json({ ok: false, error: 'เลือกคลินิกได้สูงสุด 500 รายการ' });
    }
    if (stage !== undefined) {
      normalizedStage = normalizeQueryStage(stage);
      if (!normalizedStage) {
        return res.status(400).json({ ok: false, error: 'stage_code ไม่ถูกต้อง (รองรับ SCR, PE, LAB, XRAY, DRUG, ER_TRIAGE)' });
      }
      payload.stage = normalizedStage;
    }
    payload.selectedClinics = selectedClinics.map((c) => String(c ?? '').trim()).filter(Boolean);
  }

  const saved = saveExtractConfig(payload);

  logger.info('EXTRACT-CONFIG', 'UPDATED', {
    completeScrToDrugOnly: saved.completeScrToDrugOnly,
    stage: normalizedStage || (payload.clinicsByStage ? 'MULTI' : 'ALL'),
    clinicsSummary: QUERY_TAB_ORDER.map((st) => `${st}:${(saved.clinicsByStage[st] || []).length}`).join(',')
  });

  let message = 'บันทึกการตั้งค่าการดึงข้อมูลเรียบร้อยแล้ว';
  if (normalizedStage && selectedClinics !== undefined) {
    const cnt = (saved.clinicsByStage[normalizedStage] || []).length;
    message = cnt > 0
      ? `บันทึกคลินิกของ ${normalizedStage} เรียบร้อยแล้ว (${cnt} คลินิก)`
      : `ล้างการกรองคลินิกของ ${normalizedStage} เรียบร้อยแล้ว (ดึงทุกคลินิก)`;
  } else if (payload.clinicsByStage) {
    message = 'บันทึกการเลือกคลินิกแยกตามจุดบริการเรียบร้อยแล้ว';
  } else if (selectedClinics !== undefined && completeScrToDrugOnly === undefined) {
    const cnt = (saved.clinicsByStage.SCR || []).length;
    message = cnt > 0
      ? `บันทึกการเลือกคลินิกเรียบร้อยแล้ว (${cnt} คลินิก)`
      : 'ล้างการกรองคลินิกเรียบร้อยแล้ว (ดึงทุกคลินิก)';
  } else if (typeof completeScrToDrugOnly === 'boolean' && selectedClinics === undefined) {
    message = saved.completeScrToDrugOnly
      ? 'เปิดโหมดดึงและส่งเฉพาะ VN ที่ข้อมูลครบ SCR–DRUG แล้ว'
      : 'ปิดโหมดกรอง SCR–DRUG (ดึงข้อมูลทั้งหมดตามปกติ)';
  }

  return res.json({
    ok: true,
    message,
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

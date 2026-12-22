const { getPool } = require('../db/poolManager');
const { STAGE_ORDER, DEFAULT_QUERIES } = require('../config/defaultQueries');
const logger = require('../utils/logger');

const DATE_FILTER = 'DATE(COALESCE(d_update, time_start)) = ?';
const ANOMALY_EXPR =
  '(time_start IS NULL OR time_end IS NULL OR TIMESTAMPDIFF(SECOND, time_start, time_end) < 0)';
const VALID_WAIT_MIN_EXPR =
  'CASE WHEN time_start IS NOT NULL AND time_end IS NOT NULL AND TIMESTAMPDIFF(SECOND, time_start, time_end) >= 0 THEN TIMESTAMPDIFF(SECOND, time_start, time_end) / 60.0 ELSE NULL END';
const OVER_30_EXPR =
  '(time_start IS NOT NULL AND time_end IS NOT NULL AND TIMESTAMPDIFF(SECOND, time_start, time_end) > 1800)';
const OVER_60_EXPR =
  '(time_start IS NOT NULL AND time_end IS NOT NULL AND TIMESTAMPDIFF(SECOND, time_start, time_end) > 3600)';

function roundOrNull(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return null;
  return Math.round(Number(val) * 100) / 100;
}

async function getDashboardSummary(startDate, endDate = startDate, options = {}) {
  const pool = getPool();
  const isRange = Boolean(endDate && endDate !== startDate);
  const dateWhere = isRange
    ? 'DATE(COALESCE(d_update, time_start)) BETWEEN ? AND ?'
    : DATE_FILTER;
  const dateParams = isRange ? [startDate, endDate] : [startDate];

  const clinicFilter = Array.isArray(options.clinicFilter)
    ? [...new Set(options.clinicFilter.map((c) => String(c ?? '').trim()).filter(Boolean))]
    : [];
  const heatmapClinicFilter = Array.isArray(options.heatmapClinicFilter)
    ? [...new Set(options.heatmapClinicFilter.map((c) => String(c ?? '').trim()).filter(Boolean))]
    : clinicFilter;

  const baseWhere = clinicFilter.length > 0
    ? `${dateWhere} AND TRIM(clinic_code) IN (${clinicFilter.map(() => '?').join(', ')})`
    : dateWhere;
  const baseParams = clinicFilter.length > 0 ? [...dateParams, ...clinicFilter] : dateParams;

  const heatmapWhere = heatmapClinicFilter.length > 0
    ? `${dateWhere} AND TRIM(clinic_code) IN (${heatmapClinicFilter.map(() => '?').join(', ')})`
    : dateWhere;
  const heatmapParams = heatmapClinicFilter.length > 0 ? [...dateParams, ...heatmapClinicFilter] : dateParams;

  const [overallRows] = await pool.query(
    `SELECT
       COUNT(*) AS total_rows,
       COUNT(DISTINCT vn) AS distinct_vn,
       AVG(${VALID_WAIT_MIN_EXPR}) AS avg_wait_min,
       MIN(${VALID_WAIT_MIN_EXPR}) AS min_wait_min,
       MAX(${VALID_WAIT_MIN_EXPR}) AS max_wait_min,
       SUM(CASE WHEN ${ANOMALY_EXPR} THEN 1 ELSE 0 END) AS anomaly_count,
       SUM(CASE WHEN time_start IS NULL OR time_end IS NULL THEN 1 ELSE 0 END) AS null_time_count,
       SUM(CASE WHEN time_start IS NOT NULL AND time_end IS NOT NULL AND TIMESTAMPDIFF(SECOND, time_start, time_end) < 0 THEN 1 ELSE 0 END) AS negative_time_count
     FROM visit_timestamp
     WHERE ${baseWhere}`,
    baseParams
  );

  const [stageRows] = await pool.query(
    `SELECT
       stage_code,
       COUNT(*) AS total_rows,
       COUNT(DISTINCT vn) AS distinct_vn,
       AVG(${VALID_WAIT_MIN_EXPR}) AS avg_wait_min,
       MIN(${VALID_WAIT_MIN_EXPR}) AS min_wait_min,
       MAX(${VALID_WAIT_MIN_EXPR}) AS max_wait_min,
       SUM(CASE WHEN ${ANOMALY_EXPR} THEN 1 ELSE 0 END) AS anomaly_count,
       MAX(d_update) AS last_update
     FROM visit_timestamp
     WHERE ${baseWhere}
     GROUP BY stage_code`,
    baseParams
  );

  const [clinicRows] = await pool.query(
    `SELECT
       COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ') AS clinic_code,
       COUNT(*) AS total_rows,
       COUNT(DISTINCT vn) AS distinct_vn,
       AVG(${VALID_WAIT_MIN_EXPR}) AS avg_wait_min,
       MIN(${VALID_WAIT_MIN_EXPR}) AS min_wait_min,
       MAX(${VALID_WAIT_MIN_EXPR}) AS max_wait_min,
       SUM(CASE WHEN ${ANOMALY_EXPR} THEN 1 ELSE 0 END) AS anomaly_count
     FROM visit_timestamp
     WHERE ${baseWhere}
     GROUP BY COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ')
     ORDER BY distinct_vn DESC, clinic_code ASC`,
    baseParams
  );

  const [clinicStageRows] = await pool.query(
    `SELECT
       COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ') AS clinic_code,
       stage_code,
       COUNT(*) AS total_rows,
       COUNT(DISTINCT vn) AS distinct_vn,
       AVG(${VALID_WAIT_MIN_EXPR}) AS avg_wait_min,
       MIN(${VALID_WAIT_MIN_EXPR}) AS min_wait_min,
       MAX(${VALID_WAIT_MIN_EXPR}) AS max_wait_min,
       SUM(CASE WHEN ${ANOMALY_EXPR} THEN 1 ELSE 0 END) AS anomaly_count
     FROM visit_timestamp
     WHERE ${baseWhere}
     GROUP BY COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ'), stage_code
     ORDER BY clinic_code ASC, stage_code ASC`,
    baseParams
  );

  const [hourlyRows] = await pool.query(
    `SELECT
       COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ') AS clinic_code,
       stage_code,
       HOUR(COALESCE(time_start, d_update)) AS hour_slot,
       COUNT(DISTINCT vn) AS distinct_vn,
       COUNT(DISTINCT CASE WHEN ${OVER_30_EXPR} THEN vn ELSE NULL END) AS over_30_vn,
       COUNT(DISTINCT CASE WHEN ${OVER_60_EXPR} THEN vn ELSE NULL END) AS over_60_vn,
       AVG(${VALID_WAIT_MIN_EXPR}) AS avg_wait_min,
       AVG(CASE WHEN ${OVER_30_EXPR} THEN TIMESTAMPDIFF(SECOND, time_start, time_end) / 60.0 ELSE NULL END) AS over_30_avg_wait,
       AVG(CASE WHEN ${OVER_60_EXPR} THEN TIMESTAMPDIFF(SECOND, time_start, time_end) / 60.0 ELSE NULL END) AS over_60_avg_wait
     FROM visit_timestamp
     WHERE ${heatmapWhere}
       AND HOUR(COALESCE(time_start, d_update)) BETWEEN 8 AND 16
     GROUP BY
       COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ'),
       stage_code,
       HOUR(COALESCE(time_start, d_update))
     ORDER BY clinic_code ASC, hour_slot ASC`,
    heatmapParams
  );

  const [hourlyAllStagesRows] = await pool.query(
    `SELECT
       COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ') AS clinic_code,
       HOUR(COALESCE(time_start, d_update)) AS hour_slot,
       COUNT(DISTINCT vn) AS distinct_vn,
       COUNT(DISTINCT CASE WHEN ${OVER_30_EXPR} THEN vn ELSE NULL END) AS over_30_vn,
       COUNT(DISTINCT CASE WHEN ${OVER_60_EXPR} THEN vn ELSE NULL END) AS over_60_vn,
       AVG(${VALID_WAIT_MIN_EXPR}) AS avg_wait_min,
       AVG(CASE WHEN ${OVER_30_EXPR} THEN TIMESTAMPDIFF(SECOND, time_start, time_end) / 60.0 ELSE NULL END) AS over_30_avg_wait,
       AVG(CASE WHEN ${OVER_60_EXPR} THEN TIMESTAMPDIFF(SECOND, time_start, time_end) / 60.0 ELSE NULL END) AS over_60_avg_wait
     FROM visit_timestamp
     WHERE ${heatmapWhere}
       AND HOUR(COALESCE(time_start, d_update)) BETWEEN 8 AND 16
     GROUP BY
       COALESCE(NULLIF(TRIM(clinic_code), ''), 'ไม่ระบุ'),
       HOUR(COALESCE(time_start, d_update))
     ORDER BY clinic_code ASC, hour_slot ASC`,
    heatmapParams
  );

  const clinicNameMap = new Map();
  try {
    const [clnRows] = await pool.query('SELECT cln, namecln FROM cln');
    for (const row of clnRows) {
      const code = String(row.cln ?? '').trim();
      const name = String(row.namecln ?? '').trim();
      if (code && name) {
        clinicNameMap.set(code, name);
      }
    }
  } catch {
    // Gracefully fall back to clinic_code if `cln` table is unavailable
  }

  const getClinicName = (code) => clinicNameMap.get(String(code ?? '').trim()) || null;
  const formatClinicLabel = (code) => {
    const cleanCode = String(code ?? '').trim();
    const name = getClinicName(cleanCode);
    return name ? `${cleanCode}:${name}` : cleanCode;
  };

  const stageMap = new Map(stageRows.map((r) => [String(r.stage_code || '').toUpperCase(), r]));
  const stages = STAGE_ORDER.map((code) => {
    const row = stageMap.get(code);
    const totalRows = Number(row?.total_rows || 0);
    return {
      stage_code: code,
      label: DEFAULT_QUERIES[code].label,
      detail: DEFAULT_QUERIES[code].detail,
      active: totalRows > 0,
      total_rows: totalRows,
      distinct_vn: Number(row?.distinct_vn || 0),
      avg_wait_min: roundOrNull(row?.avg_wait_min),
      min_wait_min: roundOrNull(row?.min_wait_min),
      max_wait_min: roundOrNull(row?.max_wait_min),
      anomaly_count: Number(row?.anomaly_count || 0),
      last_update: row?.last_update || null
    };
  });

  const ov = overallRows[0] || {};
  return {
    date: endDate || startDate,
    startDate,
    endDate: endDate || startDate,
    appliedClinicFilter: clinicFilter,
    appliedHeatmapClinicFilter: heatmapClinicFilter,
    overall: {
      total_rows: Number(ov.total_rows || 0),
      distinct_vn: Number(ov.distinct_vn || 0),
      avg_wait_min: roundOrNull(ov.avg_wait_min),
      min_wait_min: roundOrNull(ov.min_wait_min),
      max_wait_min: roundOrNull(ov.max_wait_min),
      anomaly_count: Number(ov.anomaly_count || 0),
      null_time_count: Number(ov.null_time_count || 0),
      negative_time_count: Number(ov.negative_time_count || 0)
    },
    stages,
    clinics: clinicRows.map((c) => ({
      clinic_code: c.clinic_code,
      clinic_name: getClinicName(c.clinic_code),
      clinic_label: formatClinicLabel(c.clinic_code),
      total_rows: Number(c.total_rows || 0),
      distinct_vn: Number(c.distinct_vn || 0),
      avg_wait_min: roundOrNull(c.avg_wait_min),
      min_wait_min: roundOrNull(c.min_wait_min),
      max_wait_min: roundOrNull(c.max_wait_min),
      anomaly_count: Number(c.anomaly_count || 0)
    })),
    clinicStages: clinicStageRows.map((cs) => ({
      clinic_code: cs.clinic_code,
      clinic_name: getClinicName(cs.clinic_code),
      clinic_label: formatClinicLabel(cs.clinic_code),
      stage_code: cs.stage_code,
      total_rows: Number(cs.total_rows || 0),
      distinct_vn: Number(cs.distinct_vn || 0),
      avg_wait_min: roundOrNull(cs.avg_wait_min),
      min_wait_min: roundOrNull(cs.min_wait_min),
      max_wait_min: roundOrNull(cs.max_wait_min),
      anomaly_count: Number(cs.anomaly_count || 0)
    })),
    hourlyHeatmap: {
      all: hourlyAllStagesRows.map((h) => ({
        clinic_code: h.clinic_code,
        clinic_name: getClinicName(h.clinic_code),
        clinic_label: formatClinicLabel(h.clinic_code),
        hour_slot: Number(h.hour_slot),
        distinct_vn: Number(h.distinct_vn || 0),
        over_30_vn: Number(h.over_30_vn || 0),
        over_60_vn: Number(h.over_60_vn || 0),
        avg_wait_min: roundOrNull(h.avg_wait_min),
        over_30_avg_wait: roundOrNull(h.over_30_avg_wait),
        over_60_avg_wait: roundOrNull(h.over_60_avg_wait)
      })),
      byStage: hourlyRows.map((h) => ({
        clinic_code: h.clinic_code,
        clinic_name: getClinicName(h.clinic_code),
        clinic_label: formatClinicLabel(h.clinic_code),
        stage_code: h.stage_code,
        hour_slot: Number(h.hour_slot),
        distinct_vn: Number(h.distinct_vn || 0),
        over_30_vn: Number(h.over_30_vn || 0),
        over_60_vn: Number(h.over_60_vn || 0),
        avg_wait_min: roundOrNull(h.avg_wait_min),
        over_30_avg_wait: roundOrNull(h.over_30_avg_wait),
        over_60_avg_wait: roundOrNull(h.over_60_avg_wait)
      }))
    }
  };
}

async function getRawRecords({ dateStr, stage, clinic, anomalyOnly, search, page = 1, limit = 50 }) {
  const pool = getPool();
  const where = [DATE_FILTER];
  const params = [dateStr];

  if (stage) {
    where.push('stage_code = ?');
    params.push(stage);
  }
  if (clinic) {
    if (clinic === 'ไม่ระบุ') {
      where.push('(clinic_code IS NULL OR TRIM(clinic_code) = "")');
    } else {
      where.push('clinic_code = ?');
      params.push(clinic);
    }
  }
  if (anomalyOnly) {
    where.push(ANOMALY_EXPR);
  }
  if (search) {
    where.push('(CAST(vn AS CHAR) LIKE ? OR clinic_code LIKE ? OR detail LIKE ?)');
    const kw = `%${search}%`;
    params.push(kw, kw, kw);
  }

  const safeLimit = Math.max(10, Math.min(200, Number(limit) || 50));
  const safePage = Math.max(1, Number(page) || 1);
  const offset = (safePage - 1) * safeLimit;

  const whereClause = where.join(' AND ');

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM visit_timestamp WHERE ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await pool.query(
    `SELECT
       id,
       vn,
       clinic_code,
       stage_code,
       detail,
       time_start,
       time_end,
       d_update,
       CASE
         WHEN time_start IS NULL OR time_end IS NULL THEN NULL
         ELSE ROUND(TIMESTAMPDIFF(SECOND, time_start, time_end) / 60.0, 2)
       END AS wait_min,
       CASE WHEN ${ANOMALY_EXPR} THEN 1 ELSE 0 END AS is_anomaly,
       CASE
         WHEN time_start IS NULL OR time_end IS NULL THEN 'NULL_TIME'
         WHEN TIMESTAMPDIFF(SECOND, time_start, time_end) < 0 THEN 'NEGATIVE_TIME'
         ELSE 'OK'
       END AS status_flag
     FROM visit_timestamp
     WHERE ${whereClause}
     ORDER BY d_update DESC, vn DESC
     LIMIT ? OFFSET ?`,
    [...params, safeLimit, offset]
  );

  return {
    date: dateStr,
    page: safePage,
    limit: safeLimit,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    rows
  };
}

async function deleteAnomalyRecordsByIds(ids) {
  const cleanIds = [...new Set(
    (Array.isArray(ids) ? ids : [])
      .map((v) => Number(v))
      .filter((n) => Number.isInteger(n) && n > 0)
  )];

  if (cleanIds.length === 0) {
    const err = new Error('กรุณาเลือกรายการเวลาผิดปกติอย่างน้อย 1 รายการ');
    err.statusCode = 400;
    throw err;
  }
  if (cleanIds.length > 500) {
    const err = new Error('สามารถลบได้สูงสุดครั้งละ 500 รายการ');
    err.statusCode = 400;
    throw err;
  }

  const pool = getPool();
  const conn = await pool.getConnection();
  const started = Date.now();

  try {
    await conn.beginTransaction();

    const placeholders = cleanIds.map(() => '?').join(', ');
    // Double safety: only delete rows that genuinely satisfy ANOMALY_EXPR (NULL or negative time)
    const [res] = await conn.query(
      `DELETE FROM visit_timestamp
       WHERE id IN (${placeholders})
         AND ${ANOMALY_EXPR}`,
      cleanIds
    );

    await conn.commit();

    const deletedRows = res.affectedRows || 0;
    const durationMs = Date.now() - started;
    logger.warn('RAW-CLEANUP', 'DELETE_ANOMALIES', {
      requested: cleanIds.length,
      deleted: deletedRows,
      durationMs
    });

    return {
      requestedCount: cleanIds.length,
      deletedRows,
      durationMs
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    logger.error('RAW-CLEANUP', 'DELETE_ANOMALIES_FAILED', { error: err.message });
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  getDashboardSummary,
  getRawRecords,
  deleteAnomalyRecordsByIds
};

const { getPool } = require('../db/poolManager');
const { loadQueries, loadExtractConfig } = require('../config/store');
const { STAGE_ORDER } = require('../config/defaultQueries');
const {
  validateSafeSelectSql,
  validateSafeUpdateSql,
  countPlaceholders,
  expandDateRange
} = require('../utils/validators');
const logger = require('../utils/logger');

const CHUNK_SIZE = 300;
const KEY_COLUMNS = ['vn', 'stage_code', 'd_update'];
const ANOMALY_EXPR =
  '(time_start IS NULL OR time_end IS NULL OR TIMESTAMPDIFF(SECOND, time_start, time_end) < 0)';

function buildCompositeKey(vn, stageCode, dUpdate) {
  const vnPart = vn === null || vn === undefined ? '__NULL__' : String(vn).trim();
  const stagePart = stageCode === null || stageCode === undefined ? '__NULL__' : String(stageCode).trim().toUpperCase();
  const dUpdatePart = dUpdate === null || dUpdate === undefined ? '__NULL__' : String(dUpdate).trim();
  return `${vnPart}|${stagePart}|${dUpdatePart}`;
}

async function resolveTargetColumns(conn, cleanSql, selectParams) {
  const [tableCols] = await conn.query('SHOW COLUMNS FROM visit_timestamp');
  const nonAutoCols = tableCols
    .filter((c) => !String(c.Extra || '').toLowerCase().includes('auto_increment'))
    .map((c) => c.Field);

  const canonicalByLower = new Map(nonAutoCols.map((col) => [col.toLowerCase(), col]));

  const [rows, selectFields] = await conn.query(
    { sql: cleanSql, rowsAsArray: true },
    selectParams
  );
  const selectNames = (selectFields || []).map((f) => String(f.name || '').trim());

  // 1. Exact alias match against non-auto-increment columns (never insert into AUTO_INCREMENT id)
  const lowerNames = selectNames.map((n) => n.toLowerCase());
  const allExist = selectNames.length > 0 && lowerNames.every((n) => canonicalByLower.has(n));
  const allUnique = new Set(lowerNames).size === lowerNames.length;

  let columns = null;
  let mode = '';

  if (allExist && allUnique) {
    columns = lowerNames.map((n) => canonicalByLower.get(n));
    mode = 'alias';
  } else if (selectNames.length === nonAutoCols.length) {
    // 2. Positional match against non-auto-increment columns ONLY (never touch AUTO_INCREMENT id)
    columns = nonAutoCols;
    mode = 'positional-non-auto';
  } else {
    throw new Error(
      `จำนวนคอลัมน์ไม่ตรงกัน (ไม่รวม id auto_increment): SQL ส่งคืน ${selectNames.length} คอลัมน์ (${selectNames.join(', ')}) ` +
      `แต่ตาราง visit_timestamp ต้องการ ${nonAutoCols.length} คอลัมน์ (${nonAutoCols.join(', ')})`
    );
  }

  // Convert array rows to normalized objects keyed by exact visit_timestamp column names
  const normalizedRows = rows.map((arr) => {
    const obj = {};
    for (let i = 0; i < columns.length; i++) {
      obj[columns[i]] = arr[i];
    }
    return obj;
  });

  return { columns, mode, rows: normalizedRows };
}

async function fetchExistingKeys(conn, stageCode, vnList) {
  const existingKeys = new Set();
  const uniqueVns = [...new Set(vnList.filter((v) => v !== null && v !== undefined))];
  if (uniqueVns.length === 0) return existingKeys;

  for (let i = 0; i < uniqueVns.length; i += CHUNK_SIZE) {
    const chunk = uniqueVns.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const [existingRows] = await conn.query(
      `SELECT vn, stage_code, d_update
       FROM visit_timestamp
       WHERE stage_code = ?
         AND vn IN (${placeholders})`,
      [stageCode, ...chunk]
    );
    for (const r of existingRows) {
      existingKeys.add(buildCompositeKey(r.vn, r.stage_code, r.d_update));
    }
  }

  return existingKeys;
}

async function extractStage(stageCode, dateStr) {
  const queries = loadQueries();
  const stageConfig = queries[stageCode];
  if (!stageConfig) {
    throw new Error(`ไม่พบบริการ stage_code: ${stageCode}`);
  }

  const check = validateSafeSelectSql(stageConfig.sql);
  if (!check.valid) {
    throw new Error(`SQL ของ ${stageCode} ไม่ผ่านการตรวจสอบความปลอดภัย: ${check.error}`);
  }

  const extractCfg = loadExtractConfig();
  const stageClinics = extractCfg.clinicsByStage?.[stageCode];
  const selectedClinics = Array.isArray(stageClinics) ? stageClinics : [];
  const selectedClinicSet = selectedClinics.length > 0 ? new Set(selectedClinics) : null;

  const placeholderCount = countPlaceholders(check.cleanSql);
  const selectParams = Array(placeholderCount).fill(dateStr);
  const pool = getPool();
  const conn = await pool.getConnection();
  const started = Date.now();
  logger.info('EXTRACT', 'START', {
    stage: stageCode,
    date: dateStr,
    clinics: selectedClinicSet ? selectedClinicSet.size : 'ALL'
  });

  try {
    const { columns, mode, rows: rawRowsAll } = await resolveTargetColumns(conn, check.cleanSql, selectParams);

    const colLowerSet = new Set(columns.map((c) => c.toLowerCase()));
    const hasUpsertKeys = KEY_COLUMNS.every((k) => colLowerSet.has(k));
    if (!hasUpsertKeys) {
      throw new Error(
        `SQL ของ ${stageCode} ต้องมีคอลัมน์ครบทั้ง vn, stage_code และ d_update สำหรับการเพิ่ม/อัปเดตข้อมูล`
      );
    }

    // Resolve exact column name casing for key columns & clinic_code
    const colByLower = new Map(columns.map((c) => [c.toLowerCase(), c]));
    const vnCol = colByLower.get('vn');
    const stageCol = colByLower.get('stage_code');
    const dUpdateCol = colByLower.get('d_update');
    const clinicCol = colByLower.get('clinic_code');
    const updateCols = columns.filter((c) => !KEY_COLUMNS.includes(c.toLowerCase()));

    // Filter by selected clinics if configured
    const rawRows = selectedClinicSet && clinicCol
      ? rawRowsAll.filter((row) => selectedClinicSet.has(String(row[clinicCol] ?? '').trim()))
      : rawRowsAll;

    // Deduplicate source rows by (vn, stage_code, d_update), keeping the latest row
    const dedupMap = new Map();
    for (const row of rawRows) {
      const key = buildCompositeKey(row[vnCol], row[stageCol], row[dUpdateCol]);
      dedupMap.set(key, row);
    }
    const sourceRows = Array.from(dedupMap.values());

    await conn.beginTransaction();

    const existingKeys = await fetchExistingKeys(
      conn,
      stageCode,
      sourceRows.map((r) => r[vnCol])
    );

    const toInsert = [];
    const toUpdate = [];

    for (const row of sourceRows) {
      const key = buildCompositeKey(row[vnCol], row[stageCol], row[dUpdateCol]);
      if (existingKeys.has(key)) {
        toUpdate.push(row);
      } else {
        toInsert.push(row);
      }
    }

    let insertedRows = 0;
    let updatedRows = 0;

    // 1. Bulk INSERT new records (auto_increment id is generated automatically)
    if (toInsert.length > 0) {
      const escapedCols = columns.map((c) => `\`${c.replace(/`/g, '')}\``).join(', ');
      const rowPlaceholder = `(${columns.map(() => '?').join(', ')})`;

      for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
        const chunk = toInsert.slice(i, i + CHUNK_SIZE);
        const valuesPlaceholders = chunk.map(() => rowPlaceholder).join(', ');
        const flatValues = [];
        for (const row of chunk) {
          for (const col of columns) {
            flatValues.push(row[col]);
          }
        }
        const [insRes] = await conn.query(
          `INSERT INTO visit_timestamp (${escapedCols}) VALUES ${valuesPlaceholders}`,
          flatValues
        );
        insertedRows += insRes.affectedRows || 0;
      }
    }

    // 2. UPDATE existing records matched by (vn, stage_code, d_update)
    if (toUpdate.length > 0 && updateCols.length > 0) {
      const setClause = updateCols
        .map((c) => `\`${c.replace(/`/g, '')}\` = ?`)
        .join(', ');
      const updateSql = `UPDATE visit_timestamp
        SET ${setClause}
        WHERE \`${vnCol}\` <=> ?
          AND \`${stageCol}\` <=> ?
          AND \`${dUpdateCol}\` <=> ?`;

      for (const row of toUpdate) {
        const params = [
          ...updateCols.map((c) => row[c]),
          row[vnCol],
          row[stageCol],
          row[dUpdateCol]
        ];
        await conn.query(updateSql, params);
        updatedRows += 1;
      }
    }

    await conn.commit();

    const durationMs = Date.now() - started;

    logger.info('EXTRACT', 'OK', {
      stage: stageCode,
      date: dateStr,
      colMode: mode,
      cols: columns.length,
      source: sourceRows.length,
      inserted: insertedRows,
      updated: updatedRows,
      durationMs
    });

    return {
      stage_code: stageCode,
      label: stageConfig.label,
      date: dateStr,
      sourceRows: sourceRows.length,
      insertedRows,
      updatedRows,
      deletedRows: 0,
      durationMs
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    logger.error('EXTRACT', 'FAILED', {
      stage: stageCode,
      date: dateStr,
      durationMs: Date.now() - started,
      error: err.message
    });
    throw err;
  } finally {
    conn.release();
  }
}

async function clearStage(stageCode, dateStr) {
  const pool = getPool();
  const conn = await pool.getConnection();
  const started = Date.now();

  try {
    await conn.beginTransaction();

    const [deleteResult] = await conn.query(
      `DELETE FROM visit_timestamp
       WHERE stage_code = ?
         AND DATE(COALESCE(d_update, time_start)) = ?`,
      [stageCode, dateStr]
    );

    await conn.commit();

    const durationMs = Date.now() - started;
    const deletedRows = deleteResult.affectedRows || 0;
    logger.warn('EXTRACT', 'CLEAR', {
      stage: stageCode,
      date: dateStr,
      deleted: deletedRows,
      durationMs
    });

    return {
      stage_code: stageCode,
      date: dateStr,
      deletedRows,
      durationMs
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    logger.error('EXTRACT', 'CLEAR_FAILED', {
      stage: stageCode,
      date: dateStr,
      durationMs: Date.now() - started,
      error: err.message
    });
    throw err;
  } finally {
    conn.release();
  }
}

async function pruneIncompleteScrDrug(dateStr) {
  const pool = getPool();
  const conn = await pool.getConnection();
  const started = Date.now();

  try {
    await conn.beginTransaction();

    const [vnRows] = await conn.query(
      `SELECT
         vn,
         SUM(CASE WHEN UPPER(stage_code) = 'SCR' THEN 1 ELSE 0 END) AS has_scr,
         SUM(CASE WHEN UPPER(stage_code) = 'DRUG' THEN 1 ELSE 0 END) AS has_drug
       FROM visit_timestamp
       WHERE DATE(COALESCE(d_update, time_start)) = ?
       GROUP BY vn`,
      [dateStr]
    );

    const incompleteVns = [];
    let completeVnCount = 0;

    for (const r of vnRows) {
      if (Number(r.has_scr) > 0 && Number(r.has_drug) > 0) {
        completeVnCount += 1;
      } else {
        incompleteVns.push(r.vn);
      }
    }

    let removedRows = 0;
    for (let i = 0; i < incompleteVns.length; i += CHUNK_SIZE) {
      const chunk = incompleteVns.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => '?').join(', ');
      const [delRes] = await conn.query(
        `DELETE FROM visit_timestamp
         WHERE DATE(COALESCE(d_update, time_start)) = ?
           AND vn IN (${placeholders})`,
        [dateStr, ...chunk]
      );
      removedRows += delRes.affectedRows || 0;
    }

    await conn.commit();

    const durationMs = Date.now() - started;
    logger.info('EXTRACT-FILTER', 'SCR_TO_DRUG_ONLY', {
      date: dateStr,
      completeVns: completeVnCount,
      removedVns: incompleteVns.length,
      removedRows,
      durationMs
    });

    return {
      date: dateStr,
      completeVns: completeVnCount,
      removedVns: incompleteVns.length,
      removedRows,
      durationMs
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    logger.error('EXTRACT-FILTER', 'FAILED', {
      date: dateStr,
      error: err.message
    });
    throw err;
  } finally {
    conn.release();
  }
}

async function runPreExtractTriageUpdate(dateStr) {
  const queries = loadQueries();
  const cfg = queries.ER_TRIAGE;
  if (!cfg || !cfg.sql || !cfg.sql.trim()) {
    return { ok: true, skipped: true, date: dateStr, matchedRows: 0, changedRows: 0, durationMs: 0 };
  }

  const check = validateSafeUpdateSql(cfg.sql);
  if (!check.valid) {
    logger.error('EXTRACT-TRIAGE', 'ER_TRIAGE_INVALID_SQL', {
      date: dateStr,
      error: check.error
    });
    return { ok: false, date: dateStr, error: check.error, matchedRows: 0, changedRows: 0, durationMs: 0 };
  }

  const placeholderCount = countPlaceholders(check.cleanSql);
  const params = Array(placeholderCount).fill(dateStr);
  const pool = getPool();
  const conn = await pool.getConnection();
  const started = Date.now();

  logger.info('EXTRACT-TRIAGE', 'ER_TRIAGE_START', { date: dateStr });

  try {
    await conn.beginTransaction();
    const [result] = await conn.query(check.cleanSql, params);
    await conn.commit();

    const durationMs = Date.now() - started;
    const matchedRows = Number(result?.affectedRows || 0);
    const changedRows = Number(result?.changedRows ?? matchedRows);

    logger.info('EXTRACT-TRIAGE', 'ER_TRIAGE_OK', {
      date: dateStr,
      matched: matchedRows,
      changed: changedRows,
      durationMs
    });

    return {
      ok: true,
      stage_code: 'ER_TRIAGE',
      date: dateStr,
      matchedRows,
      changedRows,
      durationMs
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    const durationMs = Date.now() - started;
    logger.error('EXTRACT-TRIAGE', 'ER_TRIAGE_FAILED', {
      date: dateStr,
      durationMs,
      error: err.message
    });
    return {
      ok: false,
      stage_code: 'ER_TRIAGE',
      date: dateStr,
      matchedRows: 0,
      changedRows: 0,
      durationMs,
      error: err.message
    };
  } finally {
    conn.release();
  }
}

async function purgeAnomalyRecords(startDate, endDate = startDate) {
  const pool = getPool();
  const conn = await pool.getConnection();
  const started = Date.now();
  const isRange = Boolean(endDate && endDate !== startDate);
  const dateWhere = isRange
    ? 'DATE(COALESCE(d_update, time_start)) BETWEEN ? AND ?'
    : 'DATE(COALESCE(d_update, time_start)) = ?';
  const params = isRange ? [startDate, endDate] : [startDate];

  try {
    await conn.beginTransaction();
    const [delRes] = await conn.query(
      `DELETE FROM visit_timestamp
       WHERE ${dateWhere}
         AND ${ANOMALY_EXPR}`,
      params
    );
    await conn.commit();

    const deletedRows = delRes.affectedRows || 0;
    const durationMs = Date.now() - started;
    if (deletedRows > 0) {
      logger.warn('EXTRACT-CLEANUP', 'AUTO_DELETE_ANOMALIES', {
        date: isRange ? `${startDate}..${endDate}` : startDate,
        deleted: deletedRows,
        durationMs
      });
    } else {
      logger.info('EXTRACT-CLEANUP', 'NO_ANOMALIES', {
        date: isRange ? `${startDate}..${endDate}` : startDate,
        durationMs
      });
    }

    return {
      startDate,
      endDate: endDate || startDate,
      deletedRows,
      durationMs
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    logger.error('EXTRACT-CLEANUP', 'AUTO_DELETE_FAILED', {
      date: isRange ? `${startDate}..${endDate}` : startDate,
      error: err.message
    });
    throw err;
  } finally {
    conn.release();
  }
}

async function extractAll(dateStr, options = {}) {
  const started = Date.now();
  const results = [];
  let totalInserted = 0;
  let totalUpdated = 0;
  let failedCount = 0;
  const savedCfg = loadExtractConfig();
  const completeOnly =
    typeof options.completeScrToDrugOnly === 'boolean'
      ? options.completeScrToDrugOnly
      : savedCfg.completeScrToDrugOnly;
  const autoDeleteAnomalies =
    typeof options.autoDeleteAnomalies === 'boolean'
      ? options.autoDeleteAnomalies
      : savedCfg.autoDeleteAnomalies;

  logger.info('EXTRACT-ALL', 'START', {
    date: dateStr,
    stages: STAGE_ORDER.join(','),
    completeScrToDrugOnly: completeOnly,
    autoDeleteAnomalies
  });

  // Always run ER Triage update first before extracting stages
  const preExtract = await runPreExtractTriageUpdate(dateStr);

  for (const stage of STAGE_ORDER) {
    try {
      const res = await extractStage(stage, dateStr);
      totalInserted += res.insertedRows;
      totalUpdated += res.updatedRows;
      results.push({ ok: true, ...res });
    } catch (err) {
      failedCount += 1;
      results.push({
        ok: false,
        stage_code: stage,
        date: dateStr,
        error: err.message
      });
    }
  }

  let prunedRows = 0;
  let prunedVns = 0;
  if (completeOnly && failedCount < STAGE_ORDER.length) {
    const prune = await pruneIncompleteScrDrug(dateStr);
    prunedRows = prune.removedRows;
    prunedVns = prune.removedVns;
  }

  let anomalyDeletedRows = 0;
  if (autoDeleteAnomalies) {
    const cleanup = await purgeAnomalyRecords(dateStr);
    anomalyDeletedRows = cleanup.deletedRows;
  }

  const durationMs = Date.now() - started;
  const logFn = failedCount > 0 ? logger.warn : logger.info;
  logFn('EXTRACT-ALL', 'DONE', {
    date: dateStr,
    totalInserted,
    totalUpdated,
    prunedRows,
    anomalyDeletedRows,
    failedCount,
    durationMs
  });

  return {
    date: dateStr,
    preExtract,
    totalInserted,
    totalUpdated,
    totalDeleted: prunedRows + anomalyDeletedRows,
    prunedRows,
    prunedVns,
    anomalyDeletedRows,
    completeScrToDrugOnly: completeOnly,
    autoDeleteAnomalies,
    failedCount,
    durationMs,
    results
  };
}

async function extractDateRange(startDate, endDate, stages = STAGE_ORDER, options = {}) {
  const expanded = expandDateRange(startDate, endDate);
  if (!expanded.valid) {
    const err = new Error(expanded.error);
    err.statusCode = 400;
    throw err;
  }

  const targetStages = Array.isArray(stages) && stages.length > 0 ? stages : STAGE_ORDER;
  const savedCfg = loadExtractConfig();
  const completeOnly =
    typeof options.completeScrToDrugOnly === 'boolean'
      ? options.completeScrToDrugOnly
      : savedCfg.completeScrToDrugOnly;
  const autoDeleteAnomalies =
    typeof options.autoDeleteAnomalies === 'boolean'
      ? options.autoDeleteAnomalies
      : savedCfg.autoDeleteAnomalies;

  const started = Date.now();
  let totalInserted = 0;
  let totalUpdated = 0;
  let totalPrunedRows = 0;
  let totalPrunedVns = 0;
  let totalAnomalyDeletedRows = 0;
  let failedCount = 0;
  const days = [];

  logger.info('EXTRACT-RANGE', 'START', {
    startDate,
    endDate,
    days: expanded.dates.length,
    stages: targetStages.join(','),
    completeScrToDrugOnly: completeOnly,
    autoDeleteAnomalies
  });

  for (let i = 0; i < expanded.dates.length; i++) {
    const dateStr = expanded.dates[i];
    const dayStarted = Date.now();
    let dayInserted = 0;
    let dayUpdated = 0;
    let dayPrunedRows = 0;
    let dayPrunedVns = 0;
    let dayAnomalyDeletedRows = 0;
    let dayFailed = 0;
    const stageResults = [];

    // Always run ER Triage update first for each date before extracting stages
    const preExtract = await runPreExtractTriageUpdate(dateStr);

    for (const stage of targetStages) {
      try {
        const res = await extractStage(stage, dateStr);
        dayInserted += res.insertedRows;
        dayUpdated += res.updatedRows;
        stageResults.push({ ok: true, ...res });
      } catch (err) {
        dayFailed += 1;
        stageResults.push({
          ok: false,
          stage_code: stage,
          date: dateStr,
          error: err.message
        });
      }
    }

    if (completeOnly && dayFailed < targetStages.length) {
      try {
        const prune = await pruneIncompleteScrDrug(dateStr);
        dayPrunedRows = prune.removedRows;
        dayPrunedVns = prune.removedVns;
      } catch (err) {
        dayFailed += 1;
        stageResults.push({
          ok: false,
          stage_code: 'FILTER_SCR_DRUG',
          date: dateStr,
          error: err.message
        });
      }
    }

    if (autoDeleteAnomalies) {
      try {
        const cleanup = await purgeAnomalyRecords(dateStr);
        dayAnomalyDeletedRows = cleanup.deletedRows;
      } catch (err) {
        dayFailed += 1;
        stageResults.push({
          ok: false,
          stage_code: 'CLEANUP_ANOMALIES',
          date: dateStr,
          error: err.message
        });
      }
    }

    totalInserted += dayInserted;
    totalUpdated += dayUpdated;
    totalPrunedRows += dayPrunedRows;
    totalPrunedVns += dayPrunedVns;
    totalAnomalyDeletedRows += dayAnomalyDeletedRows;
    failedCount += dayFailed;

    logger.info('EXTRACT-RANGE', 'DAY_DONE', {
      progress: `${i + 1}/${expanded.dates.length}`,
      date: dateStr,
      inserted: dayInserted,
      updated: dayUpdated,
      prunedRows: dayPrunedRows,
      anomalyDeletedRows: dayAnomalyDeletedRows,
      failed: dayFailed,
      durationMs: Date.now() - dayStarted
    });

    days.push({
      date: dateStr,
      preExtract,
      insertedRows: dayInserted,
      updatedRows: dayUpdated,
      deletedRows: dayPrunedRows + dayAnomalyDeletedRows,
      prunedRows: dayPrunedRows,
      prunedVns: dayPrunedVns,
      anomalyDeletedRows: dayAnomalyDeletedRows,
      failedCount: dayFailed,
      results: stageResults
    });
  }

  const durationMs = Date.now() - started;
  const doneLog = failedCount > 0 ? logger.warn : logger.info;
  doneLog('EXTRACT-RANGE', 'DONE', {
    startDate,
    endDate,
    days: expanded.dates.length,
    totalInserted,
    totalUpdated,
    totalPrunedRows,
    totalAnomalyDeletedRows,
    failedCount,
    durationMs
  });

  return {
    startDate,
    endDate,
    totalDays: expanded.dates.length,
    stages: targetStages,
    completeScrToDrugOnly: completeOnly,
    autoDeleteAnomalies,
    totalInserted,
    totalUpdated,
    totalDeleted: totalPrunedRows + totalAnomalyDeletedRows,
    totalPrunedRows,
    totalPrunedVns,
    totalAnomalyDeletedRows,
    failedCount,
    durationMs,
    days
  };
}

async function previewStageQuery(stageCode, startDate, endDate = startDate, sqlOverride = null) {
  const queries = loadQueries();
  const stageConfig = queries[stageCode];
  if (!stageConfig) {
    throw new Error(`ไม่พบบริการ stage_code: ${stageCode}`);
  }

  const rangeCheck = expandDateRange(startDate, endDate || startDate);
  if (!rangeCheck.valid) {
    throw new Error(rangeCheck.error);
  }
  const dates = rangeCheck.dates;
  const dateLabel = startDate === (endDate || startDate)
    ? startDate
    : `${startDate} ถึง ${endDate} (${dates.length} วัน)`;

  const sqlToRun = typeof sqlOverride === 'string' && sqlOverride.trim() ? sqlOverride : stageConfig.sql;

  // Handle UPDATE query preview safely via Dry-Run transaction (always rolled back)
  if (stageCode === 'ER_TRIAGE' || stageConfig.query_type === 'UPDATE') {
    const check = validateSafeUpdateSql(sqlToRun);
    if (!check.valid) {
      throw new Error(`SQL ไม่ผ่านการตรวจสอบความปลอดภัย: ${check.error}`);
    }

    const placeholderCount = countPlaceholders(check.cleanSql);
    const pool = getPool();
    const conn = await pool.getConnection();
    const started = Date.now();

    try {
      await conn.beginTransaction();
      let totalMatched = 0;
      let totalChanged = 0;
      const runDates = placeholderCount > 0 ? dates : [dates[0]];
      for (const d of runDates) {
        const params = Array(placeholderCount).fill(d);
        const [result] = await conn.query(check.cleanSql, params);
        const matched = Number(result?.affectedRows || 0);
        const changed = Number(result?.changedRows ?? matched);
        totalMatched += matched;
        totalChanged += changed;
      }
      await conn.rollback();

      const durationMs = Date.now() - started;

      return {
        stage_code: stageCode,
        query_type: 'UPDATE',
        dryRun: true,
        date: startDate,
        startDate,
        endDate: endDate || startDate,
        totalDays: dates.length,
        dateLabel,
        placeholderCount,
        affectedRows: totalMatched,
        changedRows: totalChanged,
        rowCount: 1,
        columns: [
          'ผลการทดสอบ (Dry-Run / Rollback)',
          'ช่วงวันที่',
          'แถวที่ตรงเงื่อนไข (matched)',
          'แถวที่จะถูกอัปเดต (changed)',
          'เวลาที่ใช้ (ms)'
        ],
        rows: [
          {
            'ผลการทดสอบ (Dry-Run / Rollback)': 'คำสั่ง UPDATE ถูกต้อง (Rollback แล้ว ไม่กระทบข้อมูลจริง)',
            'ช่วงวันที่': dateLabel,
            'แถวที่ตรงเงื่อนไข (matched)': totalMatched,
            'แถวที่จะถูกอัปเดต (changed)': totalChanged,
            'เวลาที่ใช้ (ms)': durationMs
          }
        ],
        durationMs
      };
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }

  const check = validateSafeSelectSql(sqlToRun);
  if (!check.valid) {
    throw new Error(`SQL ไม่ผ่านการตรวจสอบความปลอดภัย: ${check.error}`);
  }

  const placeholderCount = countPlaceholders(check.cleanSql);
  const pool = getPool();
  const started = Date.now();

  const collectedRows = [];
  let columns = [];
  const runDates = placeholderCount > 0 ? dates : [dates[0]];

  for (const d of runDates) {
    const remaining = 10 - collectedRows.length;
    if (remaining <= 0) break;
    const params = Array(placeholderCount).fill(d);
    const previewSql = `SELECT * FROM (${check.cleanSql}) AS preview_sub LIMIT ${remaining}`;
    const [rows, fields] = await pool.query(previewSql, params);
    if (columns.length === 0 && Array.isArray(fields)) {
      columns = fields.map((f) => f.name);
    }
    if (Array.isArray(rows) && rows.length > 0) {
      collectedRows.push(...rows);
    }
  }

  return {
    stage_code: stageCode,
    query_type: 'SELECT',
    date: startDate,
    startDate,
    endDate: endDate || startDate,
    totalDays: dates.length,
    dateLabel,
    placeholderCount,
    rowCount: collectedRows.length,
    columns,
    rows: collectedRows,
    durationMs: Date.now() - started
  };
}

module.exports = {
  runPreExtractTriageUpdate,
  purgeAnomalyRecords,
  extractStage,
  clearStage,
  extractAll,
  extractDateRange,
  previewStageQuery
};

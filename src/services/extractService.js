const { getPool } = require('../db/poolManager');
const { loadQueries } = require('../config/store');
const { STAGE_ORDER } = require('../config/defaultQueries');
const { validateSafeSelectSql, countPlaceholders, expandDateRange } = require('../utils/validators');
const logger = require('../utils/logger');

const CHUNK_SIZE = 300;
const KEY_COLUMNS = ['vn', 'stage_code', 'd_update'];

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

  const placeholderCount = countPlaceholders(check.cleanSql);
  const selectParams = Array(placeholderCount).fill(dateStr);
  const pool = getPool();
  const conn = await pool.getConnection();
  const started = Date.now();
  logger.info('EXTRACT', 'START', { stage: stageCode, date: dateStr });

  try {
    const { columns, mode, rows: rawRows } = await resolveTargetColumns(conn, check.cleanSql, selectParams);

    const colLowerSet = new Set(columns.map((c) => c.toLowerCase()));
    const hasUpsertKeys = KEY_COLUMNS.every((k) => colLowerSet.has(k));
    if (!hasUpsertKeys) {
      throw new Error(
        `SQL ของ ${stageCode} ต้องมีคอลัมน์ครบทั้ง vn, stage_code และ d_update สำหรับการเพิ่ม/อัปเดตข้อมูล`
      );
    }

    // Resolve exact column name casing for key columns
    const colByLower = new Map(columns.map((c) => [c.toLowerCase(), c]));
    const vnCol = colByLower.get('vn');
    const stageCol = colByLower.get('stage_code');
    const dUpdateCol = colByLower.get('d_update');
    const updateCols = columns.filter((c) => !KEY_COLUMNS.includes(c.toLowerCase()));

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

async function extractAll(dateStr) {
  const started = Date.now();
  const results = [];
  let totalInserted = 0;
  let totalUpdated = 0;
  let failedCount = 0;

  logger.info('EXTRACT-ALL', 'START', { date: dateStr, stages: STAGE_ORDER.join(',') });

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

  const durationMs = Date.now() - started;
  const logFn = failedCount > 0 ? logger.warn : logger.info;
  logFn('EXTRACT-ALL', 'DONE', {
    date: dateStr,
    totalInserted,
    totalUpdated,
    failedCount,
    durationMs
  });

  return {
    date: dateStr,
    totalInserted,
    totalUpdated,
    totalDeleted: 0,
    failedCount,
    durationMs,
    results
  };
}

async function extractDateRange(startDate, endDate, stages = STAGE_ORDER) {
  const expanded = expandDateRange(startDate, endDate);
  if (!expanded.valid) {
    const err = new Error(expanded.error);
    err.statusCode = 400;
    throw err;
  }

  const targetStages = Array.isArray(stages) && stages.length > 0 ? stages : STAGE_ORDER;
  const started = Date.now();
  let totalInserted = 0;
  let totalUpdated = 0;
  let failedCount = 0;
  const days = [];

  logger.info('EXTRACT-RANGE', 'START', {
    startDate,
    endDate,
    days: expanded.dates.length,
    stages: targetStages.join(',')
  });

  for (let i = 0; i < expanded.dates.length; i++) {
    const dateStr = expanded.dates[i];
    const dayStarted = Date.now();
    let dayInserted = 0;
    let dayUpdated = 0;
    let dayFailed = 0;
    const stageResults = [];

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

    totalInserted += dayInserted;
    totalUpdated += dayUpdated;
    failedCount += dayFailed;

    logger.info('EXTRACT-RANGE', 'DAY_DONE', {
      progress: `${i + 1}/${expanded.dates.length}`,
      date: dateStr,
      inserted: dayInserted,
      updated: dayUpdated,
      failed: dayFailed,
      durationMs: Date.now() - dayStarted
    });

    days.push({
      date: dateStr,
      insertedRows: dayInserted,
      updatedRows: dayUpdated,
      deletedRows: 0,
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
    failedCount,
    durationMs
  });

  return {
    startDate,
    endDate,
    totalDays: expanded.dates.length,
    stages: targetStages,
    totalInserted,
    totalUpdated,
    totalDeleted: 0,
    failedCount,
    durationMs,
    days
  };
}

async function previewStageQuery(stageCode, dateStr, sqlOverride = null) {
  const queries = loadQueries();
  const stageConfig = queries[stageCode];
  if (!stageConfig) {
    throw new Error(`ไม่พบบริการ stage_code: ${stageCode}`);
  }

  const sqlToRun = typeof sqlOverride === 'string' && sqlOverride.trim() ? sqlOverride : stageConfig.sql;
  const check = validateSafeSelectSql(sqlToRun);
  if (!check.valid) {
    throw new Error(`SQL ไม่ผ่านการตรวจสอบความปลอดภัย: ${check.error}`);
  }

  const placeholderCount = countPlaceholders(check.cleanSql);
  const params = Array(placeholderCount).fill(dateStr);
  const pool = getPool();
  const started = Date.now();

  const previewSql = `SELECT * FROM (${check.cleanSql}) AS preview_sub LIMIT 10`;
  const [rows, fields] = await pool.query(previewSql, params);

  return {
    stage_code: stageCode,
    date: dateStr,
    rowCount: rows.length,
    columns: (fields || []).map((f) => f.name),
    rows,
    durationMs: Date.now() - started
  };
}

module.exports = {
  extractStage,
  clearStage,
  extractAll,
  extractDateRange,
  previewStageQuery
};

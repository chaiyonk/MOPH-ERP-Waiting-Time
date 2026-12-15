const { getPool } = require('../db/poolManager');
const { loadQueries } = require('../config/store');
const { STAGE_ORDER } = require('../config/defaultQueries');
const { validateSafeSelectSql, countPlaceholders } = require('../utils/validators');
const logger = require('../utils/logger');

async function resolveTargetColumns(conn, cleanSql, selectParams) {
  const [tableCols] = await conn.query('SHOW COLUMNS FROM visit_timestamp');
  const allCols = tableCols.map((c) => c.Field);
  const nonAutoCols = tableCols
    .filter((c) => !String(c.Extra || '').toLowerCase().includes('auto_increment'))
    .map((c) => c.Field);

  const canonicalByLower = new Map(allCols.map((col) => [col.toLowerCase(), col]));

  const [, selectFields] = await conn.query(
    `SELECT * FROM (${cleanSql}) AS _meta_probe LIMIT 0`,
    selectParams
  );
  const selectNames = (selectFields || []).map((f) => String(f.name || '').trim());

  // 1. Exact alias match (all selected column names exist in visit_timestamp and are unique)
  const lowerNames = selectNames.map((n) => n.toLowerCase());
  const allExist = selectNames.length > 0 && lowerNames.every((n) => canonicalByLower.has(n));
  const allUnique = new Set(lowerNames).size === lowerNames.length;
  if (allExist && allUnique) {
    return {
      columns: lowerNames.map((n) => canonicalByLower.get(n)),
      mode: 'alias'
    };
  }

  // 2. Positional match against non-auto-increment columns
  if (selectNames.length === nonAutoCols.length) {
    return {
      columns: nonAutoCols,
      mode: 'positional-non-auto'
    };
  }

  // 3. Positional match against all columns
  if (selectNames.length === allCols.length) {
    return {
      columns: allCols,
      mode: 'positional-all'
    };
  }

  throw new Error(
    `จำนวนคอลัมน์ไม่ตรงกัน: SQL ส่งคืน ${selectNames.length} คอลัมน์ (${selectNames.join(', ')}) ` +
    `แต่ตาราง visit_timestamp มี ${nonAutoCols.length} คอลัมน์ที่ต้องระบุ (${nonAutoCols.join(', ')}) — ` +
    `กรุณาใส่ AS <ชื่อคอลัมน์> ให้ตรงกับตาราง visit_timestamp หรือจัดจำนวนคอลัมน์ให้ตรงกัน`
  );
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
    const { columns, mode } = await resolveTargetColumns(conn, check.cleanSql, selectParams);

    await conn.beginTransaction();

    // Clear existing rows strictly for this stage_code and date to prevent duplicates
    const [deleteResult] = await conn.query(
      `DELETE FROM visit_timestamp
       WHERE stage_code = ?
         AND DATE(COALESCE(d_update, time_start)) = ?`,
      [stageCode, dateStr]
    );

    const escapedCols = columns.map((c) => `\`${c.replace(/`/g, '')}\``).join(', ');
    const insertSql = `INSERT INTO visit_timestamp (${escapedCols}) ${check.cleanSql}`;

    const [insertResult] = await conn.query(insertSql, selectParams);

    await conn.commit();

    const durationMs = Date.now() - started;
    const deletedRows = deleteResult.affectedRows || 0;
    const insertedRows = insertResult.affectedRows || 0;

    logger.info('EXTRACT', 'OK', {
      stage: stageCode,
      date: dateStr,
      colMode: mode,
      cols: columns.length,
      deleted: deletedRows,
      inserted: insertedRows,
      durationMs
    });

    return {
      stage_code: stageCode,
      label: stageConfig.label,
      date: dateStr,
      deletedRows,
      insertedRows,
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
  let totalDeleted = 0;
  let failedCount = 0;

  logger.info('EXTRACT-ALL', 'START', { date: dateStr, stages: STAGE_ORDER.join(',') });

  for (const stage of STAGE_ORDER) {
    try {
      const res = await extractStage(stage, dateStr);
      totalInserted += res.insertedRows;
      totalDeleted += res.deletedRows;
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
    totalDeleted,
    totalInserted,
    failedCount,
    durationMs
  });

  return {
    date: dateStr,
    totalInserted,
    totalDeleted,
    failedCount,
    durationMs,
    results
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
  previewStageQuery
};

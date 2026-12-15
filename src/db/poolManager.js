const mysql = require('mysql2/promise');
const { loadDbConfig, saveDbConfig } = require('../config/store');

const ALLOWED_CHARSETS = {
  utf8mb4: {
    mysql2Charset: 'UTF8MB4_GENERAL_CI',
    setNames: 'utf8mb4',
    defaultCollation: 'utf8mb4_general_ci',
    collations: ['utf8mb4_general_ci', 'utf8mb4_unicode_ci', 'utf8mb4_thai_520_w2', 'utf8mb4_bin']
  },
  utf8: {
    mysql2Charset: 'UTF8_GENERAL_CI',
    setNames: 'utf8',
    defaultCollation: 'utf8_general_ci',
    collations: ['utf8_general_ci', 'utf8_unicode_ci', 'utf8_thai_520_w2', 'utf8_bin']
  },
  tis620: {
    mysql2Charset: 'TIS620_THAI_CI',
    setNames: 'tis620',
    defaultCollation: 'tis620_thai_ci',
    collations: ['tis620_thai_ci', 'tis620_bin']
  },
  latin1: {
    mysql2Charset: 'LATIN1_SWEDISH_CI',
    setNames: 'latin1',
    defaultCollation: 'latin1_swedish_ci',
    collations: ['latin1_swedish_ci', 'latin1_general_ci', 'latin1_bin']
  }
};

function resolveCharsetAndCollation(charset, collation) {
  const csKey = String(charset || 'utf8mb4').trim().toLowerCase();
  const csDef = ALLOWED_CHARSETS[csKey] || ALLOWED_CHARSETS.utf8mb4;
  const resolvedCharset = ALLOWED_CHARSETS[csKey] ? csKey : 'utf8mb4';

  const rawCol = String(collation || '').trim().toLowerCase();
  let resolvedCollation = csDef.defaultCollation;

  if (rawCol && /^[a-z0-9_]+$/.test(rawCol)) {
    const validPrefix =
      rawCol.startsWith(`${resolvedCharset}_`) ||
      (resolvedCharset === 'utf8' && rawCol.startsWith('utf8mb3_'));
    if (csDef.collations.includes(rawCol) || validPrefix) {
      resolvedCollation = rawCol;
    }
  }

  return {
    charset: resolvedCharset,
    collation: resolvedCollation,
    mysql2Charset: csDef.mysql2Charset,
    setNamesSql: `SET NAMES ${csDef.setNames} COLLATE ${resolvedCollation}`
  };
}

let activePool = null;
let currentConfig = loadDbConfig();

function createMysqlPool(cfg) {
  const cs = resolveCharsetAndCollation(cfg.charset, cfg.collation);
  const pool = mysql.createPool({
    host: cfg.host,
    port: Number(cfg.port || 3306),
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    charset: cs.mysql2Charset,
    connectionLimit: Number(cfg.connectionLimit || 10),
    connectTimeout: Number(cfg.connectTimeout || 10000),
    waitForConnections: true,
    queueLimit: 0,
    dateStrings: true,
    timezone: '+07:00',
    multipleStatements: false
  });

  // Explicitly run SET NAMES <charset> COLLATE <collation> on every new connection
  // to override server-side skip-character-set-client-handshake / init_connect settings
  pool.pool.on('connection', (rawConn) => {
    rawConn.query(cs.setNamesSql, (err) => {
      if (err) {
        console.warn(`[PoolManager] ${cs.setNamesSql} warning:`, err.message);
      }
    });
  });

  return pool;
}

function getPool() {
  if (!activePool) {
    currentConfig = loadDbConfig();
    activePool = createMysqlPool(currentConfig);
  }
  return activePool;
}

function getSafeConfig() {
  const cfg = currentConfig || loadDbConfig();
  const cs = resolveCharsetAndCollation(cfg.charset, cfg.collation);
  return {
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    hasPassword: Boolean(cfg.password && cfg.password.length > 0),
    charset: cs.charset,
    collation: cs.collation,
    connectionLimit: cfg.connectionLimit,
    connectTimeout: cfg.connectTimeout,
    updatedAt: cfg.updatedAt || null
  };
}

async function testConnection(overrideConfig = null) {
  const base = loadDbConfig();
  const cfg = overrideConfig
    ? {
        host: String(overrideConfig.host ?? base.host).trim(),
        port: Number(overrideConfig.port ?? base.port ?? 3306),
        database: String(overrideConfig.database ?? base.database).trim(),
        user: String(overrideConfig.user ?? base.user).trim(),
        password:
          typeof overrideConfig.password === 'string' && overrideConfig.password.length > 0
            ? overrideConfig.password
            : overrideConfig.clearPassword
              ? ''
              : base.password,
        charset: overrideConfig.charset || base.charset || 'utf8mb4',
        collation: overrideConfig.collation || base.collation || 'utf8mb4_general_ci',
        connectTimeout: Number(overrideConfig.connectTimeout ?? base.connectTimeout ?? 10000)
      }
    : base;

  const cs = resolveCharsetAndCollation(cfg.charset, cfg.collation);
  const started = Date.now();
  let conn = null;
  try {
    conn = await mysql.createConnection({
      host: cfg.host,
      port: cfg.port,
      database: cfg.database,
      user: cfg.user,
      password: cfg.password,
      charset: cs.mysql2Charset,
      connectTimeout: cfg.connectTimeout,
      dateStrings: true,
      multipleStatements: false
    });

    await conn.query(cs.setNamesSql);

    const [rows] = await conn.query(
      `SELECT
         VERSION() AS version,
         DATABASE() AS current_db,
         NOW() AS server_time,
         @@character_set_database AS db_charset,
         @@collation_database AS db_collation,
         @@character_set_client AS client_charset,
         @@collation_connection AS conn_collation`
    );
    const [tableRows] = await conn.query(
      `SELECT COUNT(*) AS cnt
       FROM information_schema.tables
       WHERE table_schema = DATABASE()
         AND table_name = 'visit_timestamp'`
    );

    const latencyMs = Date.now() - started;
    return {
      connected: true,
      latencyMs,
      version: rows[0]?.version || 'unknown',
      database: rows[0]?.current_db || cfg.database,
      serverTime: rows[0]?.server_time || null,
      dbCharset: rows[0]?.db_charset || null,
      dbCollation: rows[0]?.db_collation || null,
      clientCharset: rows[0]?.client_charset || cs.charset,
      connCollation: rows[0]?.conn_collation || cs.collation,
      hasVisitTimestampTable: Number(tableRows[0]?.cnt || 0) > 0
    };
  } finally {
    if (conn) {
      await conn.end().catch(() => {});
    }
  }
}

async function updateAndReloadPool(newConfig) {
  const cs = resolveCharsetAndCollation(newConfig.charset, newConfig.collation);
  const saved = saveDbConfig({
    ...newConfig,
    charset: cs.charset,
    collation: cs.collation
  });
  const oldPool = activePool;
  currentConfig = saved;
  activePool = createMysqlPool(saved);

  if (oldPool) {
    oldPool.end().catch((err) => {
      console.warn('[PoolManager] Failed to close previous pool cleanly:', err.message);
    });
  }

  return getSafeConfig();
}

async function closePool() {
  if (activePool) {
    const p = activePool;
    activePool = null;
    await p.end().catch(() => {});
  }
}

module.exports = {
  ALLOWED_CHARSETS,
  resolveCharsetAndCollation,
  getPool,
  getSafeConfig,
  testConnection,
  updateAndReloadPool,
  closePool
};

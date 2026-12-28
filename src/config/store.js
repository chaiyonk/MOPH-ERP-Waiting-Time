const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DEFAULT_QUERIES, STAGE_ORDER, QUERY_TAB_ORDER } = require('./defaultQueries');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../../data'));
const DB_CONFIG_FILE = path.join(DATA_DIR, 'db-config.json');
const QUERIES_FILE = path.join(DATA_DIR, 'queries.json');
const HISTORY_FILE = path.join(DATA_DIR, 'submit-history.json');
const MOPH_CONFIG_FILE = path.join(DATA_DIR, 'moph-config.json');
const SCHEDULER_CONFIG_FILE = path.join(DATA_DIR, 'scheduler-config.json');
const SCHEDULER_HISTORY_FILE = path.join(DATA_DIR, 'scheduler-history.json');
const EXTRACT_CONFIG_FILE = path.join(DATA_DIR, 'extract-config.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const AUTO_SECRET_FILE = path.join(DATA_DIR, '.secret.key');

let cachedSecretKey = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function getSecretKey() {
  if (cachedSecretKey) return cachedSecretKey;

  const envSecret = (process.env.CONFIG_SECRET || '').trim();
  if (envSecret && envSecret !== 'replace-with-a-strong-random-string' && envSecret !== 'change-this-secret-in-production') {
    cachedSecretKey = crypto.createHash('sha256').update(envSecret).digest();
    return cachedSecretKey;
  }

  ensureDataDir();
  if (fs.existsSync(AUTO_SECRET_FILE)) {
    const saved = fs.readFileSync(AUTO_SECRET_FILE, 'utf8').trim();
    if (saved) {
      cachedSecretKey = crypto.createHash('sha256').update(saved).digest();
      return cachedSecretKey;
    }
  }

  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(AUTO_SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
  console.warn('[Security] CONFIG_SECRET not set — generated persistent random key at /app/data/.secret.key');
  cachedSecretKey = crypto.createHash('sha256').update(generated).digest();
  return cachedSecretKey;
}

function encryptText(plainText) {
  if (!plainText) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecretKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptText(payload) {
  if (!payload) return '';
  if (!payload.startsWith('enc:')) return payload;
  try {
    const [, ivHex, tagHex, dataHex] = payload.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getSecretKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final()
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

function writeJsonAtomic(filePath, data, mode = 0o644) {
  ensureDataDir();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode });
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getDefaultDbConfig() {
  return {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || 'hi',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    charset: process.env.DB_CHARSET || 'utf8mb4',
    collation: process.env.DB_COLLATION || 'utf8mb4_general_ci',
    connectionLimit: Number(process.env.DB_POOL_LIMIT || 10),
    connectTimeout: Number(process.env.DB_CONNECT_TIMEOUT || 10000)
  };
}

function loadDbConfig() {
  const defaults = getDefaultDbConfig();
  const saved = readJsonSafe(DB_CONFIG_FILE, null);
  if (!saved) return defaults;
  return {
    host: saved.host ?? defaults.host,
    port: Number(saved.port ?? defaults.port),
    database: saved.database ?? defaults.database,
    user: saved.user ?? defaults.user,
    password: saved.passwordEncrypted ? decryptText(saved.passwordEncrypted) : defaults.password,
    charset: saved.charset || defaults.charset,
    collation: saved.collation || defaults.collation,
    connectionLimit: Number(saved.connectionLimit ?? defaults.connectionLimit),
    connectTimeout: Number(saved.connectTimeout ?? defaults.connectTimeout),
    updatedAt: saved.updatedAt || null
  };
}

function saveDbConfig(config) {
  const existing = loadDbConfig();
  const finalPassword =
    typeof config.password === 'string' && config.password.length > 0
      ? config.password
      : config.clearPassword
        ? ''
        : existing.password;

  const toStore = {
    host: String(config.host || existing.host).trim(),
    port: Number(config.port || existing.port || 3306),
    database: String(config.database || existing.database).trim(),
    user: String(config.user || existing.user).trim(),
    passwordEncrypted: encryptText(finalPassword),
    charset: String(config.charset || existing.charset || 'utf8mb4').trim().toLowerCase(),
    collation: String(config.collation || existing.collation || 'utf8mb4_general_ci').trim().toLowerCase(),
    connectionLimit: Math.max(1, Math.min(100, Number(config.connectionLimit || existing.connectionLimit || 10))),
    connectTimeout: Math.max(1000, Math.min(120000, Number(config.connectTimeout || existing.connectTimeout || 10000))),
    updatedAt: new Date().toISOString()
  };

  writeJsonAtomic(DB_CONFIG_FILE, toStore, 0o600);
  return {
    host: toStore.host,
    port: toStore.port,
    database: toStore.database,
    user: toStore.user,
    password: finalPassword,
    charset: toStore.charset,
    collation: toStore.collation,
    connectionLimit: toStore.connectionLimit,
    connectTimeout: toStore.connectTimeout,
    updatedAt: toStore.updatedAt
  };
}

function loadQueries() {
  const saved = readJsonSafe(QUERIES_FILE, {});
  const result = {};
  for (const stage of QUERY_TAB_ORDER) {
    const def = DEFAULT_QUERIES[stage];
    const custom = saved[stage];
    result[stage] = {
      ...def,
      sql: custom?.sql || def.sql,
      isCustom: Boolean(custom?.sql && custom.sql.trim() !== def.sql.trim()),
      updatedAt: custom?.updatedAt || null
    };
  }
  return result;
}

function saveQuery(stage, sql) {
  const saved = readJsonSafe(QUERIES_FILE, {});
  saved[stage] = {
    sql: sql.trim(),
    updatedAt: new Date().toISOString()
  };
  writeJsonAtomic(QUERIES_FILE, saved);
  return loadQueries()[stage];
}

function resetQuery(stage) {
  const saved = readJsonSafe(QUERIES_FILE, {});
  delete saved[stage];
  writeJsonAtomic(QUERIES_FILE, saved);
  return loadQueries()[stage];
}

function loadSubmitHistory() {
  const list = readJsonSafe(HISTORY_FILE, []);
  return Array.isArray(list) ? list : [];
}

function appendSubmitHistory(entry) {
  const list = loadSubmitHistory();
  list.unshift(entry);
  const trimmed = list.slice(0, 200);
  writeJsonAtomic(HISTORY_FILE, trimmed);
  return entry;
}

function getDefaultMophConfig() {
  return {
    baseUrl: (process.env.MOPH_ERP_BASE_URL || 'http://127.0.0.1:30012').replace(/\/+$/, ''),
    pathTemplate: process.env.MOPH_ERP_PATH_TEMPLATE || '/auto-submit/date/{date}',
    timeoutMs: Number(process.env.MOPH_ERP_TIMEOUT_MS || 60000),
    isCustom: false,
    updatedAt: null
  };
}

function loadMophConfig() {
  const defaults = getDefaultMophConfig();
  const saved = readJsonSafe(MOPH_CONFIG_FILE, null);
  if (!saved) return defaults;
  return {
    baseUrl: String(saved.baseUrl || defaults.baseUrl).trim().replace(/\/+$/, ''),
    pathTemplate: String(saved.pathTemplate || defaults.pathTemplate).trim(),
    timeoutMs: Math.max(1000, Math.min(300000, Number(saved.timeoutMs || defaults.timeoutMs))),
    isCustom: true,
    updatedAt: saved.updatedAt || null
  };
}

function saveMophConfig(config) {
  const defaults = getDefaultMophConfig();
  const toStore = {
    baseUrl: String(config.baseUrl || defaults.baseUrl).trim().replace(/\/+$/, ''),
    pathTemplate: String(config.pathTemplate || defaults.pathTemplate).trim(),
    timeoutMs: Math.max(1000, Math.min(300000, Number(config.timeoutMs || defaults.timeoutMs))),
    updatedAt: new Date().toISOString()
  };
  writeJsonAtomic(MOPH_CONFIG_FILE, toStore);
  return loadMophConfig();
}

function resetMophConfig() {
  if (fs.existsSync(MOPH_CONFIG_FILE)) {
    fs.unlinkSync(MOPH_CONFIG_FILE);
  }
  return getDefaultMophConfig();
}

function getDefaultSchedulerConfig() {
  return {
    enabled: false,
    times: ['12:00', '23:00'],
    continueOnPartialFailure: true,
    updatedAt: null
  };
}

function loadSchedulerConfig() {
  const defaults = getDefaultSchedulerConfig();
  const saved = readJsonSafe(SCHEDULER_CONFIG_FILE, null);
  if (!saved) return defaults;
  return {
    enabled: Boolean(saved.enabled),
    times: Array.isArray(saved.times) && saved.times.length > 0 ? saved.times : defaults.times,
    continueOnPartialFailure:
      typeof saved.continueOnPartialFailure === 'boolean'
        ? saved.continueOnPartialFailure
        : defaults.continueOnPartialFailure,
    updatedAt: saved.updatedAt || null
  };
}

function saveSchedulerConfig(config) {
  const toStore = {
    enabled: Boolean(config.enabled),
    times: Array.isArray(config.times) ? config.times : ['12:00', '23:00'],
    continueOnPartialFailure: Boolean(config.continueOnPartialFailure),
    updatedAt: new Date().toISOString()
  };
  writeJsonAtomic(SCHEDULER_CONFIG_FILE, toStore);
  return loadSchedulerConfig();
}

function loadSchedulerHistory() {
  const list = readJsonSafe(SCHEDULER_HISTORY_FILE, []);
  return Array.isArray(list) ? list : [];
}

function appendSchedulerHistory(entry) {
  const list = loadSchedulerHistory();
  list.unshift(entry);
  const trimmed = list.slice(0, 100);
  writeJsonAtomic(SCHEDULER_HISTORY_FILE, trimmed);
  return entry;
}

function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plainPassword), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPassword(plainPassword, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.startsWith('scrypt:')) {
    return false;
  }
  const [, salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(String(plainPassword), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function loadUsers() {
  const list = readJsonSafe(USERS_FILE, []);
  return Array.isArray(list) ? list : [];
}

function saveUsers(users) {
  writeJsonAtomic(USERS_FILE, users, 0o600);
  return loadUsers();
}

function normalizeClinicList(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map((c) => String(c ?? '').trim()).filter(Boolean))];
}

function loadExtractConfig() {
  const saved = readJsonSafe(EXTRACT_CONFIG_FILE, null);
  const legacyClinics = normalizeClinicList(saved?.selectedClinics);
  const rawMap = saved?.clinicsByStage && typeof saved.clinicsByStage === 'object'
    ? saved.clinicsByStage
    : null;

  const clinicsByStage = {};
  for (const stage of STAGE_ORDER) {
    if (rawMap && Object.prototype.hasOwnProperty.call(rawMap, stage)) {
      clinicsByStage[stage] = normalizeClinicList(rawMap[stage]);
    } else if (!rawMap && legacyClinics.length > 0) {
      clinicsByStage[stage] = [...legacyClinics];
    } else {
      clinicsByStage[stage] = [];
    }
  }

  return {
    completeScrToDrugOnly: Boolean(saved?.completeScrToDrugOnly),
    autoDeleteAnomalies: Boolean(saved?.autoDeleteAnomalies),
    clinicsByStage,
    selectedClinics: clinicsByStage.SCR || [],
    updatedAt: saved?.updatedAt || null
  };
}

function saveExtractConfig(config) {
  const existing = loadExtractConfig();
  const nextComplete =
    typeof config?.completeScrToDrugOnly === 'boolean'
      ? config.completeScrToDrugOnly
      : existing.completeScrToDrugOnly;
  const nextAutoDeleteAnomalies =
    typeof config?.autoDeleteAnomalies === 'boolean'
      ? config.autoDeleteAnomalies
      : existing.autoDeleteAnomalies;

  const nextByStage = { ...existing.clinicsByStage };

  if (config?.clinicsByStage && typeof config.clinicsByStage === 'object') {
    for (const stage of STAGE_ORDER) {
      if (Object.prototype.hasOwnProperty.call(config.clinicsByStage, stage)) {
        nextByStage[stage] = normalizeClinicList(config.clinicsByStage[stage]);
      }
    }
  } else if (config?.stage && STAGE_ORDER.includes(config.stage) && Array.isArray(config?.selectedClinics)) {
    nextByStage[config.stage] = normalizeClinicList(config.selectedClinics);
  } else if (Array.isArray(config?.selectedClinics)) {
    const shared = normalizeClinicList(config.selectedClinics);
    for (const stage of STAGE_ORDER) {
      nextByStage[stage] = [...shared];
    }
  }

  const toStore = {
    completeScrToDrugOnly: nextComplete,
    autoDeleteAnomalies: nextAutoDeleteAnomalies,
    clinicsByStage: nextByStage,
    updatedAt: new Date().toISOString()
  };
  writeJsonAtomic(EXTRACT_CONFIG_FILE, toStore);
  return loadExtractConfig();
}

module.exports = {
  DATA_DIR,
  getSecretKey,
  loadDbConfig,
  saveDbConfig,
  loadQueries,
  saveQuery,
  resetQuery,
  loadSubmitHistory,
  appendSubmitHistory,
  getDefaultMophConfig,
  loadMophConfig,
  saveMophConfig,
  resetMophConfig,
  getDefaultSchedulerConfig,
  loadSchedulerConfig,
  saveSchedulerConfig,
  loadSchedulerHistory,
  appendSchedulerHistory,
  loadExtractConfig,
  saveExtractConfig,
  hashPassword,
  verifyPassword,
  loadUsers,
  saveUsers
};

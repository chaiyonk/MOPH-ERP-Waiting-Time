const { STAGE_ORDER, QUERY_TAB_ORDER } = require('../config/defaultQueries');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(dateStr) {
  if (typeof dateStr !== 'string' || !DATE_REGEX.test(dateStr)) {
    return false;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function getTodayBangkok() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year').value;
  const m = parts.find((p) => p.type === 'month').value;
  const d = parts.find((p) => p.type === 'day').value;
  return `${y}-${m}-${d}`;
}

function normalizeStage(stage) {
  if (typeof stage !== 'string') return null;
  const upper = stage.trim().toUpperCase();
  return STAGE_ORDER.includes(upper) ? upper : null;
}

function normalizeQueryStage(stage) {
  if (typeof stage !== 'string') return null;
  const upper = stage.trim().toUpperCase();
  return QUERY_TAB_ORDER.includes(upper) ? upper : null;
}

/**
 * Strip SQL comments and string literals to safely inspect keywords or count `?` placeholders.
 */
function stripLiteralsAndComments(sql) {
  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    // Line comment --
    if (ch === '-' && next === '-') {
      i += 2;
      while (i < len && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    // Hash comment #
    if (ch === '#') {
      i += 1;
      while (i < len && sql[i] !== '\n') i++;
      out += ' ';
      continue;
    }
    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }
    // Single-quoted string
    if (ch === "'") {
      i += 1;
      while (i < len) {
        if (sql[i] === '\\') {
          i += 2;
        } else if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += " '' ";
      continue;
    }
    // Double-quoted string
    if (ch === '"') {
      i += 1;
      while (i < len) {
        if (sql[i] === '\\') {
          i += 2;
        } else if (sql[i] === '"' && sql[i + 1] === '"') {
          i += 2;
        } else if (sql[i] === '"') {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += ' "" ';
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

const FORBIDDEN_PATTERNS = [
  { pattern: /\bDROP\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง DROP' },
  { pattern: /\bTRUNCATE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง TRUNCATE' },
  { pattern: /\bALTER\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง ALTER' },
  { pattern: /\bDELETE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง DELETE ใน Query ดึงข้อมูล' },
  { pattern: /\bUPDATE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง UPDATE ใน Query ดึงข้อมูล' },
  { pattern: /\bINSERT\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง INSERT โดยตรง (ระบบจัดการ Transaction INSERT ให้อัตโนมัติ)' },
  { pattern: /\bREPLACE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง REPLACE' },
  { pattern: /\bCREATE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง CREATE' },
  { pattern: /\bGRANT\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง GRANT' },
  { pattern: /\bREVOKE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง REVOKE' },
  { pattern: /\bCALL\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง CALL' },
  { pattern: /\bEXECUTE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง EXECUTE' },
  { pattern: /\bPREPARE\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง PREPARE' },
  { pattern: /\bINTO\s+OUTFILE\b/i, reason: 'ไม่อนุญาตให้ใช้ INTO OUTFILE' },
  { pattern: /\bINTO\s+DUMPFILE\b/i, reason: 'ไม่อนุญาตให้ใช้ INTO DUMPFILE' },
  { pattern: /\bLOAD_FILE\s*\(/i, reason: 'ไม่อนุญาตให้ใช้ฟังก์ชัน LOAD_FILE()' },
  { pattern: /\bLOAD\s+DATA\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง LOAD DATA' },
  { pattern: /\bBENCHMARK\s*\(/i, reason: 'ไม่อนุญาตให้ใช้ฟังก์ชัน BENCHMARK()' },
  { pattern: /\bSLEEP\s*\(/i, reason: 'ไม่อนุญาตให้ใช้ฟังก์ชัน SLEEP()' },
  { pattern: /\bSET\s+@/i, reason: 'ไม่อนุญาตให้กำหนดตัวแปร SET @' },
  { pattern: /\bSHUTDOWN\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง SHUTDOWN' },
  { pattern: /\bLOCK\s+TABLES\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง LOCK TABLES' },
  { pattern: /\bUNLOCK\s+TABLES\b/i, reason: 'ไม่อนุญาตให้ใช้คำสั่ง UNLOCK TABLES' },
  { pattern: /\bINFORMATION_SCHEMA\b/i, reason: 'ไม่อนุญาตให้สืบค้น INFORMATION_SCHEMA ใน Query ดึงข้อมูล' },
  { pattern: /\bPERFORMANCE_SCHEMA\b/i, reason: 'ไม่อนุญาตให้สืบค้น PERFORMANCE_SCHEMA' },
  { pattern: /\bMYSQL\s*\.\s*USER\b/i, reason: 'ไม่อนุญาตให้เข้าถึงตารางระบบ mysql.user' }
];

const MAX_SQL_LENGTH = 10000;

function validateSafeSelectSql(rawSql) {
  if (typeof rawSql !== 'string' || !rawSql.trim()) {
    return { valid: false, error: 'SQL Query ต้องไม่เป็นค่าว่าง' };
  }
  if (rawSql.length > MAX_SQL_LENGTH) {
    return { valid: false, error: `SQL Query ยาวเกินกำหนด (สูงสุด ${MAX_SQL_LENGTH} ตัวอักษร)` };
  }

  const trimmed = rawSql.trim().replace(/;+\s*$/, '');
  const sanitized = stripLiteralsAndComments(trimmed);

  // Disallow stacked statements (any semicolon remaining)
  if (sanitized.includes(';')) {
    return { valid: false, error: 'ไม่อนุญาตให้รันหลายคำสั่ง SQL พร้อมกัน (ตรวจพบเครื่องหมาย ;)' };
  }

  // Must start with SELECT or WITH
  if (!/^\s*(SELECT|WITH)\b/i.test(sanitized)) {
    return { valid: false, error: 'Query ดึงข้อมูลต้องขึ้นต้นด้วยคำสั่ง SELECT หรือ WITH เท่านั้น' };
  }

  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.pattern.test(sanitized)) {
      return { valid: false, error: rule.reason };
    }
  }

  const placeholderCount = (sanitized.match(/\?/g) || []).length;

  return {
    valid: true,
    cleanSql: trimmed,
    placeholderCount
  };
}

const UPDATE_FORBIDDEN_PATTERNS = FORBIDDEN_PATTERNS.filter(
  (rule) => !rule.pattern.source.includes('UPDATE')
);

function validateSafeUpdateSql(rawSql) {
  if (typeof rawSql !== 'string' || !rawSql.trim()) {
    return { valid: false, error: 'SQL Query ต้องไม่เป็นค่าว่าง' };
  }
  if (rawSql.length > MAX_SQL_LENGTH) {
    return { valid: false, error: `SQL Query ยาวเกินกำหนด (สูงสุด ${MAX_SQL_LENGTH} ตัวอักษร)` };
  }

  const trimmed = rawSql.trim().replace(/;+\s*$/, '');
  const sanitized = stripLiteralsAndComments(trimmed);

  if (sanitized.includes(';')) {
    return { valid: false, error: 'ไม่อนุญาตให้รันหลายคำสั่ง SQL พร้อมกัน (ตรวจพบเครื่องหมาย ;)' };
  }

  if (!/^\s*UPDATE\b/i.test(sanitized)) {
    return { valid: false, error: 'Query อัปเดต Triage ต้องขึ้นต้นด้วยคำสั่ง UPDATE เท่านั้น' };
  }

  if (!/\bSET\b/i.test(sanitized)) {
    return { valid: false, error: 'คำสั่ง UPDATE ต้องระบุ SET' };
  }

  if (!/\bWHERE\b/i.test(sanitized)) {
    return { valid: false, error: 'คำสั่ง UPDATE ต้องระบุเงื่อนไข WHERE เพื่อป้องกันการอัปเดตทั้งตาราง' };
  }

  for (const rule of UPDATE_FORBIDDEN_PATTERNS) {
    if (rule.pattern.test(sanitized)) {
      return { valid: false, error: rule.reason };
    }
  }

  const placeholderCount = (sanitized.match(/\?/g) || []).length;

  return {
    valid: true,
    cleanSql: trimmed,
    placeholderCount
  };
}

function validateStageQuerySql(stageCode, rawSql) {
  if (String(stageCode || '').toUpperCase() === 'ER_TRIAGE') {
    return validateSafeUpdateSql(rawSql);
  }
  return validateSafeSelectSql(rawSql);
}

function countPlaceholders(sql) {
  const sanitized = stripLiteralsAndComments(sql || '');
  return (sanitized.match(/\?/g) || []).length;
}

function expandDateRange(startDate, endDate, maxDays = Number(process.env.MAX_EXTRACT_RANGE_DAYS || 62)) {
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    return { valid: false, error: 'รูปแบบวันที่ไม่ถูกต้อง ต้องเป็น YYYY-MM-DD' };
  }
  if (startDate > endDate) {
    return { valid: false, error: 'วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด' };
  }

  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const cur = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  const dates = [];
  while (cur <= end) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
    if (dates.length > maxDays) {
      return {
        valid: false,
        error: `ช่วงวันที่กว้างเกินกำหนด (สูงสุดไม่เกิน ${maxDays} วันต่อครั้ง)`
      };
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return { valid: true, dates };
}

module.exports = {
  isValidDate,
  getTodayBangkok,
  normalizeStage,
  normalizeQueryStage,
  validateSafeSelectSql,
  validateSafeUpdateSql,
  validateStageQuerySql,
  countPlaceholders,
  expandDateRange
};

const crypto = require('crypto');
const {
  loadSubmitHistory,
  appendSubmitHistory,
  loadMophConfig,
  saveMophConfig,
  resetMophConfig,
  loadExtractConfig
} = require('../config/store');
const { getDashboardSummary } = require('./dashboardService');
const { purgeAnomalyRecords } = require('./extractService');
const { expandDateRange } = require('../utils/validators');
const logger = require('../utils/logger');

function isBlockedMetadataHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase();
  return (
    h === '0.0.0.0' ||
    h === '169.254.169.254' ||
    h.startsWith('169.254.') ||
    h === 'metadata.google.internal' ||
    h === 'metadata'
  );
}

function isAllowedByHostAllowlist(hostname) {
  const raw = (process.env.MOPH_ERP_ALLOWED_HOSTS || '').trim();
  if (!raw) return true;
  const allowed = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(String(hostname || '').trim().toLowerCase());
}

function validateMophConfigInput({ baseUrl, pathTemplate, timeoutMs }) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    return { valid: false, error: 'กรุณาระบุ API Base URL (เช่น http://<moph-erp-host>:30012)' };
  }

  let parsed;
  try {
    parsed = new URL(baseUrl.trim());
  } catch {
    return { valid: false, error: 'รูปแบบ API Base URL ไม่ถูกต้อง (ต้องขึ้นต้นด้วย http:// หรือ https://)' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'รองรับเฉพาะโปรโตคอล http:// หรือ https:// เท่านั้น' };
  }

  if (isBlockedMetadataHost(parsed.hostname)) {
    return { valid: false, error: 'ไม่อนุญาตให้กำหนดปลายทางไปยัง Link-Local / Cloud Metadata Host' };
  }

  if (!isAllowedByHostAllowlist(parsed.hostname)) {
    return { valid: false, error: `Host "${parsed.hostname}" ไม่อยู่ในรายการ MOPH_ERP_ALLOWED_HOSTS ที่อนุญาต` };
  }

  const cleanBaseUrl = baseUrl.trim().replace(/\/+$/, '');
  const cleanPath =
    typeof pathTemplate === 'string' && pathTemplate.trim()
      ? pathTemplate.trim()
      : '/auto-submit/date/{date}';

  if (!cleanPath.startsWith('/')) {
    return { valid: false, error: 'Endpoint Path ต้องขึ้นต้นด้วยเครื่องหมาย / (เช่น /auto-submit/date/{date})' };
  }

  const numericTimeout = Number(timeoutMs || 60000);
  if (!Number.isFinite(numericTimeout) || numericTimeout < 1000 || numericTimeout > 300000) {
    return { valid: false, error: 'Timeout ต้องอยู่ระหว่าง 1,000 - 300,000 ms' };
  }

  return {
    valid: true,
    data: {
      baseUrl: cleanBaseUrl,
      pathTemplate: cleanPath,
      timeoutMs: Math.round(numericTimeout)
    }
  };
}

function getMophConfig() {
  return loadMophConfig();
}

function updateMophConfig(input) {
  const check = validateMophConfigInput(input || {});
  if (!check.valid) {
    const err = new Error(check.error);
    err.statusCode = 400;
    throw err;
  }
  return saveMophConfig(check.data);
}

function restoreDefaultMophConfig() {
  return resetMophConfig();
}

function buildTargetUrl(dateStr, cfg = null) {
  const active = cfg || loadMophConfig();
  const resolvedPath = active.pathTemplate.replace(/\{(?:date|YYYY-MM-DD)\}/g, dateStr);
  return `${active.baseUrl}${resolvedPath}`;
}

function extractUpstreamError(responseBody, httpStatus) {
  if (responseBody && typeof responseBody === 'object') {
    const msg =
      responseBody.error ||
      responseBody.message ||
      responseBody.detail ||
      responseBody.msg ||
      (typeof responseBody.data === 'string' ? responseBody.data : null);
    if (msg) return String(msg);
  }
  if (typeof responseBody === 'string' && responseBody.trim()) {
    return responseBody.trim().slice(0, 300);
  }
  return httpStatus ? `HTTP ${httpStatus}` : 'ไม่สามารถเชื่อมต่อ Service ปลายทางได้';
}

function diagnoseMophError(errorText) {
  const txt = String(errorText || '');
  if (!txt) return null;
  if (/nrefer|get token|no token|token|unauthorized/i.test(txt)) {
    return 'ไม่ได้รับ Token จาก MOPH nrefer service — กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต/VPN, สิทธิ์ Token/Secret หรือสถานะระบบ MOPH nrefer บนเครื่อง Auto-Submit';
  }
  if (/chunk\s+\d+|cannot read properties of null/i.test(txt)) {
    return 'API ปลายทาง MOPH-ERP ส่งกลับ Error ระหว่างส่งข้อมูลบาง chunk — กรุณาตรวจสอบแถวซ้ำ/ข้อมูลผิดรูปแบบใน visit_timestamp หรือสถานะระบบปลายทาง';
  }
  if (/econnrefused|etimedout|หมดเวลา|fetch failed/i.test(txt)) {
    return 'ไม่สามารถเชื่อมต่อเครื่อง Auto-Submit Service ได้ — กรุณาตรวจสอบว่า Service ปลายทางทำงานอยู่และพอร์ตเปิดรับการเชื่อมต่อ';
  }
  return null;
}

async function submitToMophErp(dateStr) {
  const cfg = loadMophConfig();
  const targetUrl = buildTargetUrl(dateStr, cfg);
  let recordCount = null;
  let anomalyCount = null;

  logger.info('MOPH-SUBMIT', 'START', {
    date: dateStr,
    method: 'POST',
    url: targetUrl
  });

  try {
    if (loadExtractConfig().autoDeleteAnomalies) {
      const cleanup = await purgeAnomalyRecords(dateStr);
      if (cleanup.deletedRows > 0) {
        logger.warn('MOPH-SUBMIT', 'AUTO_CLEANED_ANOMALIES', {
          date: dateStr,
          deleted: cleanup.deletedRows
        });
      }
    }
  } catch (cleanErr) {
    logger.error('MOPH-SUBMIT', 'AUTO_CLEAN_FAILED', {
      date: dateStr,
      error: cleanErr.message
    });
  }

  try {
    const summary = await getDashboardSummary(dateStr);
    recordCount = summary.overall.total_rows;
    anomalyCount = summary.overall.anomaly_count;
  } catch {
    // Allow submission even if summary lookup fails
  }

  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg.timeoutMs);

  logger.info('MOPH-SUBMIT', 'SENDING', {
    date: dateStr,
    rows: recordCount,
    anomalies: anomalyCount,
    timeoutMs: cfg.timeoutMs
  });

  let httpStatus = 0;
  let ok = false;
  let responseBody = '';
  let errorMessage = null;

  try {
    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json, text/plain, */*'
      },
      redirect: 'manual',
      signal: controller.signal
    });

    httpStatus = response.status;
    ok = response.ok;
    const rawText = await response.text();
    try {
      responseBody = JSON.parse(rawText);
    } catch {
      responseBody = rawText;
    }
    if (!ok || (responseBody && typeof responseBody === 'object' && responseBody.success === false)) {
      ok = false;
      errorMessage = extractUpstreamError(responseBody, httpStatus);
    }
  } catch (err) {
    errorMessage = err.name === 'AbortError'
      ? `หมดเวลาการเชื่อมต่อ (${cfg.timeoutMs} ms)`
      : err.message;
    responseBody = { error: errorMessage };
  } finally {
    clearTimeout(timeout);
  }

  const errorHint = ok ? null : diagnoseMophError(errorMessage);
  const durationMs = Date.now() - started;
  if (ok) {
    logger.info('MOPH-SUBMIT', 'OK', {
      date: dateStr,
      status: httpStatus,
      durationMs,
      response: responseBody
    });
  } else {
    logger.error('MOPH-SUBMIT', 'FAILED', {
      date: dateStr,
      status: httpStatus,
      durationMs,
      error: errorMessage || `HTTP ${httpStatus}`,
      hint: errorHint || undefined,
      response: responseBody
    });
  }

  const entry = {
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    date: dateStr,
    targetUrl,
    httpStatus,
    ok,
    durationMs,
    recordCount,
    anomalyCount,
    errorMessage,
    errorHint,
    responseBody,
    submittedAt: new Date().toISOString()
  };

  appendSubmitHistory(entry);
  return entry;
}

async function submitDateRangeToMophErp(startDate, endDate) {
  const expanded = expandDateRange(startDate, endDate);
  if (!expanded.valid) {
    const err = new Error(expanded.error);
    err.statusCode = 400;
    throw err;
  }

  const started = Date.now();
  let successCount = 0;
  let failedCount = 0;
  const results = [];

  logger.info('MOPH-SUBMIT-RANGE', 'START', {
    startDate,
    endDate,
    days: expanded.dates.length
  });

  for (let i = 0; i < expanded.dates.length; i++) {
    const dateStr = expanded.dates[i];
    const entry = await submitToMophErp(dateStr);
    if (entry.ok) {
      successCount += 1;
    } else {
      failedCount += 1;
    }
    results.push(entry);

    logger.info('MOPH-SUBMIT-RANGE', 'DAY_DONE', {
      progress: `${i + 1}/${expanded.dates.length}`,
      date: dateStr,
      status: entry.httpStatus,
      ok: entry.ok,
      durationMs: entry.durationMs
    });
  }

  const durationMs = Date.now() - started;
  const doneLog = failedCount > 0 ? logger.warn : logger.info;
  doneLog('MOPH-SUBMIT-RANGE', 'DONE', {
    startDate,
    endDate,
    days: expanded.dates.length,
    successCount,
    failedCount,
    durationMs
  });

  return {
    startDate,
    endDate,
    totalDays: expanded.dates.length,
    successCount,
    failedCount,
    durationMs,
    results
  };
}

function getHistory() {
  const cfg = loadMophConfig();
  return {
    baseUrl: cfg.baseUrl,
    pathTemplate: cfg.pathTemplate,
    timeoutMs: cfg.timeoutMs,
    history: loadSubmitHistory()
  };
}

module.exports = {
  getMophConfig,
  updateMophConfig,
  restoreDefaultMophConfig,
  buildTargetUrl,
  submitToMophErp,
  submitDateRangeToMophErp,
  getHistory
};

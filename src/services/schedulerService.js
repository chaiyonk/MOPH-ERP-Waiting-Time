const crypto = require('crypto');
const {
  loadSchedulerConfig,
  saveSchedulerConfig,
  loadSchedulerHistory,
  appendSchedulerHistory
} = require('../config/store');
const { extractAll } = require('./extractService');
const { submitToMophErp } = require('./mophService');
const { getTodayBangkok, isValidDate } = require('../utils/validators');
const logger = require('../utils/logger');

const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TICK_INTERVAL_MS = 15000;

let pollTimer = null;
let isRunning = false;
let currentStep = 'IDLE'; // IDLE | EXTRACTING | SUBMITTING
let currentRunStartedAt = null;
let currentRunDate = null;
let currentRunTrigger = null;
let lastTriggeredSlotKey = null;

function getBangkokDateTimeParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now);

  const get = (type) => parts.find((p) => p.type === type)?.value || '00';
  const dateStr = `${get('year')}-${get('month')}-${get('day')}`;
  const hhmm = `${get('hour')}:${get('minute')}`;
  return { dateStr, hhmm };
}

function validateAndNormalizeTimes(times) {
  if (!Array.isArray(times)) {
    return { valid: false, error: 'กรุณาระบุรายการเวลาในรูปแบบ Array เช่น ["12:00", "23:00"]' };
  }
  const cleaned = [];
  for (const raw of times) {
    const t = String(raw || '').trim();
    if (!t) continue;
    if (!TIME_REGEX.test(t)) {
      return { valid: false, error: `รูปแบบเวลา "${t}" ไม่ถูกต้อง ต้องเป็น HH:mm (00:00 - 23:59)` };
    }
    if (!cleaned.includes(t)) {
      cleaned.push(t);
    }
  }
  if (cleaned.length === 0) {
    return { valid: false, error: 'กรุณาระบุเวลาทำงานอย่างน้อย 1 รอบ (เช่น 12:00)' };
  }
  if (cleaned.length > 6) {
    return { valid: false, error: 'กำหนดเวลาทำงานได้สูงสุด 6 รอบต่อวัน' };
  }
  cleaned.sort();
  return { valid: true, times: cleaned };
}

function computeNextRun(config, now = new Date()) {
  if (!config.enabled || !Array.isArray(config.times) || config.times.length === 0) {
    return null;
  }
  const { dateStr, hhmm } = getBangkokDateTimeParts(now);
  const sorted = [...config.times].sort();

  for (const slot of sorted) {
    const slotKey = `${dateStr} ${slot}`;
    if (slot > hhmm || (slot === hhmm && lastTriggeredSlotKey !== slotKey)) {
      return { date: dateStr, time: slot, label: `วันนี้ ${slot} น.` };
    }
  }

  // Next day first slot
  const [y, m, d] = dateStr.split('-').map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1));
  const tomorrowStr = `${tomorrow.getUTCFullYear()}-${String(tomorrow.getUTCMonth() + 1).padStart(2, '0')}-${String(tomorrow.getUTCDate()).padStart(2, '0')}`;
  return { date: tomorrowStr, time: sorted[0], label: `พรุ่งนี้ ${sorted[0]} น.` };
}

async function runPipeline({ dateStr = null, trigger = 'manual', slot = null } = {}) {
  if (isRunning) {
    logger.warn('SCHEDULER', 'SKIPPED', {
      trigger,
      slot,
      reason: 'Pipeline is already running',
      currentStep
    });
    return {
      started: false,
      skipped: true,
      error: `กำลังทำงานอยู่ (${currentStep}) กรุณารอให้รอบปัจจุบันเสร็จก่อน`
    };
  }

  const targetDate = dateStr && isValidDate(dateStr) ? dateStr : getTodayBangkok();
  const config = loadSchedulerConfig();

  isRunning = true;
  currentStep = 'EXTRACTING';
  currentRunStartedAt = new Date().toISOString();
  currentRunDate = targetDate;
  currentRunTrigger = trigger;

  const pipelineStart = Date.now();
  logger.info('SCHEDULER', 'PIPELINE_START', {
    trigger,
    slot: slot || 'now',
    date: targetDate
  });

  let step1 = null;
  let step2 = null;
  let overallOk = false;
  let skippedStep2Reason = null;

  try {
    // ==================== STEP 1: Run All Extract ====================
    logger.info('SCHEDULER', 'STEP_1_START', { action: 'EXTRACT-ALL', date: targetDate });
    try {
      const ex = await extractAll(targetDate);
      step1 = {
        ok: ex.failedCount === 0,
        totalInserted: ex.totalInserted,
        totalUpdated: ex.totalUpdated || 0,
        failedCount: ex.failedCount,
        durationMs: ex.durationMs
      };
      logger.info('SCHEDULER', 'STEP_1_DONE', {
        date: targetDate,
        inserted: ex.totalInserted,
        updated: ex.totalUpdated || 0,
        failed: ex.failedCount,
        durationMs: ex.durationMs
      });
    } catch (err) {
      step1 = {
        ok: false,
        totalInserted: 0,
        totalUpdated: 0,
        failedCount: 5,
        durationMs: Date.now() - pipelineStart,
        error: err.message
      };
      logger.error('SCHEDULER', 'STEP_1_FAILED', {
        date: targetDate,
        error: err.message
      });
    }

    // Decide whether to continue to Step 2
    const allFailed = step1.failedCount >= 5;
    const partialFailedBlocked = !config.continueOnPartialFailure && step1.failedCount > 0;

    if (allFailed) {
      skippedStep2Reason = 'Step 1 ดึงข้อมูลล้มเหลวทุกจุดบริการ จึงข้ามการส่ง MOPH-ERP';
    } else if (partialFailedBlocked) {
      skippedStep2Reason = `Step 1 มีจุดบริการล้มเหลว ${step1.failedCount} รายการ (ตั้งค่าไม่ให้ส่งต่อเมื่อล้มเหลวบางส่วน)`;
    }

    // ==================== STEP 2: Submit MOPH-ERP ====================
    if (skippedStep2Reason) {
      logger.warn('SCHEDULER', 'STEP_2_SKIPPED', {
        date: targetDate,
        reason: skippedStep2Reason
      });
      step2 = {
        ok: false,
        skipped: true,
        reason: skippedStep2Reason,
        httpStatus: 0,
        durationMs: 0
      };
    } else {
      currentStep = 'SUBMITTING';
      logger.info('SCHEDULER', 'STEP_2_START', { action: 'MOPH-SUBMIT', date: targetDate });
      const sub = await submitToMophErp(targetDate);
      step2 = {
        ok: Boolean(sub.ok),
        skipped: false,
        httpStatus: sub.httpStatus || 0,
        durationMs: sub.durationMs || 0,
        targetUrl: sub.targetUrl,
        errorMessage: sub.errorMessage || null
      };
      logger.info('SCHEDULER', 'STEP_2_DONE', {
        date: targetDate,
        ok: step2.ok,
        status: step2.httpStatus,
        durationMs: step2.durationMs
      });
    }

    overallOk = Boolean(!skippedStep2Reason && step2?.ok);
  } catch (err) {
    logger.error('SCHEDULER', 'PIPELINE_ERROR', {
      date: targetDate,
      error: err.message
    });
    if (!step2) {
      step2 = { ok: false, skipped: false, httpStatus: 0, durationMs: 0, errorMessage: err.message };
    }
  } finally {
    const totalDurationMs = Date.now() - pipelineStart;
    const entry = {
      id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      trigger,
      slot: slot || 'manual',
      date: targetDate,
      ok: overallOk,
      step1,
      step2,
      totalDurationMs,
      startedAt: currentRunStartedAt,
      finishedAt: new Date().toISOString()
    };

    appendSchedulerHistory(entry);

    const logFn = overallOk ? logger.info : logger.warn;
    logFn('SCHEDULER', 'PIPELINE_DONE', {
      trigger,
      date: targetDate,
      ok: overallOk,
      totalDurationMs
    });

    isRunning = false;
    currentStep = 'IDLE';
    currentRunStartedAt = null;
    currentRunDate = null;
    currentRunTrigger = null;
  }

  return { started: true, ok: overallOk };
}

function tickScheduler() {
  const config = loadSchedulerConfig();
  if (!config.enabled) return;

  const { dateStr, hhmm } = getBangkokDateTimeParts();
  if (!config.times.includes(hhmm)) return;

  const slotKey = `${dateStr} ${hhmm}`;
  if (lastTriggeredSlotKey === slotKey) return;

  lastTriggeredSlotKey = slotKey;
  logger.info('SCHEDULER', 'TRIGGER', { slot: hhmm, date: dateStr });

  // Run asynchronously in background
  runPipeline({ dateStr, trigger: 'schedule', slot: hhmm }).catch((err) => {
    logger.error('SCHEDULER', 'UNHANDLED_ERROR', { error: err.message });
  });
}

function startScheduler() {
  if (pollTimer) return;
  const config = loadSchedulerConfig();
  pollTimer = setInterval(tickScheduler, TICK_INTERVAL_MS);
  if (pollTimer.unref) pollTimer.unref();

  logger.info('SCHEDULER', 'INIT', {
    enabled: config.enabled,
    times: config.times.join(','),
    timezone: 'Asia/Bangkok'
  });
}

function stopScheduler() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function getSchedulerStatus() {
  const config = loadSchedulerConfig();
  const history = loadSchedulerHistory();
  return {
    config,
    runtime: {
      isRunning,
      currentStep,
      currentRunStartedAt,
      currentRunDate,
      currentRunTrigger,
      nextRun: computeNextRun(config),
      serverTimeBangkok: getBangkokDateTimeParts()
    },
    history
  };
}

function updateSchedulerConfig(input) {
  const current = loadSchedulerConfig();
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : current.enabled;
  const continueOnPartialFailure =
    typeof input.continueOnPartialFailure === 'boolean'
      ? input.continueOnPartialFailure
      : current.continueOnPartialFailure;

  let times = current.times;
  if (input.times !== undefined) {
    const check = validateAndNormalizeTimes(input.times);
    if (!check.valid) {
      const err = new Error(check.error);
      err.statusCode = 400;
      throw err;
    }
    times = check.times;
  }

  const saved = saveSchedulerConfig({
    enabled,
    times,
    continueOnPartialFailure
  });

  logger.info('SCHEDULER', 'CONFIG_UPDATED', {
    enabled: saved.enabled,
    times: saved.times.join(','),
    continueOnPartialFailure: saved.continueOnPartialFailure
  });

  return getSchedulerStatus();
}

function triggerRunNow(dateStr = null) {
  if (isRunning) {
    const err = new Error(`ระบบกำลังรัน Pipeline อยู่ (${currentStep}) กรุณารอให้เสร็จก่อน`);
    err.statusCode = 409;
    throw err;
  }
  const targetDate = dateStr && isValidDate(dateStr) ? dateStr : getTodayBangkok();
  // Fire asynchronously and return immediately so UI can poll live CLI logs & status
  setImmediate(() => {
    runPipeline({ dateStr: targetDate, trigger: 'manual', slot: 'run-now' }).catch((err) => {
      logger.error('SCHEDULER', 'RUN_NOW_ERROR', { error: err.message });
    });
  });
  return {
    started: true,
    date: targetDate,
    message: `เริ่มรัน Pipeline (Step 1: Run All → Step 2: ส่ง MOPH-ERP) สำหรับวันที่ ${targetDate} แล้ว`
  };
}

module.exports = {
  validateAndNormalizeTimes,
  startScheduler,
  stopScheduler,
  getSchedulerStatus,
  updateSchedulerConfig,
  triggerRunNow,
  runPipeline
};

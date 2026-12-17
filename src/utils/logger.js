const MAX_BUFFER = 200;
const logBuffer = [];

function formatBangkokTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);

  const get = (type) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function serializeMeta(meta) {
  if (!meta || typeof meta !== 'object') return '';
  return Object.entries(meta)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => {
      if (v === null) return `${k}=null`;
      const str = typeof v === 'string' ? v : JSON.stringify(v);
      const compact = str.length > 300 ? `${str.slice(0, 300)}...` : str;
      return /\s/.test(compact) ? `${k}="${compact.replace(/"/g, '\\"')}"` : `${k}=${compact}`;
    })
    .join(' ');
}

function writeLog(level, tag, message, meta = null) {
  const ts = formatBangkokTimestamp();
  const metaStr = serializeMeta(meta);
  const line = `[${ts}] [${level}] [${tag}] ${message}${metaStr ? ` ${metaStr}` : ''}`;

  logBuffer.push({ ts, level, tag, line });
  if (logBuffer.length > MAX_BUFFER) {
    logBuffer.shift();
  }

  if (level === 'ERROR') {
    console.error(line);
  } else if (level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }

  return line;
}

function getRecentLogs(tagFilter = null, limit = 100) {
  const safeLimit = Math.max(1, Math.min(MAX_BUFFER, Number(limit) || 100));
  const filtered = tagFilter
    ? logBuffer.filter((entry) => entry.tag === tagFilter || entry.tag.startsWith(tagFilter))
    : logBuffer;
  return filtered.slice(-safeLimit);
}

function clearLogs(tagFilter = null) {
  if (!tagFilter) {
    const count = logBuffer.length;
    logBuffer.length = 0;
    return count;
  }
  const before = logBuffer.length;
  for (let i = logBuffer.length - 1; i >= 0; i--) {
    const tag = logBuffer[i].tag;
    if (tag === tagFilter || tag.startsWith(tagFilter)) {
      logBuffer.splice(i, 1);
    }
  }
  return before - logBuffer.length;
}

module.exports = {
  info: (tag, message, meta) => writeLog('INFO', tag, message, meta),
  warn: (tag, message, meta) => writeLog('WARN', tag, message, meta),
  error: (tag, message, meta) => writeLog('ERROR', tag, message, meta),
  getRecentLogs,
  clearLogs
};

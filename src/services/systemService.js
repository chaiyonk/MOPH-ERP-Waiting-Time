const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config/store');
const logger = require('../utils/logger');
const pkg = require('../../package.json');

const UPDATE_REQUEST_FILE = path.join(DATA_DIR, '.update-request');
const UPDATE_STATUS_FILE = path.join(DATA_DIR, 'update-status.json');
const GITHUB_REPO = (process.env.GITHUB_REPO || 'chaiyonk/MOPH-ERP-Waiting-Time').trim();
const GITHUB_BRANCH = (process.env.GITHUB_BRANCH || 'main').trim();

function isWebUpdaterEnabled() {
  return String(process.env.ENABLE_WEB_UPDATER || '').trim().toLowerCase() === 'true';
}

function readUpdateStatus() {
  try {
    if (!fs.existsSync(UPDATE_STATUS_FILE)) return null;
    return JSON.parse(fs.readFileSync(UPDATE_STATUS_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function writeUpdateStatus(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${UPDATE_STATUS_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o644 });
  fs.renameSync(tmpPath, UPDATE_STATUS_FILE);
}

async function fetchLatestGithubCommit() {
  const url = `https://api.github.com/repos/${GITHUB_REPO}/commits/${encodeURIComponent(GITHUB_BRANCH)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'moph-erp-waiting-time-dashboard'
      },
      signal: controller.signal
    });
    if (!res.ok) {
      return { reachable: false, error: `GitHub API HTTP ${res.status}` };
    }
    const json = await res.json();
    return {
      reachable: true,
      sha: String(json.sha || '').slice(0, 7),
      fullSha: json.sha || null,
      message: String(json.commit?.message || '').split('\n')[0],
      date: json.commit?.committer?.date || json.commit?.author?.date || null,
      url: json.html_url || `https://github.com/${GITHUB_REPO}`
    };
  } catch (err) {
    return {
      reachable: false,
      error: err.name === 'AbortError' ? 'เชื่อมต่อ GitHub หมดเวลา' : err.message
    };
  } finally {
    clearTimeout(timer);
  }
}

async function getSystemVersion({ checkRemote = true } = {}) {
  const status = readUpdateStatus();
  const pendingRequest = fs.existsSync(UPDATE_REQUEST_FILE);
  const currentSha = status?.currentSha || process.env.APP_GIT_SHA || null;

  const remote = checkRemote ? await fetchLatestGithubCommit() : null;
  const hasUpdate = Boolean(
    remote?.reachable &&
    remote.sha &&
    currentSha &&
    remote.sha !== currentSha
  );

  return {
    appVersion: pkg.version,
    repo: GITHUB_REPO,
    branch: GITHUB_BRANCH,
    currentSha,
    remote,
    hasUpdate,
    webUpdaterEnabled: isWebUpdaterEnabled(),
    pendingRequest,
    lastUpdate: status
  };
}

function requestSystemUpdate() {
  if (!isWebUpdaterEnabled()) {
    const err = new Error(
      'ยังไม่เปิดใช้งาน Web Updater — กรุณาตั้ง ENABLE_WEB_UPDATER=true ในไฟล์ .env และติดตั้ง scripts/host-updater.sh บนเครื่อง Host'
    );
    err.statusCode = 403;
    throw err;
  }

  const currentStatus = readUpdateStatus();
  const alreadyPending = fs.existsSync(UPDATE_REQUEST_FILE);
  const isRecentlyRunning =
    currentStatus?.status === 'RUNNING' &&
    currentStatus?.updatedAt &&
    Date.now() - new Date(currentStatus.updatedAt).getTime() < 5 * 60 * 1000;

  if (alreadyPending || isRecentlyRunning) {
    const err = new Error('มีคำสั่งอัปเดตกำลังรอหรือกำลังทำงานอยู่แล้ว กรุณารอสักครู่');
    err.statusCode = 409;
    throw err;
  }

  const nowIso = new Date().toISOString();
  const requestPayload = {
    requestedAt: nowIso,
    repo: GITHUB_REPO,
    branch: GITHUB_BRANCH
  };

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(UPDATE_REQUEST_FILE, JSON.stringify(requestPayload, null, 2), {
    encoding: 'utf8',
    mode: 0o644
  });

  const statusObj = {
    status: 'QUEUED',
    requestedAt: nowIso,
    updatedAt: nowIso,
    currentSha: currentStatus?.currentSha || process.env.APP_GIT_SHA || null,
    message: 'ส่งคำสั่งอัปเดตแล้ว กำลังรอ Host Watcher ดำเนินการ git pull && docker compose up -d --build...'
  };
  writeUpdateStatus(statusObj);

  logger.info('SYSTEM', 'UPDATE_REQUESTED', { repo: GITHUB_REPO, branch: GITHUB_BRANCH });
  return statusObj;
}

module.exports = {
  getSystemVersion,
  requestSystemUpdate
};

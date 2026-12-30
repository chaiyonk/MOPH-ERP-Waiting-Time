const STAGE_ORDER = ['SCR', 'PE', 'LAB', 'XRAY', 'DRUG'];
const SUPPORTS_NATIVE_SWITCH = 'switch' in HTMLInputElement.prototype;
const COLLATIONS_BY_CHARSET = {
  utf8mb4: ['utf8mb4_general_ci', 'utf8mb4_unicode_ci', 'utf8mb4_thai_520_w2', 'utf8mb4_bin'],
  utf8: ['utf8_general_ci', 'utf8_unicode_ci', 'utf8_thai_520_w2', 'utf8_bin'],
  tis620: ['tis620_thai_ci', 'tis620_bin'],
  latin1: ['latin1_swedish_ci', 'latin1_general_ci', 'latin1_bin']
};

const state = {
  date: '',
  startDate: '',
  endDate: '',
  today: '',
  authEnabled: false,
  userRole: 'user',
  currentUsername: '',
  mophBaseUrl: 'http://127.0.0.1:30012',
  mophPathTemplate: '/auto-submit/date/{date}',
  mophTimeoutMs: 60000,
  summary: null,
  queries: {},
  activeQueryStage: 'SCR',
  rawPage: 1,
  rawLimit: 50,
  busyStages: new Set(),
  heatmapMode: 'standard', // 'standard' | 'bottleneck'
  heatmapThreshold: 30, // 30 | 60 (minutes)
  execSummary: null,
  execHeatmapMode: 'standard',
  execHeatmapThreshold: 30,
  completeScrToDrugOnly: false,
  autoDeleteAnomalies: false,
  selectedAnomalyIds: new Set(),
  clinicList: [],
  activeClinicStage: 'SCR',
  clinicsByStage: {
    SCR: new Set(),
    PE: new Set(),
    LAB: new Set(),
    XRAY: new Set(),
    DRUG: new Set()
  },
  clinicsLoaded: false,
  clinicFilterUpdatedAt: null
};

// DOM References
const el = {
  btnToday: document.getElementById('btn-today'),
  rangeStartDate: document.getElementById('range-start-date'),
  rangeEndDate: document.getElementById('range-end-date'),
  rangeDaysBadge: document.getElementById('range-days-badge'),
  schedulerHeaderPill: document.getElementById('scheduler-header-pill'),
  schedulerHeaderText: document.getElementById('scheduler-header-text'),
  dbStatusPill: document.getElementById('db-status-pill'),
  dbStatusText: document.getElementById('db-status-text'),
  btnOpenUpdater: document.getElementById('btn-open-updater'),
  updateAvailableDot: document.getElementById('update-available-dot'),
  updaterDialog: document.getElementById('updater-dialog'),
  btnCloseUpdater: document.getElementById('btn-close-updater'),
  updaterInfoBox: document.getElementById('updater-info-box'),
  updaterCmdText: document.getElementById('updater-cmd-text'),
  btnCopyUpdateCmd: document.getElementById('btn-copy-update-cmd'),
  updaterStatusAlert: document.getElementById('updater-status-alert'),
  btnCheckVersion: document.getElementById('btn-check-version'),
  btnTriggerUpdate: document.getElementById('btn-trigger-update'),
  btnLogout: document.getElementById('btn-logout'),
  logoutBtnText: document.getElementById('logout-btn-text'),

  loginView: document.getElementById('login-view'),
  executiveView: document.getElementById('executive-view'),
  btnOpenExecutive: document.getElementById('btn-open-executive'),
  btnExecBackLogin: document.getElementById('btn-exec-back-login'),
  btnExecRefresh: document.getElementById('btn-exec-refresh'),
  btnExecSearch: document.getElementById('btn-exec-search'),
  btnExecToday: document.getElementById('btn-exec-today'),
  execStartDate: document.getElementById('exec-start-date'),
  execEndDate: document.getElementById('exec-end-date'),
  execRangeBadge: document.getElementById('exec-range-badge'),
  execUpdatedLabel: document.getElementById('exec-updated-label'),
  execKpiVn: document.getElementById('exec-kpi-vn'),
  execKpiRows: document.getElementById('exec-kpi-rows'),
  execKpiAvg: document.getElementById('exec-kpi-avg'),
  execKpiMinMax: document.getElementById('exec-kpi-minmax'),
  execKpiAnomaly: document.getElementById('exec-kpi-anomaly'),
  execKpiAnomalyDetail: document.getElementById('exec-kpi-anomaly-detail'),
  execChartStage: document.getElementById('exec-chart-stage'),
  execChartClinic: document.getElementById('exec-chart-clinic'),
  execHeatmapStageFilter: document.getElementById('exec-heatmap-stage-filter'),
  execHeatmapDesc: document.getElementById('exec-heatmap-desc'),
  btnExecHmStandard: document.getElementById('btn-exec-hm-standard'),
  btnExecHmBottleneck: document.getElementById('btn-exec-hm-bottleneck'),
  execHmThresholdGroup: document.getElementById('exec-hm-threshold-group'),
  btnExecHmTh30: document.getElementById('btn-exec-hm-th30'),
  btnExecHmTh60: document.getElementById('btn-exec-hm-th60'),
  execHmPeakHourLabel: document.getElementById('exec-hm-peak-hour-label'),
  execHmPeakClinicLabel: document.getElementById('exec-hm-peak-clinic-label'),
  execHmPeakCellLabel: document.getElementById('exec-hm-peak-cell-label'),
  execHmPeakHour: document.getElementById('exec-hm-peak-hour'),
  execHmPeakClinic: document.getElementById('exec-hm-peak-clinic'),
  execHmPeakCell: document.getElementById('exec-hm-peak-cell'),
  execHeatmapLegend: document.getElementById('exec-heatmap-legend'),
  execHmLegendLabel: document.getElementById('exec-hm-legend-label'),
  execHmLegChipMax: document.getElementById('exec-hm-leg-chip-max'),
  execHmTotalCol: document.getElementById('exec-hm-total-col'),
  execHmAvgCol: document.getElementById('exec-hm-avg-col'),
  execClinicHeatmapTable: document.getElementById('exec-clinic-heatmap-table'),
  execClinicHeatmapTbody: document.getElementById('exec-clinic-heatmap-tbody'),
  execClinicHeatmapTfoot: document.getElementById('exec-clinic-heatmap-tfoot'),
  clearAllLogBtns: Array.from(document.querySelectorAll('.btn-clear-all-logs')),
  appShell: document.getElementById('app-shell'),
  defaultPasswordBanner: document.getElementById('default-password-banner'),
  loginForm: document.getElementById('login-form'),
  loginUsername: document.getElementById('login-username'),
  loginPassword: document.getElementById('login-password'),
  btnTogglePassword: document.getElementById('btn-toggle-password'),
  loginError: document.getElementById('login-error'),
  btnLoginSubmit: document.getElementById('btn-login-submit'),

  mainTabs: Array.from(document.querySelectorAll('.main-tab')),
  headerNavBtns: Array.from(document.querySelectorAll('.header-nav-btn')),
  tabPanels: Array.from(document.querySelectorAll('.tab-panel')),
  btnNavSubmit: document.getElementById('btn-nav-submit'),
  tabUsers: document.getElementById('btn-nav-users'),
  userCreateForm: document.getElementById('user-create-form'),
  newUserUsername: document.getElementById('new-user-username'),
  newUserDisplay: document.getElementById('new-user-display'),
  newUserPassword: document.getElementById('new-user-password'),
  newUserRole: document.getElementById('new-user-role'),
  btnCreateUser: document.getElementById('btn-create-user'),
  btnRefreshUsers: document.getElementById('btn-refresh-users'),
  usersTbody: document.getElementById('users-tbody'),
  resetPwDialog: document.getElementById('reset-pw-dialog'),
  resetPwForm: document.getElementById('reset-pw-form'),
  resetPwDesc: document.getElementById('reset-pw-desc'),
  resetPwInput: document.getElementById('reset-pw-input'),
  btnCancelResetPw: document.getElementById('btn-cancel-reset-pw'),
  btnConfirmResetPw: document.getElementById('btn-confirm-reset-pw'),

  stageSwitchesGrid: document.getElementById('stage-switches-grid'),
  extractCompleteBar: document.getElementById('extract-complete-bar'),
  switchCompleteScrDrug: document.getElementById('switch-complete-scr-drug'),
  badgeCompleteScrDrug: document.getElementById('badge-complete-scr-drug'),
  autoDeleteAnomalyBar: document.getElementById('auto-delete-anomaly-bar'),
  switchAutoDeleteAnomalies: document.getElementById('switch-auto-delete-anomalies'),
  badgeAutoDeleteAnomalies: document.getElementById('badge-auto-delete-anomalies'),
  btnRefreshDashboard: document.getElementById('btn-refresh-dashboard'),
  rangeStageSelect: document.getElementById('range-stage-select'),
  btnExtractRange: document.getElementById('btn-extract-range'),
  extractCliLog: document.getElementById('extract-cli-log'),
  btnRefreshExtractLogs: document.getElementById('btn-refresh-extract-logs'),

  kpiDistinctVn: document.getElementById('kpi-distinct-vn'),
  kpiTotalRows: document.getElementById('kpi-total-rows'),
  kpiAvgWait: document.getElementById('kpi-avg-wait'),
  kpiMinMaxWait: document.getElementById('kpi-minmax-wait'),
  kpiAnomalyCard: document.getElementById('kpi-anomaly-card'),
  kpiAnomalyCount: document.getElementById('kpi-anomaly-count'),
  kpiAnomalyDetail: document.getElementById('kpi-anomaly-detail'),

  chartStage: document.getElementById('chart-stage'),
  chartClinic: document.getElementById('chart-clinic'),

  heatmapStageFilter: document.getElementById('heatmap-stage-filter'),
  heatmapModeDesc: document.getElementById('heatmap-mode-desc'),
  btnHmModeStandard: document.getElementById('btn-hm-mode-standard'),
  btnHmModeBottleneck: document.getElementById('btn-hm-mode-bottleneck'),
  hmThresholdGroup: document.getElementById('hm-threshold-group'),
  btnHmTh30: document.getElementById('btn-hm-th-30'),
  btnHmTh60: document.getElementById('btn-hm-th-60'),
  hmPeakHourLabel: document.getElementById('hm-peak-hour-label'),
  hmPeakClinicLabel: document.getElementById('hm-peak-clinic-label'),
  hmPeakCellLabel: document.getElementById('hm-peak-cell-label'),
  hmPeakHour: document.getElementById('hm-peak-hour'),
  hmPeakClinic: document.getElementById('hm-peak-clinic'),
  hmPeakCell: document.getElementById('hm-peak-cell'),
  heatmapLegend: document.getElementById('heatmap-legend'),
  hmLegendLabel: document.getElementById('hm-legend-label'),
  hmLegChipMax: document.getElementById('hm-leg-chip-max'),
  clinicHeatmapTable: document.getElementById('clinic-heatmap-table'),
  hmTotalColHeader: document.getElementById('hm-total-col-header'),
  hmAvgColHeader: document.getElementById('hm-avg-col-header'),
  clinicHeatmapTbody: document.getElementById('clinic-heatmap-tbody'),
  clinicHeatmapTfoot: document.getElementById('clinic-heatmap-tfoot'),

  filterStage: document.getElementById('filter-stage'),
  filterClinic: document.getElementById('filter-clinic'),
  filterAnomaly: document.getElementById('filter-anomaly'),
  filterSearch: document.getElementById('filter-search'),
  btnDeleteSelectedAnomalies: document.getElementById('btn-delete-selected-anomalies'),
  rawSelectAllAnomalies: document.getElementById('raw-select-all-anomalies'),
  rawDataTbody: document.getElementById('raw-data-tbody'),
  rawPaginationInfo: document.getElementById('raw-pagination-info'),
  btnPrevPage: document.getElementById('btn-prev-page'),
  btnNextPage: document.getElementById('btn-next-page'),

  subtabBtns: Array.from(document.querySelectorAll('.subtab-btn')),
  queryCustomBadge: document.getElementById('query-custom-badge'),
  queryStageDesc: document.getElementById('query-stage-desc'),
  queryUpdatedAt: document.getElementById('query-updated-at'),
  queryDateRangeStatus: document.getElementById('query-date-range-status'),
  queryActiveRangeText: document.getElementById('query-active-range-text'),
  querySqlEditorView: document.getElementById('query-sql-editor-view'),
  queryClinicFilterView: document.getElementById('query-clinic-filter-view'),
  queryPreviewCard: document.getElementById('query-preview-card'),
  clinicStagePills: Array.from(document.querySelectorAll('.clinic-stage-pill')),
  clinicFilterSearch: document.getElementById('clinic-filter-search'),
  clinicFilterUpdatedAt: document.getElementById('clinic-filter-updated-at'),
  clinicFilterError: document.getElementById('clinic-filter-error'),
  clinicPickerGrid: document.getElementById('clinic-picker-grid'),
  btnClinicSelectVisible: document.getElementById('btn-clinic-select-visible'),
  btnClinicClearAll: document.getElementById('btn-clinic-clear-all'),
  btnClinicCopyOpd: document.getElementById('btn-clinic-copy-opd'),
  btnClinicReload: document.getElementById('btn-clinic-reload'),
  btnClinicSave: document.getElementById('btn-clinic-save'),
  sqlEditor: document.getElementById('sql-editor-textarea'),
  sqlLineNumbers: document.getElementById('sql-line-numbers'),
  btnFormatSql: document.getElementById('btn-format-sql'),
  btnPreviewSql: document.getElementById('btn-preview-sql'),
  btnSaveSql: document.getElementById('btn-save-sql'),
  btnResetSql: document.getElementById('btn-reset-sql'),
  previewMeta: document.getElementById('preview-meta'),
  previewError: document.getElementById('preview-error'),
  previewThead: document.getElementById('preview-thead'),
  previewTbody: document.getElementById('preview-tbody'),

  dbConfigForm: document.getElementById('db-config-form'),
  dbHost: document.getElementById('db-host'),
  dbPort: document.getElementById('db-port'),
  dbDatabase: document.getElementById('db-database'),
  dbUser: document.getElementById('db-user'),
  dbPassword: document.getElementById('db-password'),
  dbCharset: document.getElementById('db-charset'),
  dbCollation: document.getElementById('db-collation'),
  dbPoolLimit: document.getElementById('db-pool-limit'),
  dbTimeout: document.getElementById('db-timeout'),
  dbPasswordBadge: document.getElementById('db-password-badge'),
  dbUpdatedAt: document.getElementById('db-updated-at'),
  btnTestDb: document.getElementById('btn-test-db'),
  btnSaveDb: document.getElementById('btn-save-db'),
  dbTestResult: document.getElementById('db-test-result'),

  schedulerCard: document.getElementById('scheduler-card'),
  schedulerStatusBadge: document.getElementById('scheduler-status-badge'),
  schedulerEnabledSwitch: document.getElementById('scheduler-enabled-switch'),
  schedulerConfigForm: document.getElementById('scheduler-config-form'),
  schedulerTime1: document.getElementById('scheduler-time-1'),
  schedulerTime2: document.getElementById('scheduler-time-2'),
  schedulerContinuePartial: document.getElementById('scheduler-continue-partial'),
  btnSaveScheduler: document.getElementById('btn-save-scheduler'),
  btnRunPipelineNow: document.getElementById('btn-run-pipeline-now'),
  schedulerNextRun: document.getElementById('scheduler-next-run'),
  schedulerCliLog: document.getElementById('scheduler-cli-log'),
  btnRefreshSchedulerLogs: document.getElementById('btn-refresh-scheduler-logs'),
  btnRefreshScheduler: document.getElementById('btn-refresh-scheduler'),
  schedulerHistoryTbody: document.getElementById('scheduler-history-tbody'),

  mophConfigForm: document.getElementById('moph-config-form'),
  mophBaseUrlInput: document.getElementById('moph-base-url'),
  mophPathTemplateInput: document.getElementById('moph-path-template'),
  mophTimeoutInput: document.getElementById('moph-timeout-ms'),
  mophApiBadge: document.getElementById('moph-api-badge'),
  mophApiUpdatedAt: document.getElementById('moph-api-updated-at'),
  btnSaveMophApi: document.getElementById('btn-save-moph-api'),
  btnResetMophApi: document.getElementById('btn-reset-moph-api'),

  btnSubmitMophRange: document.getElementById('btn-submit-moph-range'),
  submitTargetUrl: document.getElementById('submit-target-url'),
  submitAnomalyWarning: document.getElementById('submit-anomaly-warning'),
  submitStageSummary: document.getElementById('submit-stage-summary'),
  submitErrorBanner: document.getElementById('submit-error-banner'),
  submitLatestResult: document.getElementById('submit-latest-result'),
  submitResStatus: document.getElementById('submit-res-status'),
  submitResDuration: document.getElementById('submit-res-duration'),
  submitResBody: document.getElementById('submit-res-body'),
  btnRefreshHistory: document.getElementById('btn-refresh-history'),
  historyTbody: document.getElementById('history-tbody'),
  btnRefreshDashboardHistory: document.getElementById('btn-refresh-dashboard-history'),
  dashboardHistoryTbody: document.getElementById('dashboard-history-tbody'),
  submitCliLog: document.getElementById('submit-cli-log'),
  btnRefreshSubmitLogs: document.getElementById('btn-refresh-submit-logs'),

  confirmDialog: document.getElementById('confirm-dialog'),
  confirmTitle: document.getElementById('confirm-title'),
  confirmMessage: document.getElementById('confirm-message'),
  toastContainer: document.getElementById('toast-container')
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(n, digits = 0) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '-';
  return Number(n).toLocaleString('th-TH', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

function fmtDateTime(isoOrSql) {
  if (!isoOrSql) return '-';
  const d = new Date(isoOrSql);
  if (Number.isNaN(d.getTime())) return String(isoOrSql);
  return d.toLocaleString('th-TH', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function showToast(message, type = 'info') {
  const node = document.createElement('div');
  node.className = `toast ${type === 'error' ? 'toast-error' : type === 'warning' ? 'toast-warning' : ''}`;
  node.textContent = message;
  el.toastContainer.appendChild(node);
  setTimeout(() => node.remove(), 4500);
}

function confirmAction(title, message) {
  return new Promise((resolve) => {
    el.confirmTitle.textContent = title;
    el.confirmMessage.textContent = message;
    const onClose = () => {
      el.confirmDialog.removeEventListener('close', onClose);
      resolve(el.confirmDialog.returnValue === 'confirm');
    };
    el.confirmDialog.addEventListener('close', onClose);
    el.confirmDialog.showModal();
  });
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = { ok: false, error: `HTTP ${res.status}` };
  }
  if (!res.ok || payload?.ok === false) {
    if (res.status === 401 && payload?.authRequired) {
      openLoginDialog();
    }
    const err = new Error(payload?.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.payload = payload;
    throw err;
  }
  return payload;
}

/* ==================== TABS & HEADER NAV ==================== */
function activatePanelById(targetPanelId, sourceTabBtn = null) {
  el.mainTabs.forEach((btn) => {
    const selected = sourceTabBtn ? btn === sourceTabBtn : btn.dataset.panel === targetPanelId;
    btn.setAttribute('aria-selected', String(selected));
    btn.tabIndex = selected ? 0 : -1;
  });
  el.headerNavBtns.forEach((btn) => {
    const active = btn.dataset.panel === targetPanelId;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  el.tabPanels.forEach((panel) => {
    panel.hidden = panel.id !== targetPanelId;
  });
  if (sourceTabBtn) {
    sourceTabBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  if (targetPanelId === 'panel-queries') {
    updateSqlDateRangeStatus();
  }
  if (targetPanelId === 'panel-submit') {
    loadSchedulerStatus();
    loadMophConfig();
    updateSubmitPreview();
    loadSubmitHistory();
    loadCliLogs('', el.schedulerCliLog, 'ยังไม่มีรายการ Log (รอถึงเวลาตั้งไว้ หรือกดทดสอบรัน Pipeline...)');
  }
  if (targetPanelId === 'panel-users' && state.userRole === 'admin') {
    loadUsers();
  }
}

function activateMainTab(tabBtn) {
  activatePanelById(tabBtn.dataset.panel, tabBtn);
}

el.headerNavBtns.forEach((btn) => {
  btn.addEventListener('click', () => activatePanelById(btn.dataset.panel));
});

el.mainTabs.forEach((tab, idx) => {
  tab.addEventListener('click', () => activateMainTab(tab));
  tab.addEventListener('keydown', (e) => {
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % el.mainTabs.length;
    if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + el.mainTabs.length) % el.mainTabs.length;
    if (e.key === 'Home') nextIdx = 0;
    if (e.key === 'End') nextIdx = el.mainTabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      el.mainTabs[nextIdx].focus();
      activateMainTab(el.mainTabs[nextIdx]);
    }
  });
});

// Sync tab when browser find-in-page reveals a hidden="until-found" panel
el.tabPanels.forEach((panel) => {
  panel.addEventListener('beforematch', () => {
    const matchingTab = el.mainTabs.find((t) => t.dataset.panel === panel.id);
    if (matchingTab) activateMainTab(matchingTab);
  });
});

/* ==================== DB STATUS & CONFIG ==================== */
function populateCollationOptions(charset, selectedCollation = '') {
  const list = COLLATIONS_BY_CHARSET[charset] || COLLATIONS_BY_CHARSET.utf8mb4;
  const options = list.includes(selectedCollation) || !selectedCollation
    ? list
    : [selectedCollation, ...list];
  el.dbCollation.innerHTML = options
    .map((col) => `<option value="${escapeHtml(col)}">${escapeHtml(col)}</option>`)
    .join('');
  el.dbCollation.value = options.includes(selectedCollation) ? selectedCollation : options[0];
}

el.dbCharset.addEventListener('change', () => {
  populateCollationOptions(el.dbCharset.value);
});

function setDbPill(connected, label) {
  el.dbStatusPill.className = `status-pill ${connected ? 'status-ok' : 'status-err'}`;
  el.dbStatusText.textContent = label;
}

async function loadDbConfig() {
  try {
    const { data } = await apiFetch('/api/db/config');
    el.dbHost.value = data.host || '';
    el.dbPort.value = data.port || 3306;
    el.dbDatabase.value = data.database || '';
    el.dbUser.value = data.user || '';
    el.dbPassword.value = '';
    el.dbCharset.value = data.charset || 'utf8mb4';
    populateCollationOptions(el.dbCharset.value, data.collation || '');
    el.dbPoolLimit.value = data.connectionLimit || 10;
    el.dbTimeout.value = data.connectTimeout || 10000;
    el.dbPasswordBadge.textContent = data.hasPassword ? 'บันทึกรหัสผ่านแล้ว (ซ่อน)' : 'ไม่ได้ตั้งรหัสผ่าน';
    el.dbPasswordBadge.className = `badge ${data.hasPassword ? 'badge-success' : 'badge-neutral'}`;
    el.dbUpdatedAt.textContent = data.updatedAt ? `อัปเดตล่าสุด: ${fmtDateTime(data.updatedAt)}` : '';
  } catch (err) {
    showToast(`โหลดการตั้งค่า DB ไม่สำเร็จ: ${err.message}`, 'error');
  }
}

async function checkDbHealthSilent() {
  try {
    const { data } = await apiFetch('/api/db/test', { method: 'POST', body: '{}' });
    setDbPill(true, `MariaDB ${data.version.split('-')[0]} (${data.latencyMs}ms)`);
  } catch {
    setDbPill(false, 'ยังไม่เชื่อมต่อ MariaDB');
  }
}

el.btnTestDb.addEventListener('click', async () => {
  el.btnTestDb.disabled = true;
  el.dbTestResult.hidden = true;
  try {
    const body = {
      host: el.dbHost.value.trim(),
      port: Number(el.dbPort.value || 3306),
      database: el.dbDatabase.value.trim(),
      user: el.dbUser.value.trim(),
      password: el.dbPassword.value,
      charset: el.dbCharset.value,
      collation: el.dbCollation.value,
      connectTimeout: Number(el.dbTimeout.value || 10000)
    };
    const { data } = await apiFetch('/api/db/test', {
      method: 'POST',
      body: JSON.stringify(body)
    });
    el.dbTestResult.className = 'alert alert-success';
    el.dbTestResult.innerHTML = `
      <strong>เชื่อมต่อสำเร็จ!</strong>
      เวอร์ชัน: <code>${escapeHtml(data.version)}</code> |
      ฐานข้อมูล: <code>${escapeHtml(data.database)}</code> |
      DB: <code>${escapeHtml(data.dbCharset || '-')} (${escapeHtml(data.dbCollation || '-')})</code> |
      Conn: <code>${escapeHtml(data.clientCharset || '-')} (${escapeHtml(data.connCollation || '-')})</code> |
      เวลาตอบสนอง: <strong>${data.latencyMs} ms</strong> |
      ตาราง <code>visit_timestamp</code>: ${data.hasVisitTimestampTable ? '<strong>พร้อมใช้งาน</strong>' : '<strong class="text-danger">ไม่พบตาราง</strong>'}
    `;
    el.dbTestResult.hidden = false;
    setDbPill(true, `MariaDB ${data.version.split('-')[0]} (${data.latencyMs}ms)`);
  } catch (err) {
    el.dbTestResult.className = 'alert alert-danger';
    el.dbTestResult.textContent = `เชื่อมต่อไม่สำเร็จ: ${err.message}`;
    el.dbTestResult.hidden = false;
    setDbPill(false, 'เชื่อมต่อ MariaDB ล้มเหลว');
  } finally {
    el.btnTestDb.disabled = false;
  }
});

el.dbConfigForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.btnSaveDb.disabled = true;
  try {
    const body = {
      host: el.dbHost.value.trim(),
      port: Number(el.dbPort.value || 3306),
      database: el.dbDatabase.value.trim(),
      user: el.dbUser.value.trim(),
      password: el.dbPassword.value,
      charset: el.dbCharset.value,
      collation: el.dbCollation.value,
      connectionLimit: Number(el.dbPoolLimit.value || 10),
      connectTimeout: Number(el.dbTimeout.value || 10000)
    };
    const res = await apiFetch('/api/db/config', {
      method: 'PUT',
      body: JSON.stringify(body)
    });
    showToast(res.message || 'บันทึกการตั้งค่า DB สำเร็จ');
    await loadDbConfig();
    await checkDbHealthSilent();
    await loadDashboard();
  } catch (err) {
    showToast(`บันทึกการตั้งค่าไม่สำเร็จ: ${err.message}`, 'error');
  } finally {
    el.btnSaveDb.disabled = false;
  }
});

/* ==================== DASHBOARD & EXTRACT ==================== */
function renderStageSwitches(stages) {
  const list = stages || STAGE_ORDER.map((code) => ({
    stage_code: code,
    label: state.queries[code]?.label || code,
    active: false,
    total_rows: 0,
    avg_wait_min: null,
    anomaly_count: 0
  }));

  el.stageSwitchesGrid.innerHTML = list.map((st) => {
    const isBusy = state.busyStages.has(st.stage_code);
    const routePath = `/api/extract/${st.stage_code.toLowerCase()}`;
    const fallbackClass = SUPPORTS_NATIVE_SWITCH ? '' : 'switch-fallback';
    const roleAttr = SUPPORTS_NATIVE_SWITCH ? '' : 'role="switch"';

    return `
      <div class="stage-card ${st.active ? 'is-active' : ''} ${isBusy ? 'is-busy' : ''}">
        <div class="stage-card-top">
          <div>
            <span class="stage-code-tag">${escapeHtml(st.stage_code)}</span>
            <div class="stage-name">${escapeHtml(st.label)}</div>
            <div class="stage-route">POST ${routePath}</div>
          </div>
          <label class="switch-label" title="เปิดเพื่อดึงข้อมูล / ปิดเพื่อล้างข้อมูลจุดบริการ ${st.stage_code}">
            <span class="sr-only">สลับสถานะข้อมูล ${escapeHtml(st.stage_code)}</span>
            <input
              type="checkbox"
              switch
              ${roleAttr}
              class="stage-switch-input ${fallbackClass}"
              data-stage="${st.stage_code}"
              ${st.active ? 'checked' : ''}
              ${isBusy ? 'disabled' : ''}
            >
          </label>
        </div>
        <div class="stage-metrics">
          <span>ข้อมูล: <strong>${fmtNum(st.total_rows)}</strong> แถว</span>
          <span>เฉลี่ย: <strong>${st.avg_wait_min !== null ? `${fmtNum(st.avg_wait_min, 1)} น.` : '-'}</strong></span>
        </div>
      </div>
    `;
  }).join('');

  el.stageSwitchesGrid.querySelectorAll('.stage-switch-input').forEach((input) => {
    input.addEventListener('change', async () => {
      const stage = input.dataset.stage;
      const wantOn = input.checked;

      if (!wantOn) {
        const ok = await confirmAction(
          `ล้างข้อมูลจุดบริการ ${stage}?`,
          `ระบบจะลบข้อมูลเฉพาะ stage_code = '${stage}' ของวันที่ ${state.date} ออกจากตาราง visit_timestamp เท่านั้น`
        );
        if (!ok) {
          input.checked = true;
          return;
        }
        await runClearStage(stage);
      } else {
        await runExtractStage(stage);
      }
    });
  });
}

async function runExtractStage(stage) {
  state.busyStages.add(stage);
  renderStageSwitches(state.summary?.stages);
  try {
    const endpoint = `/api/extract/${stage.toLowerCase()}`;
    const { data } = await apiFetch(endpoint, {
      method: 'POST',
      body: JSON.stringify({ date: state.date })
    });
    showToast(
      `ดึงข้อมูล ${stage} สำเร็จ: เพิ่มใหม่ ${fmtNum(data.insertedRows)} แถว, อัปเดต ${fmtNum(data.updatedRows || 0)} แถว (${data.durationMs} ms)`
    );
  } catch (err) {
    showToast(`ดึงข้อมูล ${stage} ล้มเหลว: ${err.message}`, 'error');
  } finally {
    state.busyStages.delete(stage);
    await loadDashboard();
    await loadCliLogs('EXTRACT', el.extractCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งดึงข้อมูล...)');
  }
}

async function runClearStage(stage) {
  state.busyStages.add(stage);
  renderStageSwitches(state.summary?.stages);
  try {
    const { data } = await apiFetch(`/api/extract/${stage.toLowerCase()}?date=${encodeURIComponent(state.date)}`, {
      method: 'DELETE'
    });
    showToast(`ล้างข้อมูล ${stage} วันที่ ${state.date} แล้ว (${fmtNum(data.deletedRows)} แถว)`, 'warning');
  } catch (err) {
    showToast(`ล้างข้อมูล ${stage} ล้มเหลว: ${err.message}`, 'error');
  } finally {
    state.busyStages.delete(stage);
    await loadDashboard();
    await loadCliLogs('EXTRACT', el.extractCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งดึงข้อมูล...)');
  }
}

el.btnRefreshDashboard.addEventListener('click', () => loadDashboard());

el.btnExtractRange.addEventListener('click', async () => {
  const startDate = el.rangeStartDate.value;
  const endDate = el.rangeEndDate.value;
  if (!startDate || !endDate) {
    showToast('กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด', 'warning');
    return;
  }
  if (startDate > endDate) {
    showToast('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
    return;
  }

  const dayDiff = Math.floor((new Date(endDate) - new Date(startDate)) / 86400000) + 1;
  const selectedStage = el.rangeStageSelect.value;
  const stages = selectedStage === 'ALL' ? STAGE_ORDER : [selectedStage];
  const stageLabel = selectedStage === 'ALL' ? 'ทุกจุดบริการ (SCR–DRUG)' : selectedStage;

  const rangeText = startDate === endDate ? `วันที่ ${startDate}` : `วันที่ ${startDate} ถึง ${endDate} (รวม ${dayDiff} วัน)`;
  const completeOnly = Boolean(state.completeScrToDrugOnly);
  const filterNote = completeOnly ? ' (กรองเฉพาะ VN ที่ข้อมูลครบ SCR–DRUG)' : '';
  const ok = await confirmAction(
    `ยืนยันดึงข้อมูลช่วงวันที่ (${dayDiff} วัน)?`,
    `ระบบจะดึงข้อมูล ${stageLabel} ${rangeText}${filterNote} ลงตาราง visit_timestamp`
  );
  if (!ok) return;

  el.btnExtractRange.disabled = true;
  el.btnExtractRange.textContent = 'กำลังดึงข้อมูล...';
  stages.forEach((s) => state.busyStages.add(s));
  renderStageSwitches(state.summary?.stages);

  const stopPolling = startCliLogPolling(
    'EXTRACT',
    el.extractCliLog,
    'กำลังดึงข้อมูลช่วงวันที่...'
  );

  try {
    const { data } = await apiFetch('/api/extract/range', {
      method: 'POST',
      body: JSON.stringify({ startDate, endDate, stages, completeScrToDrugOnly: completeOnly })
    });
    const prunedText = data.completeScrToDrugOnly
      ? `, ตัดไม่ครบ SCR–DRUG ออก ${fmtNum(data.totalPrunedRows || 0)} แถว`
      : '';
    if (data.failedCount > 0) {
      showToast(
        `ดึงช่วงวันที่เสร็จสิ้นบางส่วน (${data.totalDays} วัน): เพิ่มใหม่ ${fmtNum(data.totalInserted)}, อัปเดต ${fmtNum(data.totalUpdated || 0)} แถว${prunedText} (ล้มเหลว ${data.failedCount})`,
        'warning'
      );
    } else {
      showToast(
        `ดึงข้อมูล ${rangeText} สำเร็จ: เพิ่มใหม่ ${fmtNum(data.totalInserted)}, อัปเดต ${fmtNum(data.totalUpdated || 0)} แถว${prunedText} (${fmtNum(data.durationMs)} ms)`
      );
    }
  } catch (err) {
    showToast(`ดึงข้อมูลช่วงวันที่ล้มเหลว: ${err.message}`, 'error');
  } finally {
    stopPolling();
    state.busyStages.clear();
    el.btnExtractRange.disabled = false;
    el.btnExtractRange.textContent = 'ดึงช่วงวันที่';
    await loadDashboard();
    await loadCliLogs('EXTRACT', el.extractCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งดึงข้อมูล...)');
  }
});

/* ==================== CHARTS (OFFLINE SVG) ==================== */
function renderStageChart(stages, targetEl = el.chartStage) {
  if (!targetEl) return;
  if (!stages || !stages.some((s) => s.total_rows > 0)) {
    targetEl.innerHTML = '<div class="chart-empty">ยังไม่มีข้อมูลในตาราง visit_timestamp สำหรับวันที่เลือก</div>';
    return;
  }

  const maxVal = Math.max(
    10,
    ...stages.map((s) => Math.max(s.avg_wait_min || 0, s.max_wait_min || 0))
  );
  const W = 540;
  const H = 240;
  const pad = { top: 24, right: 16, bottom: 42, left: 46 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const groupW = plotW / stages.length;

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const y = pad.top + plotH * (1 - t);
    const val = Math.round(maxVal * t);
    return `
      <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3 3"/>
      <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#64748b">${val}</text>
    `;
  }).join('');

  const bars = stages.map((st, i) => {
    const cx = pad.left + i * groupW + groupW / 2;
    const avg = st.avg_wait_min || 0;
    const max = st.max_wait_min || 0;
    const avgH = (avg / maxVal) * plotH;
    const maxH = (max / maxVal) * plotH;
    const barW = Math.min(26, groupW * 0.28);

    return `
      <g>
        <rect x="${cx - barW - 2}" y="${pad.top + plotH - avgH}" width="${barW}" height="${avgH}" rx="4" fill="#0d7a6f">
          <title>${st.stage_code} เฉลี่ย: ${fmtNum(avg, 1)} นาที</title>
        </rect>
        <rect x="${cx + 2}" y="${pad.top + plotH - maxH}" width="${barW}" height="${maxH}" rx="4" fill="#93c5fd">
          <title>${st.stage_code} สูงสุด: ${fmtNum(max, 1)} นาที</title>
        </rect>
        <text x="${cx - barW / 2 - 2}" y="${pad.top + plotH - avgH - 5}" text-anchor="middle" font-size="10" font-weight="700" fill="#0d7a6f">${avg ? fmtNum(avg, 0) : ''}</text>
        <text x="${cx}" y="${H - 18}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e293b">${st.stage_code}</text>
        <text x="${cx}" y="${H - 4}" text-anchor="middle" font-size="10" fill="#64748b">${fmtNum(st.distinct_vn)} VN</text>
      </g>
    `;
  }).join('');

  targetEl.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="กราฟแท่งเวลารอคอยเฉลี่ยและสูงสุดแยกตามจุดบริการ">
      ${gridLines}
      ${bars}
      <g transform="translate(${pad.left}, 8)">
        <rect width="10" height="10" rx="2" fill="#0d7a6f"/>
        <text x="14" y="9" font-size="11" fill="#334155">เฉลี่ย (นาที)</text>
        <rect x="96" width="10" height="10" rx="2" fill="#93c5fd"/>
        <text x="110" y="9" font-size="11" fill="#334155">สูงสุด (นาที)</text>
      </g>
    </svg>
  `;
}

const DONUT_COLORS = [
  '#0d7a6f',
  '#1d63b8',
  '#2563eb',
  '#0891b2',
  '#7c3aed',
  '#db2777',
  '#ea580c',
  '#d97706',
  '#16a34a',
  '#4f46e5',
  '#0284c7',
  '#64748b'
];

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad)
  };
}

function describeDonutArc(cx, cy, rOuter, rInner, startAngle, endAngle) {
  const sweep = endAngle - startAngle;
  if (sweep >= 359.99) {
    // Full circle donut
    return [
      `M ${cx} ${cy - rOuter}`,
      `A ${rOuter} ${rOuter} 0 1 1 ${cx - 0.01} ${cy - rOuter}`,
      `Z`,
      `M ${cx} ${cy - rInner}`,
      `A ${rInner} ${rInner} 0 1 0 ${cx - 0.01} ${cy - rInner}`,
      `Z`
    ].join(' ');
  }
  const outerStart = polarToCartesian(cx, cy, rOuter, startAngle);
  const outerEnd = polarToCartesian(cx, cy, rOuter, endAngle);
  const innerEnd = polarToCartesian(cx, cy, rInner, endAngle);
  const innerStart = polarToCartesian(cx, cy, rInner, startAngle);
  const largeArc = sweep > 180 ? 1 : 0;

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z'
  ].join(' ');
}

function renderClinicChart(clinics, targetEl = el.chartClinic, { interactive = true, maxItems = 12 } = {}) {
  if (!targetEl) return;
  if (!clinics || clinics.length === 0) {
    targetEl.innerHTML = '<div class="chart-empty">ยังไม่มีข้อมูลคลินิกสำหรับวันที่เลือก</div>';
    return;
  }

  const top = maxItems > 0 ? clinics.slice(0, maxItems) : clinics;
  const totalVn = top.reduce((sum, c) => sum + (Number(c.distinct_vn) || 0), 0);
  if (totalVn <= 0) {
    targetEl.innerHTML = '<div class="chart-empty">ยังไม่มีข้อมูล VN สำหรับวันที่เลือก</div>';
    return;
  }

  const weightedAvgSum = top.reduce(
    (sum, c) => sum + (c.avg_wait_min !== null ? Number(c.avg_wait_min) * Number(c.distinct_vn || 0) : 0),
    0
  );
  const overallAvg = weightedAvgSum / totalVn;

  let currentAngle = 0;
  const slicesSvg = top.map((c, idx) => {
    const vn = Number(c.distinct_vn) || 0;
    const pct = (vn / totalVn) * 100;
    const sweep = (vn / totalVn) * 360;
    const startAngle = currentAngle;
    const endAngle = currentAngle + sweep;
    currentAngle = endAngle;

    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    const pathD = describeDonutArc(100, 100, 88, 52, startAngle, endAngle);
    const avgLabel = c.avg_wait_min !== null ? `${fmtNum(c.avg_wait_min, 1)} นาที` : '-';

    const clinicLabel = c.clinic_label || c.clinic_code;

    return `
      <path
        d="${pathD}"
        fill="${color}"
        fill-rule="evenodd"
        stroke="#ffffff"
        stroke-width="1.5"
        class="donut-slice"
        data-clinic="${escapeHtml(c.clinic_code)}"
      >
        <title>คลินิก ${escapeHtml(clinicLabel)}: ${fmtNum(vn)} VN (${pct.toFixed(1)}%) | เฉลี่ย ${avgLabel}</title>
      </path>
    `;
  }).join('');

  const legendHtml = top.map((c, idx) => {
    const vn = Number(c.distinct_vn) || 0;
    const pct = ((vn / totalVn) * 100).toFixed(1);
    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    const avgText = c.avg_wait_min !== null ? `${fmtNum(c.avg_wait_min, 1)} น.` : '-';
    const warnMark = c.anomaly_count > 0 ? ' ⚠' : '';
    const clinicLabel = c.clinic_label || c.clinic_code;

    return `
      <button type="button" class="donut-legend-item" data-clinic="${escapeHtml(c.clinic_code)}" title="${interactive ? `คลิกเพื่อกรองตารางข้อมูลดิบเป็นคลินิก ${escapeHtml(clinicLabel)}` : `${escapeHtml(clinicLabel)} (${fmtNum(vn)} VN)`}">
        <span class="donut-swatch donut-swatch-${idx % DONUT_COLORS.length}"></span>
        <span class="donut-legend-meta">
          <span class="donut-legend-code">${escapeHtml(clinicLabel)}${warnMark}</span>
          <span class="donut-legend-val">${fmtNum(vn)} VN (${pct}%) · ${avgText}</span>
        </span>
      </button>
    `;
  }).join('');

  targetEl.innerHTML = `
    <div class="donut-layout">
      <svg viewBox="0 0 200 200" class="donut-svg" role="img" aria-label="กราฟวงกลมจำนวน VN และเวลารอคอยเฉลี่ยแยกตามคลินิก Top 12">
        ${slicesSvg}
        <text x="100" y="93" text-anchor="middle" font-size="18" font-weight="800" fill="#152232">${fmtNum(totalVn)}</text>
        <text x="100" y="109" text-anchor="middle" font-size="10" font-weight="600" fill="#55657a">VN (${top.length} คลินิก)</text>
        <text x="100" y="124" text-anchor="middle" font-size="10" font-weight="700" fill="#0d7a6f">เฉลี่ย ${fmtNum(overallAvg, 1)} น.</text>
      </svg>
      <div class="donut-legend">${legendHtml}</div>
    </div>
  `;

  if (interactive) {
    targetEl.querySelectorAll('[data-clinic]').forEach((node) => {
      node.addEventListener('click', () => {
        const clinicCode = node.dataset.clinic;
        if (!clinicCode) return;
        el.filterClinic.value = clinicCode;
        state.rawPage = 1;
        const rawTab = document.getElementById('tab-raw');
        if (rawTab) activateMainTab(rawTab);
        loadRawRecords();
      });
    });
  }
}

const HEATMAP_HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16];

function getHeatmapLevel(value, maxVal) {
  if (!value || value <= 0) return 0;
  if (!maxVal || maxVal <= 0) return 1;
  const ratio = value / maxVal;
  if (ratio >= 0.75) return 4;
  if (ratio >= 0.45) return 3;
  if (ratio >= 0.2) return 2;
  return 1;
}

function syncHeatmapModeUI() {
  const isBottleneck = state.heatmapMode === 'bottleneck';
  const thLabel = state.heatmapThreshold === 60 ? '1 ชม.' : '30 นาที';
  const thShort = state.heatmapThreshold === 60 ? '> 1 ชม.' : '> 30 น.';

  if (el.btnHmModeStandard) {
    el.btnHmModeStandard.classList.toggle('is-active', !isBottleneck);
    el.btnHmModeStandard.setAttribute('aria-pressed', String(!isBottleneck));
  }
  if (el.btnHmModeBottleneck) {
    el.btnHmModeBottleneck.classList.toggle('is-active', isBottleneck);
    el.btnHmModeBottleneck.setAttribute('aria-pressed', String(isBottleneck));
  }
  if (el.hmThresholdGroup) {
    el.hmThresholdGroup.hidden = !isBottleneck;
  }
  if (el.btnHmTh30) {
    const is30 = state.heatmapThreshold === 30;
    el.btnHmTh30.classList.toggle('is-active', is30);
    el.btnHmTh30.setAttribute('aria-pressed', String(is30));
  }
  if (el.btnHmTh60) {
    const is60 = state.heatmapThreshold === 60;
    el.btnHmTh60.classList.toggle('is-active', is60);
    el.btnHmTh60.setAttribute('aria-pressed', String(is60));
  }

  if (el.heatmapModeDesc) {
    el.heatmapModeDesc.textContent = isBottleneck
      ? `โหมดเจาะลึกคอขวด: แสดงจำนวนเคส (VN) ที่รอคอยเกิน ${thLabel} ในแต่ละคลินิกแยกรายชั่วโมง เพื่อชี้จุดคอขวดที่ต้องเร่งบริหารจัดการคิว`
      : 'แสดงจำนวนผู้รับบริการ (VN) ในแต่ละคลินิกแบ่งเป็นรายชั่วโมง เพื่อวิเคราะห์ช่วงเวลาที่คนไข้กระจุกตัว (Peak Hours) สำหรับวางแผนจัดอัตรากำลังคนและบริหารคิว';
  }
  if (el.hmPeakHourLabel) {
    el.hmPeakHourLabel.textContent = isBottleneck
      ? `ช่วงเวลาคอขวดสูงสุด (${thShort})`
      : 'ช่วงเวลาหนาแน่นสูงสุด (Peak Hour)';
  }
  if (el.hmPeakClinicLabel) {
    el.hmPeakClinicLabel.textContent = isBottleneck
      ? `คลินิกที่มีเคสคอขวดสูงสุด (${thShort})`
      : 'คลินิกที่หนาแน่นที่สุด';
  }
  if (el.hmPeakCellLabel) {
    el.hmPeakCellLabel.textContent = isBottleneck
      ? `จุดคอขวดสูงสุด (คลินิก × ชม.)`
      : 'จุดกระจุกตัวสูงสุด (คลินิก × ชม.)';
  }
  if (el.hmLegendLabel) {
    el.hmLegendLabel.textContent = isBottleneck ? `ระดับคอขวด (${thShort}):` : 'ความหนาแน่น:';
  }
  if (el.hmLegChipMax) {
    el.hmLegChipMax.textContent = isBottleneck ? 'คอขวดวิกฤต' : 'Peak Hour';
  }
  if (el.hmTotalColHeader) {
    el.hmTotalColHeader.textContent = isBottleneck ? `เกิน ${thShort.replace('> ', '')}` : 'รวม VN';
  }
  if (el.hmAvgColHeader) {
    el.hmAvgColHeader.textContent = isBottleneck ? 'เฉลี่ยเคสเกิน (น.)' : 'เฉลี่ย (น.)';
  }
  if (el.heatmapLegend) {
    el.heatmapLegend.classList.toggle('is-bottleneck', isBottleneck);
  }
  if (el.clinicHeatmapTable) {
    el.clinicHeatmapTable.classList.toggle('is-bottleneck', isBottleneck);
  }
}

function renderClinicHeatmap() {
  syncHeatmapModeUI();

  const summary = state.summary;
  const stageFilter = el.heatmapStageFilter?.value || 'ALL';
  const isBottleneck = state.heatmapMode === 'bottleneck';
  const threshold = state.heatmapThreshold;
  const thLabel = threshold === 60 ? '1 ชม.' : '30 นาที';
  const rawList =
    stageFilter === 'ALL'
      ? summary?.hourlyHeatmap?.all || []
      : (summary?.hourlyHeatmap?.byStage || []).filter((r) => r.stage_code === stageFilter);

  if (!rawList || rawList.length === 0) {
    el.hmPeakHour.textContent = '-';
    el.hmPeakClinic.textContent = '-';
    el.hmPeakCell.textContent = '-';
    el.clinicHeatmapTbody.innerHTML = `<tr><td colspan="12" class="empty-cell">ไม่พบข้อมูลช่วงเวลา 08:00–16:00 น. สำหรับวันที่ ${escapeHtml(state.date)}</td></tr>`;
    el.clinicHeatmapTfoot.innerHTML = '';
    return;
  }

  // Group by clinic_code -> hour_slot
  const clinicMap = new Map();
  const hourTotals = new Map(HEATMAP_HOURS.map((h) => [h, 0]));
  let maxCellVal = 0;
  let peakCell = null;

  for (const row of rawList) {
    const clinic = row.clinic_code;
    const clinicLabel = row.clinic_label || row.clinic_code;
    const hr = Number(row.hour_slot);
    const totalVn = Number(row.distinct_vn) || 0;
    const metricVn = isBottleneck
      ? Number(threshold === 60 ? row.over_60_vn : row.over_30_vn) || 0
      : totalVn;
    const avg = isBottleneck
      ? (threshold === 60 ? row.over_60_avg_wait : row.over_30_avg_wait)
      : row.avg_wait_min;

    if (!clinicMap.has(clinic)) {
      clinicMap.set(clinic, {
        clinic_code: clinic,
        clinic_label: clinicLabel,
        hours: new Map(),
        totalVal: 0,
        totalAllVn: 0,
        weightedWait: 0,
        waitVnCount: 0
      });
    }
    const entry = clinicMap.get(clinic);
    entry.hours.set(hr, { vn: metricVn, totalVn, avg });
    entry.totalVal += metricVn;
    entry.totalAllVn += totalVn;
    if (avg !== null && avg !== undefined && metricVn > 0) {
      entry.weightedWait += Number(avg) * metricVn;
      entry.waitVnCount += metricVn;
    }

    if (hourTotals.has(hr)) {
      hourTotals.set(hr, hourTotals.get(hr) + metricVn);
    }

    if (metricVn > maxCellVal) {
      maxCellVal = metricVn;
      peakCell = { clinic, clinicLabel, hr, vn: metricVn, totalVn };
    }
  }

  const clinicsSorted = Array.from(clinicMap.values())
    .filter((c) => (!isBottleneck || c.totalVal > 0))
    .sort((a, b) => b.totalVal - a.totalVal || a.clinic_code.localeCompare(b.clinic_code));

  if (clinicsSorted.length === 0) {
    el.hmPeakHour.textContent = 'ไม่พบเคสคอขวด (0 VN)';
    el.hmPeakClinic.textContent = '-';
    el.hmPeakCell.textContent = '-';
    el.clinicHeatmapTbody.innerHTML = `<tr><td colspan="12" class="empty-cell">ไม่พบเคสที่รอคอยเกิน ${escapeHtml(thLabel)} ในช่วงเวลา 08:00–16:00 น. สำหรับวันที่ ${escapeHtml(state.date)}</td></tr>`;
    el.clinicHeatmapTfoot.innerHTML = '';
    return;
  }

  // Compute Peak Hour & Peak Clinic KPIs
  let peakHourSlot = null;
  let peakHourVn = 0;
  for (const [hr, cnt] of hourTotals.entries()) {
    if (cnt > peakHourVn) {
      peakHourVn = cnt;
      peakHourSlot = hr;
    }
  }

  const topClinic = clinicsSorted[0];
  el.hmPeakHour.textContent =
    peakHourSlot !== null
      ? `${String(peakHourSlot).padStart(2, '0')}:00–${String(peakHourSlot).padStart(2, '0')}:59 น. (${fmtNum(peakHourVn)} VN)`
      : '-';
  el.hmPeakClinic.textContent = topClinic
    ? isBottleneck
      ? `${topClinic.clinic_label} (${fmtNum(topClinic.totalVal)} / ${fmtNum(topClinic.totalAllVn)} VN)`
      : `${topClinic.clinic_label} (${fmtNum(topClinic.totalVal)} VN)`
    : '-';
  el.hmPeakCell.textContent = peakCell
    ? `${peakCell.clinicLabel} ช่วง ${String(peakCell.hr).padStart(2, '0')}:00 น. (${fmtNum(peakCell.vn)} VN)`
    : '-';

  // Render rows
  const totalColLabel = isBottleneck ? `เกิน ${thLabel}` : 'รวม VN';
  const avgColLabel = isBottleneck ? 'เฉลี่ยเคสเกิน (น.)' : 'เฉลี่ย (น.)';

  el.clinicHeatmapTbody.innerHTML = clinicsSorted.map((c) => {
    const avgWait = c.waitVnCount > 0 ? c.weightedWait / c.waitVnCount : null;
    const cellsHtml = HEATMAP_HOURS.map((hr) => {
      const cell = c.hours.get(hr);
      const vn = cell?.vn || 0;
      const cellTotalVn = cell?.totalVn || 0;
      const lvl = getHeatmapLevel(vn, maxCellVal);
      const avgText = cell?.avg !== null && cell?.avg !== undefined ? `${fmtNum(cell.avg, 1)} นาที` : '-';
      const pctText = isBottleneck && cellTotalVn > 0 ? ` (${fmtNum((vn / cellTotalVn) * 100, 1)}%)` : '';
      const title = isBottleneck
        ? `${c.clinic_label} | ${String(hr).padStart(2, '0')}:00–${String(hr).padStart(2, '0')}:59 น. | รอเกิน ${thLabel}: ${fmtNum(vn)} / ${fmtNum(cellTotalVn)} VN${pctText} | เฉลี่ยเคสเกินเกณฑ์ ${avgText}`
        : `${c.clinic_label} | ${String(hr).padStart(2, '0')}:00–${String(hr).padStart(2, '0')}:59 น. | ${fmtNum(vn)} VN | รอคอยเฉลี่ย ${avgText}`;

      return `
        <td
          class="hm-cell hm-lvl-${lvl}"
          data-label="${String(hr).padStart(2, '0')}:00"
          data-hm-clinic="${escapeHtml(c.clinic_code)}"
          title="${escapeHtml(title)}"
        >${vn > 0 ? fmtNum(vn) : '-'}</td>
      `;
    }).join('');

    return `
      <tr>
        <td class="hm-clinic-cell" data-label="Clinic" title="${escapeHtml(c.clinic_label)}">${escapeHtml(c.clinic_label)}</td>
        ${cellsHtml}
        <td class="num" data-label="${escapeHtml(totalColLabel)}"><strong>${fmtNum(c.totalVal)}</strong></td>
        <td class="num" data-label="${escapeHtml(avgColLabel)}">${avgWait !== null ? fmtNum(avgWait, 1) : '-'}</td>
      </tr>
    `;
  }).join('');

  // Render footer totals per hour
  const grandTotalVn = clinicsSorted.reduce((s, c) => s + c.totalVal, 0);
  const footCells = HEATMAP_HOURS.map((hr) => {
    const cnt = hourTotals.get(hr) || 0;
    const isPeak = hr === peakHourSlot && cnt > 0;
    return `<td title="รวมทุกคลินิกช่วง ${String(hr).padStart(2, '0')}:00 น.">${isPeak ? `🔥 ${fmtNum(cnt)}` : fmtNum(cnt)}</td>`;
  }).join('');

  el.clinicHeatmapTfoot.innerHTML = `
    <tr>
      <td class="hm-clinic-cell">${isBottleneck ? `รวมเคสเกิน ${escapeHtml(thLabel)}` : 'รวมรายชั่วโมง'}</td>
      ${footCells}
      <td class="num">${fmtNum(grandTotalVn)}</td>
      <td class="num">-</td>
    </tr>
  `;

  // Click cell -> jump to Raw Data tab filtered by clinic (+ stage)
  el.clinicHeatmapTbody.querySelectorAll('[data-hm-clinic]').forEach((td) => {
    td.addEventListener('click', () => {
      const clinicCode = td.dataset.hmClinic;
      if (!clinicCode) return;
      el.filterClinic.value = clinicCode;
      el.filterStage.value = stageFilter === 'ALL' ? '' : stageFilter;
      state.rawPage = 1;
      const rawTab = document.getElementById('tab-raw');
      if (rawTab) activateMainTab(rawTab);
      loadRawRecords();
    });
  });
}

el.heatmapStageFilter.addEventListener('change', renderClinicHeatmap);
if (el.btnHmModeStandard) {
  el.btnHmModeStandard.addEventListener('click', () => {
    if (state.heatmapMode === 'standard') return;
    state.heatmapMode = 'standard';
    renderClinicHeatmap();
  });
}
if (el.btnHmModeBottleneck) {
  el.btnHmModeBottleneck.addEventListener('click', () => {
    if (state.heatmapMode === 'bottleneck') return;
    state.heatmapMode = 'bottleneck';
    renderClinicHeatmap();
  });
}
if (el.btnHmTh30) {
  el.btnHmTh30.addEventListener('click', () => {
    if (state.heatmapThreshold === 30) return;
    state.heatmapThreshold = 30;
    renderClinicHeatmap();
  });
}
if (el.btnHmTh60) {
  el.btnHmTh60.addEventListener('click', () => {
    if (state.heatmapThreshold === 60) return;
    state.heatmapThreshold = 60;
    renderClinicHeatmap();
  });
}

async function loadDashboard() {
  try {
    const { data } = await apiFetch(`/api/dashboard/summary?date=${encodeURIComponent(state.date)}`);
    state.summary = data;

    // KPIs
    el.kpiDistinctVn.textContent = fmtNum(data.overall.distinct_vn);
    el.kpiTotalRows.textContent = `รวมทั้งหมด ${fmtNum(data.overall.total_rows)} รายการ`;
    el.kpiAvgWait.textContent = data.overall.avg_wait_min !== null ? fmtNum(data.overall.avg_wait_min, 2) : '-';
    el.kpiMinMaxWait.textContent =
      data.overall.min_wait_min !== null
        ? `${fmtNum(data.overall.min_wait_min, 1)} / ${fmtNum(data.overall.max_wait_min, 1)}`
        : '-';
    el.kpiAnomalyCount.textContent = fmtNum(data.overall.anomaly_count);
    el.kpiAnomalyDetail.textContent = `NULL: ${fmtNum(data.overall.null_time_count)} | ติดลบ: ${fmtNum(data.overall.negative_time_count)}`;

    // Populate clinic filter options
    const prevClinic = el.filterClinic.value;
    el.filterClinic.innerHTML =
      '<option value="">ทุกคลินิก</option>' +
      data.clinics
        .map((c) => `<option value="${escapeHtml(c.clinic_code)}">${escapeHtml(c.clinic_label || c.clinic_code)} (${fmtNum(c.distinct_vn)} VN)</option>`)
        .join('');
    el.filterClinic.value = prevClinic;

    renderStageSwitches(data.stages);
    renderStageChart(data.stages);
    renderClinicChart(data.clinics);
    renderClinicHeatmap();
    updateSubmitPreview();
    await loadRawRecords();
  } catch (err) {
    renderStageSwitches(null);
    el.clinicHeatmapTbody.innerHTML = `<tr><td colspan="12" class="empty-cell text-danger">โหลดข้อมูลไม่สำเร็จ: ${escapeHtml(err.message)}</td></tr>`;
    el.clinicHeatmapTfoot.innerHTML = '';
    el.rawDataTbody.innerHTML = `<tr><td colspan="8" class="empty-cell text-danger">กรุณาตรวจสอบการเชื่อมต่อ MariaDB ในแท็บ "เชื่อมต่อ MariaDB"</td></tr>`;
  }
}

function syncAnomalySelectionUI() {
  const count = state.selectedAnomalyIds.size;
  if (el.btnDeleteSelectedAnomalies) {
    el.btnDeleteSelectedAnomalies.textContent = `ลบเวลาผิดปกติที่เลือก (${fmtNum(count)})`;
    el.btnDeleteSelectedAnomalies.disabled = count === 0;
  }
  if (el.rawSelectAllAnomalies) {
    const pageCheckboxes = Array.from(el.rawDataTbody.querySelectorAll('.raw-anomaly-checkbox'));
    if (pageCheckboxes.length === 0) {
      el.rawSelectAllAnomalies.checked = false;
      el.rawSelectAllAnomalies.indeterminate = false;
      el.rawSelectAllAnomalies.disabled = true;
    } else {
      el.rawSelectAllAnomalies.disabled = false;
      const checkedCount = pageCheckboxes.filter((cb) => cb.checked).length;
      el.rawSelectAllAnomalies.checked = checkedCount === pageCheckboxes.length;
      el.rawSelectAllAnomalies.indeterminate = checkedCount > 0 && checkedCount < pageCheckboxes.length;
    }
  }
}

async function loadRawRecords() {
  const params = new URLSearchParams({
    date: state.date,
    page: String(state.rawPage),
    limit: String(state.rawLimit)
  });
  if (el.filterStage.value) params.set('stage', el.filterStage.value);
  if (el.filterClinic.value) params.set('clinic', el.filterClinic.value);
  if (el.filterAnomaly.checked) params.set('anomalyOnly', 'true');
  if (el.filterSearch.value.trim()) params.set('search', el.filterSearch.value.trim());

  try {
    const { data } = await apiFetch(`/api/dashboard/raw?${params.toString()}`);
    if (data.rows.length === 0) {
      el.rawDataTbody.innerHTML = '<tr><td colspan="9" class="empty-cell">ไม่พบรายการข้อมูลตามเงื่อนไขที่เลือก</td></tr>';
    } else {
      el.rawDataTbody.innerHTML = data.rows.map((r) => {
        const flagBadge =
          r.status_flag === 'OK'
            ? '<span class="badge badge-success">ปกติ</span>'
            : r.status_flag === 'NULL_TIME'
              ? '<span class="badge badge-danger">เวลา NULL</span>'
              : '<span class="badge badge-danger">เวลาติดลบ</span>';

        const rowId = Number(r.id);
        const canSelect = Boolean(r.is_anomaly) && Number.isInteger(rowId) && rowId > 0;
        const checkedAttr = canSelect && state.selectedAnomalyIds.has(rowId) ? 'checked' : '';
        const checkCell = canSelect
          ? `<input type="checkbox" class="raw-anomaly-checkbox" data-id="${rowId}" ${checkedAttr} aria-label="เลือกลบ VN ${escapeHtml(r.vn)}">`
          : '<span class="muted-text" title="ลบได้เฉพาะรายการเวลาผิดปกติ">—</span>';

        return `
          <tr class="${r.is_anomaly ? 'row-anomaly' : ''}">
            <td data-label="เลือก" class="col-check">${checkCell}</td>
            <td data-label="VN"><code>${escapeHtml(r.vn)}</code></td>
            <td data-label="Clinic">${escapeHtml(r.clinic_code || '-')}</td>
            <td data-label="Stage"><span class="badge badge-info">${escapeHtml(r.stage_code)}</span></td>
            <td data-label="รายละเอียด">${escapeHtml(r.detail || '-')}</td>
            <td data-label="Time Start">${escapeHtml(r.time_start || 'NULL')}</td>
            <td data-label="Time End">${escapeHtml(r.time_end || 'NULL')}</td>
            <td data-label="รอคอย (นาที)" class="num">${r.wait_min !== null ? fmtNum(r.wait_min, 2) : '-'}</td>
            <td data-label="สถานะ">${flagBadge}</td>
          </tr>
        `;
      }).join('');

      el.rawDataTbody.querySelectorAll('.raw-anomaly-checkbox').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = Number(cb.dataset.id);
          if (cb.checked) {
            state.selectedAnomalyIds.add(id);
          } else {
            state.selectedAnomalyIds.delete(id);
          }
          syncAnomalySelectionUI();
        });
      });
    }

    syncAnomalySelectionUI();
    el.rawPaginationInfo.textContent = `หน้า ${data.page} / ${data.totalPages} (ทั้งหมด ${fmtNum(data.total)} รายการ)`;
    el.btnPrevPage.disabled = data.page <= 1;
    el.btnNextPage.disabled = data.page >= data.totalPages;
  } catch (err) {
    el.rawDataTbody.innerHTML = `<tr><td colspan="9" class="empty-cell text-danger">เกิดข้อผิดพลาด: ${escapeHtml(err.message)}</td></tr>`;
    syncAnomalySelectionUI();
  }
}

if (el.rawSelectAllAnomalies) {
  el.rawSelectAllAnomalies.addEventListener('change', () => {
    const checkAll = el.rawSelectAllAnomalies.checked;
    el.rawDataTbody.querySelectorAll('.raw-anomaly-checkbox').forEach((cb) => {
      cb.checked = checkAll;
      const id = Number(cb.dataset.id);
      if (checkAll) {
        state.selectedAnomalyIds.add(id);
      } else {
        state.selectedAnomalyIds.delete(id);
      }
    });
    syncAnomalySelectionUI();
  });
}

if (el.btnDeleteSelectedAnomalies) {
  el.btnDeleteSelectedAnomalies.addEventListener('click', async () => {
    const ids = Array.from(state.selectedAnomalyIds);
    if (ids.length === 0) return;

    const ok = await confirmAction(
      `ยืนยันลบรายการเวลาผิดปกติ ${fmtNum(ids.length)} รายการ?`,
      'ระบบจะลบเฉพาะแถวที่เลือกและมีเวลาผิดปกติ (NULL หรือติดลบ) ออกจากตาราง visit_timestamp เท่านั้น'
    );
    if (!ok) return;

    el.btnDeleteSelectedAnomalies.disabled = true;
    try {
      const res = await apiFetch('/api/dashboard/raw/delete-anomalies', {
        method: 'POST',
        body: JSON.stringify({ ids })
      });
      state.selectedAnomalyIds.clear();
      showToast(res.message || `ลบรายการเวลาผิดปกติแล้ว ${fmtNum(res.data?.deletedRows || 0)} รายการ`, 'warning');
      await loadDashboard();
    } catch (err) {
      showToast(`ลบรายการไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      syncAnomalySelectionUI();
    }
  });
}

[el.filterStage, el.filterClinic, el.filterAnomaly].forEach((node) => {
  node.addEventListener('change', () => {
    state.rawPage = 1;
    loadRawRecords();
  });
});

let searchTimer = null;
el.filterSearch.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.rawPage = 1;
    loadRawRecords();
  }, 300);
});

el.btnPrevPage.addEventListener('click', () => {
  if (state.rawPage > 1) {
    state.rawPage -= 1;
    loadRawRecords();
  }
});

el.btnNextPage.addEventListener('click', () => {
  state.rawPage += 1;
  loadRawRecords();
});

el.kpiAnomalyCard.addEventListener('click', () => {
  el.filterAnomaly.checked = true;
  state.rawPage = 1;
  const rawTab = document.getElementById('tab-raw');
  if (rawTab) activateMainTab(rawTab);
  loadRawRecords();
});

/* ==================== QUERY EDITOR ==================== */
async function loadQueries() {
  try {
    const { data } = await apiFetch('/api/queries');
    state.queries = data;
    selectQueryStage(state.activeQueryStage);
  } catch (err) {
    showToast(`โหลด SQL Query ไม่สำเร็จ: ${err.message}`, 'error');
  }
}

function updateSqlDateRangeStatus() {
  if (!el.sqlEditor) return;
  const sql = el.sqlEditor.value || '';
  const stripped = sql
    .replace(/'(?:\\.|''|[^'])*'|"(?:\\.|""|[^"])*"|--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  const qMarks = (stripped.match(/\?/g) || []).length;
  const hasCurdate = /\b(CURDATE|CURRENT_DATE)\b/i.test(stripped);

  if (el.queryDateRangeStatus) {
    if (hasCurdate) {
      el.queryDateRangeStatus.textContent = '⚠ พบ CURDATE() — แนะนำเปลี่ยนเป็น ? เพื่อรองรับการดึงช่วงวันที่/ย้อนหลัง';
      el.queryDateRangeStatus.className = 'badge badge-warning';
    } else if (qMarks === 0) {
      el.queryDateRangeStatus.textContent = '⚠ ไม่พบพารามิเตอร์ ? — อาจไม่กรองตามช่วงวันที่ที่เลือก';
      el.queryDateRangeStatus.className = 'badge badge-warning';
    } else {
      el.queryDateRangeStatus.textContent = `✓ รองรับช่วงวันที่ (พบ ? จำนวน ${qMarks} ตำแหน่ง — รันทีละวันตามช่วงที่เลือก)`;
      el.queryDateRangeStatus.className = 'badge badge-success';
    }
  }
  if (el.queryActiveRangeText) {
    const s = state.startDate || state.date;
    const e = state.endDate || state.date;
    el.queryActiveRangeText.textContent = s && e
      ? (s === e ? `วันที่ทดสอบ Preview: ${s}` : `ช่วงวันที่ทดสอบ Preview: ${s} ถึง ${e}`)
      : '';
  }
}

function syncSqlEditorLayout() {
  if (!el.sqlEditor) return;
  const text = el.sqlEditor.value || '';
  const lineCount = Math.max(1, text.split('\n').length);
  const targetRows = Math.max(12, lineCount + 1);
  if (el.sqlEditor.rows !== targetRows) {
    el.sqlEditor.rows = targetRows;
  }
  if (el.sqlLineNumbers) {
    const nums = [];
    for (let i = 1; i <= targetRows; i++) {
      nums.push(String(i));
    }
    el.sqlLineNumbers.textContent = nums.join('\n');
  }
  updateSqlDateRangeStatus();
}

function formatSqlQuery(rawSql) {
  if (typeof rawSql !== 'string' || !rawSql.trim()) return '';

  // 1. Protect string literals, backtick identifiers, and comments
  const tokens = [];
  const protect = (match) => {
    const key = `__SQLTOK_${tokens.length}__`;
    tokens.push(match);
    return key;
  };

  let src = rawSql.replace(
    /'(?:\\.|''|[^'])*'|"(?:\\.|""|[^"])*"|`(?:``|[^`])*`|--[^\n]*|\/\*[\s\S]*?\*\//g,
    protect
  );

  // 2. Collapse whitespace & clean punctuation spacing
  src = src.replace(/\s+/g, ' ').trim();
  src = src.replace(/\s*,\s*/g, ', ');
  src = src.replace(/\(\s+/g, '(');
  src = src.replace(/\s+\)/g, ')');

  // 3. Uppercase common SQL keywords (outside protected literals/identifiers)
  const keywords = [
    'SELECT', 'DISTINCT', 'FROM', 'WHERE', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'OUTER', 'CROSS',
    'JOIN', 'ON', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'BETWEEN', 'LIKE', 'AS', 'CASE',
    'WHEN', 'THEN', 'ELSE', 'END', 'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC', 'DESC', 'LIMIT',
    'OFFSET', 'UNION', 'ALL', 'UPDATE', 'SET', 'WITH', 'EXISTS', 'INTERVAL', 'DAY', 'MINUTE',
    'HOUR', 'SECOND', 'UNSIGNED', 'CAST', 'COALESCE', 'NOW', 'CURDATE', 'DATE', 'TIME',
    'DATE_ADD', 'DATE_SUB', 'DATE_FORMAT', 'STR_TO_DATE', 'CONCAT', 'LPAD', 'LENGTH', 'MAX',
    'MIN', 'SUM', 'COUNT', 'AVG', 'FLOOR', 'RAND', 'TIMESTAMP', 'TIMESTAMPDIFF'
  ];
  const kwRegex = new RegExp(`\\b(${keywords.join('|')})\\b`, 'gi');
  src = src.replace(kwRegex, (m) => m.toUpperCase());

  // 4. Walk character-by-character tracking parenthesis depth and active clause
  const topClauses = [
    'LEFT OUTER JOIN', 'RIGHT OUTER JOIN', 'FULL OUTER JOIN',
    'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'CROSS JOIN', 'FULL JOIN',
    'GROUP BY', 'ORDER BY', 'UNION ALL',
    'SELECT', 'UPDATE', 'FROM', 'JOIN', 'WHERE', 'SET', 'HAVING', 'LIMIT', 'UNION'
  ];
  const subClauses = ['ON', 'AND', 'OR'];

  let out = '';
  let depth = 0;
  let inClause = '';
  let inBetween = false;
  let i = 0;
  const len = src.length;

  const matchKeywordAt = (pos, list) => {
    for (const kw of list) {
      if (src.slice(pos, pos + kw.length) === kw) {
        const prev = pos > 0 ? src[pos - 1] : ' ';
        const next = pos + kw.length < len ? src[pos + kw.length] : ' ';
        if (!/[A-Za-z0-9_]/.test(prev) && !/[A-Za-z0-9_]/.test(next)) {
          return kw;
        }
      }
    }
    return null;
  };

  while (i < len) {
    const ch = src[i];

    if (ch === '(') {
      depth += 1;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === ')') {
      depth = Math.max(0, depth - 1);
      out += ch;
      i += 1;
      continue;
    }

    if (depth === 0) {
      // Track BETWEEN ... AND ... so we don't split BETWEEN's AND
      if (matchKeywordAt(i, ['BETWEEN'])) {
        inBetween = true;
        out += 'BETWEEN';
        i += 7;
        continue;
      }

      const topKw = matchKeywordAt(i, topClauses);
      if (topKw) {
        inBetween = false;
        inClause = topKw;
        out = out.trimEnd();
        if (out.length > 0) out += '\n';
        out += topKw;
        if (topKw === 'SELECT' || topKw === 'SET') {
          out += '\n  ';
          i += topKw.length;
          while (i < len && src[i] === ' ') i += 1;
          continue;
        }
        i += topKw.length;
        continue;
      }

      const subKw = matchKeywordAt(i, subClauses);
      if (subKw) {
        if (subKw === 'AND' && inBetween) {
          inBetween = false;
          out += 'AND';
          i += 3;
          continue;
        }
        out = out.trimEnd();
        out += `\n  ${subKw}`;
        i += subKw.length;
        continue;
      }

      const caseKw = matchKeywordAt(i, ['WHEN', 'ELSE', 'END']);
      if (caseKw) {
        out = out.trimEnd();
        out += caseKw === 'END' ? `\n  ${caseKw}` : `\n    ${caseKw}`;
        i += caseKw.length;
        continue;
      }

      // Break top-level commas in SELECT / SET clauses
      if (ch === ',' && (inClause === 'SELECT' || inClause === 'SET')) {
        out = out.trimEnd() + ',\n  ';
        i += 1;
        while (i < len && src[i] === ' ') i += 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  // 5. Restore protected tokens & clean trailing spaces
  let formatted = out.replace(/__SQLTOK_(\d+)__/g, (_m, idx) => tokens[Number(idx)] ?? '');
  formatted = formatted
    .split('\n')
    .map((line) => line.replace(/\s+$/g, ''))
    .join('\n')
    .trim();

  return formatted;
}

function getActiveClinicSet() {
  const st = state.activeClinicStage || 'SCR';
  if (!state.clinicsByStage[st]) {
    state.clinicsByStage[st] = new Set();
  }
  return state.clinicsByStage[st];
}

function updateClinicFilterBadge() {
  const activeStage = state.activeClinicStage || 'SCR';
  const activeSet = getActiveClinicSet();
  const count = activeSet.size;

  el.clinicStagePills.forEach((pill) => {
    const st = pill.dataset.clinicStage;
    const isSel = st === activeStage;
    pill.setAttribute('aria-selected', String(isSel));
    const stCount = state.clinicsByStage[st]?.size || 0;
    const countEl = pill.querySelector('.pill-count');
    if (countEl) {
      countEl.textContent = stCount > 0 ? `${fmtNum(stCount)}` : 'ทุกคลินิก';
    }
  });

  if (el.btnClinicSave) {
    el.btnClinicSave.textContent = `บันทึกคลินิกของ ${activeStage}`;
  }

  if (state.activeQueryStage === 'CLINIC_FILTER') {
    el.queryCustomBadge.textContent = count > 0
      ? `${activeStage}: เลือก ${fmtNum(count)} คลินิก`
      : `${activeStage}: ทุกคลินิก`;
    el.queryCustomBadge.className = `badge ${count > 0 ? 'badge-info' : 'badge-neutral'}`;
  }
  if (el.clinicFilterUpdatedAt) {
    el.clinicFilterUpdatedAt.textContent = state.clinicFilterUpdatedAt
      ? `บันทึกล่าสุด: ${fmtDateTime(state.clinicFilterUpdatedAt)}`
      : '';
  }
}

function getFilteredClinics() {
  const keyword = (el.clinicFilterSearch?.value || '').trim().toLowerCase();
  if (!keyword) return state.clinicList;
  return state.clinicList.filter(
    (c) => c.cln.toLowerCase().includes(keyword) || c.namecln.toLowerCase().includes(keyword)
  );
}

function renderClinicPicker() {
  if (!el.clinicPickerGrid) return;
  const list = getFilteredClinics();
  const activeSet = getActiveClinicSet();

  if (state.clinicList.length === 0) {
    el.clinicPickerGrid.innerHTML = '<div class="empty-cell">ไม่พบรายชื่อคลินิกในตาราง cln</div>';
    updateClinicFilterBadge();
    return;
  }

  if (list.length === 0) {
    el.clinicPickerGrid.innerHTML = '<div class="empty-cell">ไม่พบคลินิกที่ตรงกับคำค้นหา</div>';
    updateClinicFilterBadge();
    return;
  }

  el.clinicPickerGrid.innerHTML = list.map((c) => {
    const checked = activeSet.has(c.cln);
    return `
      <label class="clinic-picker-item ${checked ? 'is-selected' : ''}">
        <input type="checkbox" class="clinic-picker-checkbox" data-cln="${escapeHtml(c.cln)}" ${checked ? 'checked' : ''}>
        <span class="clinic-picker-meta">
          <span class="clinic-picker-code">${escapeHtml(c.cln)}</span>
          <span class="clinic-picker-name">${escapeHtml(c.namecln || '-')}</span>
        </span>
      </label>
    `;
  }).join('');

  el.clinicPickerGrid.querySelectorAll('.clinic-picker-checkbox').forEach((cb) => {
    cb.addEventListener('change', () => {
      const code = cb.dataset.cln;
      if (!code) return;
      const currentSet = getActiveClinicSet();
      if (cb.checked) {
        currentSet.add(code);
      } else {
        currentSet.delete(code);
      }
      cb.closest('.clinic-picker-item')?.classList.toggle('is-selected', cb.checked);
      updateClinicFilterBadge();
    });
  });

  updateClinicFilterBadge();
}

function applyClinicsByStageFromServer(mapObj) {
  STAGE_ORDER.forEach((st) => {
    const arr = Array.isArray(mapObj?.[st]) ? mapObj[st] : [];
    state.clinicsByStage[st] = new Set(arr);
  });
}

async function loadClinicFilterList(forceReload = false) {
  if (state.clinicsLoaded && !forceReload) {
    renderClinicPicker();
    return;
  }
  if (el.clinicFilterError) el.clinicFilterError.hidden = true;
  if (el.clinicPickerGrid) {
    el.clinicPickerGrid.innerHTML = '<div class="empty-cell">กำลังโหลดรายชื่อคลินิกจากตาราง cln...</div>';
  }
  try {
    const { data } = await apiFetch('/api/extract/clinics');
    state.clinicList = Array.isArray(data?.clinics) ? data.clinics : [];
    applyClinicsByStageFromServer(data?.clinicsByStage || {});
    state.clinicFilterUpdatedAt = data?.updatedAt || null;
    state.clinicsLoaded = true;
    renderClinicPicker();
  } catch (err) {
    if (el.clinicFilterError) {
      el.clinicFilterError.textContent = `โหลดรายชื่อคลินิกไม่สำเร็จ: ${err.message}`;
      el.clinicFilterError.hidden = false;
    }
    if (el.clinicPickerGrid) {
      el.clinicPickerGrid.innerHTML = '<div class="empty-cell text-danger">ไม่สามารถเชื่อมต่อฐานข้อมูลเพื่อดึงตาราง cln ได้</div>';
    }
  }
}

el.clinicStagePills.forEach((pill) => {
  pill.addEventListener('click', () => {
    const st = pill.dataset.clinicStage;
    if (!st || st === state.activeClinicStage) return;
    state.activeClinicStage = st;
    renderClinicPicker();
  });
});

function selectQueryStage(stage) {
  state.activeQueryStage = stage;
  el.subtabBtns.forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.stage === stage));
  });

  const isClinicTab = stage === 'CLINIC_FILTER';
  if (el.querySqlEditorView) el.querySqlEditorView.hidden = isClinicTab;
  if (el.queryClinicFilterView) el.queryClinicFilterView.hidden = !isClinicTab;
  if (el.queryPreviewCard) el.queryPreviewCard.hidden = isClinicTab;

  if (isClinicTab) {
    loadClinicFilterList(false);
    updateClinicFilterBadge();
    return;
  }

  const q = state.queries[stage];
  if (!q) return;

  el.sqlEditor.value = q.sql || '';
  el.queryStageDesc.textContent = q.description || '';
  el.queryUpdatedAt.textContent = q.updatedAt ? `แก้ไขล่าสุด: ${fmtDateTime(q.updatedAt)}` : 'ใช้ค่าเริ่มต้นจากระบบ';
  el.queryCustomBadge.textContent = q.isCustom ? 'Custom SQL' : 'Default SQL';
  el.queryCustomBadge.className = `badge ${q.isCustom ? 'badge-warning' : 'badge-neutral'}`;
  el.previewError.hidden = true;

  const isUpdateQuery = stage === 'ER_TRIAGE' || q.query_type === 'UPDATE';
  el.btnPreviewSql.textContent = isUpdateQuery ? 'ทดสอบ UPDATE (Dry-Run)' : 'Preview (LIMIT 10)';
  el.sqlEditor.placeholder = isUpdateQuery ? 'UPDATE ...' : 'SELECT ...';
  syncSqlEditorLayout();
}

if (el.clinicFilterSearch) {
  el.clinicFilterSearch.addEventListener('input', renderClinicPicker);
}

if (el.btnClinicSelectVisible) {
  el.btnClinicSelectVisible.addEventListener('click', () => {
    const activeSet = getActiveClinicSet();
    getFilteredClinics().forEach((c) => activeSet.add(c.cln));
    renderClinicPicker();
  });
}

if (el.btnClinicClearAll) {
  el.btnClinicClearAll.addEventListener('click', () => {
    getActiveClinicSet().clear();
    renderClinicPicker();
  });
}

if (el.btnClinicCopyOpd) {
  el.btnClinicCopyOpd.addEventListener('click', async () => {
    const selected = Array.from(getActiveClinicSet());
    const ok = await confirmAction(
      'ใช้ชุดคลินิกนี้กับทุกจุดบริการ (SCR–DRUG)?',
      selected.length > 0
        ? `จะคัดลอกและบันทึกคลินิกที่เลือก ${selected.length} คลินิกไปยัง SCR, PE, LAB, XRAY และ DRUG (ไม่กระทบ ER_TRIAGE)`
        : 'จะล้างการกรองคลินิกของ SCR, PE, LAB, XRAY และ DRUG ทั้งหมด (ดึงทุกคลินิก และไม่กระทบ ER_TRIAGE)'
    );
    if (!ok) return;

    el.btnClinicCopyOpd.disabled = true;
    try {
      const clinicsByStage = {};
      STAGE_ORDER.forEach((st) => {
        clinicsByStage[st] = selected;
      });
      const res = await apiFetch('/api/extract/options', {
        method: 'PUT',
        body: JSON.stringify({ clinicsByStage })
      });
      applyClinicsByStageFromServer(res.data?.clinicsByStage || {});
      state.clinicFilterUpdatedAt = res.data?.updatedAt || new Date().toISOString();
      renderClinicPicker();
      showToast(
        selected.length > 0
          ? `บันทึกชุดคลินิก (${selected.length} คลินิก) ให้ SCR–DRUG เรียบร้อยแล้ว`
          : 'ล้างการกรองคลินิกให้ SCR–DRUG เรียบร้อยแล้ว'
      );
    } catch (err) {
      showToast(`บันทึกชุดคลินิกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      el.btnClinicCopyOpd.disabled = false;
    }
  });
}

if (el.btnClinicReload) {
  el.btnClinicReload.addEventListener('click', () => loadClinicFilterList(true));
}

if (el.btnClinicSave) {
  el.btnClinicSave.addEventListener('click', async () => {
    const activeStage = state.activeClinicStage || 'SCR';
    el.btnClinicSave.disabled = true;
    try {
      const selected = Array.from(getActiveClinicSet());
      const res = await apiFetch('/api/extract/options', {
        method: 'PUT',
        body: JSON.stringify({ stage: activeStage, selectedClinics: selected })
      });
      applyClinicsByStageFromServer(res.data?.clinicsByStage || {});
      state.clinicFilterUpdatedAt = res.data?.updatedAt || new Date().toISOString();
      updateClinicFilterBadge();
      showToast(res.message || `บันทึกคลินิกของ ${activeStage} เรียบร้อยแล้ว`);
    } catch (err) {
      showToast(`บันทึกการเลือกคลินิกไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      el.btnClinicSave.disabled = false;
    }
  });
}

el.subtabBtns.forEach((btn) => {
  btn.addEventListener('click', () => selectQueryStage(btn.dataset.stage));
});

el.sqlEditor.addEventListener('input', syncSqlEditorLayout);

if (el.btnFormatSql) {
  el.btnFormatSql.addEventListener('click', () => {
    const raw = el.sqlEditor.value;
    if (!raw.trim()) {
      showToast('ไม่มีคำสั่ง SQL สำหรับจัดรูปแบบ', 'warning');
      return;
    }
    el.sqlEditor.value = formatSqlQuery(raw);
    syncSqlEditorLayout();
    showToast('จัดรูปแบบ SQL เรียบร้อยแล้ว');
  });
}

// Support Tab key inside SQL textarea
el.sqlEditor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = el.sqlEditor.selectionStart;
    const end = el.sqlEditor.selectionEnd;
    el.sqlEditor.value = el.sqlEditor.value.substring(0, start) + '  ' + el.sqlEditor.value.substring(end);
    el.sqlEditor.selectionStart = el.sqlEditor.selectionEnd = start + 2;
    syncSqlEditorLayout();
  }
});

el.btnPreviewSql.addEventListener('click', async () => {
  const stage = state.activeQueryStage;
  el.btnPreviewSql.disabled = true;
  el.previewError.hidden = true;
  el.previewMeta.textContent = stage === 'ER_TRIAGE'
    ? 'กำลังทดสอบ UPDATE (Dry-Run / Rollback)...'
    : 'กำลังรัน Preview (LIMIT 10)...';

  try {
    const startDate = state.startDate || state.date;
    const endDate = state.endDate || state.date;
    const { data } = await apiFetch(`/api/queries/${stage.toLowerCase()}/preview`, {
      method: 'POST',
      body: JSON.stringify({
        date: state.date,
        startDate,
        endDate,
        sql: el.sqlEditor.value
      })
    });
    const rangeText = data.dateLabel || data.date;
    el.previewMeta.textContent = data.query_type === 'UPDATE'
      ? `ทดสอบ UPDATE (Dry-Run / Rollback) ช่วง ${rangeText}: ตรงเงื่อนไข ${fmtNum(data.affectedRows)} แถว, จะอัปเดต ${fmtNum(data.changedRows)} แถว (${data.durationMs} ms)`
      : `พบ ${data.rowCount} แถว (LIMIT 10) สำหรับช่วง ${rangeText} ใช้เวลา ${data.durationMs} ms`;

    if (!data.columns.length) {
      el.previewThead.innerHTML = '';
      el.previewTbody.innerHTML = '<tr><td class="empty-cell">ไม่พบคอลัมน์ผลลัพธ์</td></tr>';
    } else {
      el.previewThead.innerHTML = `<tr>${data.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr>`;
      if (data.rows.length === 0) {
        el.previewTbody.innerHTML = `<tr><td colspan="${data.columns.length}" class="empty-cell">Query ทำงานถูกต้อง แต่ไม่พบข้อมูลในช่วง ${escapeHtml(rangeText)}</td></tr>`;
      } else {
        el.previewTbody.innerHTML = data.rows
          .map(
            (row) =>
              `<tr>${data.columns
                .map((c) => `<td data-label="${escapeHtml(c)}">${escapeHtml(row[c] ?? 'NULL')}</td>`)
                .join('')}</tr>`
          )
          .join('');
      }
    }
  } catch (err) {
    el.previewError.textContent = `Preview ล้มเหลว: ${err.message}`;
    el.previewError.hidden = false;
    el.previewMeta.textContent = 'เกิดข้อผิดพลาดในการทดสอบ Query';
  } finally {
    el.btnPreviewSql.disabled = false;
  }
});

el.btnSaveSql.addEventListener('click', async () => {
  const stage = state.activeQueryStage;
  el.btnSaveSql.disabled = true;
  try {
    const res = await apiFetch(`/api/queries/${stage.toLowerCase()}`, {
      method: 'PUT',
      body: JSON.stringify({ sql: el.sqlEditor.value })
    });
    state.queries[stage] = res.data;
    selectQueryStage(stage);
    showToast(res.message || `บันทึก SQL ของ ${stage} เรียบร้อยแล้ว`);
  } catch (err) {
    showToast(`บันทึก SQL ไม่สำเร็จ: ${err.message}`, 'error');
  } finally {
    el.btnSaveSql.disabled = false;
  }
});

el.btnResetSql.addEventListener('click', async () => {
  const stage = state.activeQueryStage;
  const ok = await confirmAction(
    `กู้คืน SQL เริ่มต้นของ ${stage}?`,
    `การแก้ไขที่บันทึกไว้สำหรับจุดบริการ ${stage} จะถูกแทนที่ด้วย SQL เริ่มต้นของระบบ`
  );
  if (!ok) return;

  try {
    const res = await apiFetch(`/api/queries/${stage.toLowerCase()}/reset`, {
      method: 'POST'
    });
    state.queries[stage] = res.data;
    selectQueryStage(stage);
    showToast(res.message || `กู้คืน SQL เริ่มต้นของ ${stage} แล้ว`);
  } catch (err) {
    showToast(`กู้คืน SQL ไม่สำเร็จ: ${err.message}`, 'error');
  }
});

/* ==================== EXTRACT OPTIONS (SCR-DRUG & AUTO-DELETE ANOMALIES) ==================== */
if (!SUPPORTS_NATIVE_SWITCH && el.switchCompleteScrDrug) {
  el.switchCompleteScrDrug.classList.add('switch-fallback');
  el.switchCompleteScrDrug.setAttribute('role', 'switch');
}
if (!SUPPORTS_NATIVE_SWITCH && el.switchAutoDeleteAnomalies) {
  el.switchAutoDeleteAnomalies.classList.add('switch-fallback');
  el.switchAutoDeleteAnomalies.setAttribute('role', 'switch');
}

function renderExtractOptions(enabled) {
  state.completeScrToDrugOnly = Boolean(enabled);
  if (el.switchCompleteScrDrug) {
    el.switchCompleteScrDrug.checked = state.completeScrToDrugOnly;
  }
  if (el.extractCompleteBar) {
    el.extractCompleteBar.classList.toggle('is-active', state.completeScrToDrugOnly);
  }
  if (el.badgeCompleteScrDrug) {
    el.badgeCompleteScrDrug.textContent = state.completeScrToDrugOnly
      ? 'เปิดอยู่ (เฉพาะครบ SCR + DRUG)'
      : 'ปิดอยู่ (ดึงทุก VN)';
    el.badgeCompleteScrDrug.className = `badge ${state.completeScrToDrugOnly ? 'badge-success' : 'badge-neutral'}`;
  }
}

function renderAutoDeleteAnomaliesOption(enabled) {
  state.autoDeleteAnomalies = Boolean(enabled);
  if (el.switchAutoDeleteAnomalies) {
    el.switchAutoDeleteAnomalies.checked = state.autoDeleteAnomalies;
  }
  if (el.autoDeleteAnomalyBar) {
    el.autoDeleteAnomalyBar.classList.toggle('is-active', state.autoDeleteAnomalies);
  }
  if (el.badgeAutoDeleteAnomalies) {
    el.badgeAutoDeleteAnomalies.textContent = state.autoDeleteAnomalies
      ? 'เปิดอยู่ (ลบอัตโนมัติ)'
      : 'ปิดอยู่';
    el.badgeAutoDeleteAnomalies.className = `badge ${state.autoDeleteAnomalies ? 'badge-success' : 'badge-neutral'}`;
  }
}

async function loadExtractOptions() {
  try {
    const { data } = await apiFetch('/api/extract/options');
    renderExtractOptions(Boolean(data?.completeScrToDrugOnly));
    renderAutoDeleteAnomaliesOption(Boolean(data?.autoDeleteAnomalies));
  } catch {
    // Ignore if unavailable before auth
  }
}

if (el.switchCompleteScrDrug) {
  el.switchCompleteScrDrug.addEventListener('change', async () => {
    const wantOn = el.switchCompleteScrDrug.checked;
    el.switchCompleteScrDrug.disabled = true;
    try {
      const res = await apiFetch('/api/extract/options', {
        method: 'PUT',
        body: JSON.stringify({ completeScrToDrugOnly: wantOn })
      });
      renderExtractOptions(Boolean(res.data?.completeScrToDrugOnly));
      showToast(res.message || 'บันทึกการตั้งค่าการกรองเรียบร้อยแล้ว');
    } catch (err) {
      renderExtractOptions(!wantOn);
      showToast(`บันทึกการตั้งค่าไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      el.switchCompleteScrDrug.disabled = false;
    }
  });
}

if (el.switchAutoDeleteAnomalies) {
  el.switchAutoDeleteAnomalies.addEventListener('change', async () => {
    const wantOn = el.switchAutoDeleteAnomalies.checked;
    el.switchAutoDeleteAnomalies.disabled = true;
    try {
      const res = await apiFetch('/api/extract/options', {
        method: 'PUT',
        body: JSON.stringify({ autoDeleteAnomalies: wantOn })
      });
      renderAutoDeleteAnomaliesOption(Boolean(res.data?.autoDeleteAnomalies));

      if (wantOn) {
        const startDate = state.startDate || state.date;
        const endDate = state.endDate || state.date;
        const cleanRes = await apiFetch('/api/extract/cleanup-anomalies', {
          method: 'POST',
          body: JSON.stringify({ startDate, endDate })
        });
        const deleted = Number(cleanRes.data?.deletedRows || 0);
        showToast(
          deleted > 0
            ? `เปิด Auto ลบเวลาผิดปกติแล้ว และลบรายการผิดปกติทันที ${fmtNum(deleted)} รายการ`
            : 'เปิด Auto ลบเวลาผิดปกติแล้ว (ไม่พบรายการผิดปกติในช่วงวันที่นี้)'
        );
        await Promise.all([
          loadDashboard(),
          loadCliLogs('EXTRACT', el.extractCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งดึงข้อมูล...)')
        ]);
      } else {
        showToast(res.message || 'ปิดโหมดลบรายการเวลาผิดปกติอัตโนมัติแล้ว');
      }
    } catch (err) {
      renderAutoDeleteAnomaliesOption(!wantOn);
      showToast(`บันทึกการตั้งค่าไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      el.switchAutoDeleteAnomalies.disabled = false;
    }
  });
}

/* ==================== AUTO-SCHEDULER ==================== */
let schedulerLiveTimer = null;

if (!SUPPORTS_NATIVE_SWITCH && el.schedulerEnabledSwitch) {
  el.schedulerEnabledSwitch.classList.add('switch-fallback');
  el.schedulerEnabledSwitch.setAttribute('role', 'switch');
}

function renderSchedulerStatus(data) {
  if (!data) return;
  const { config, runtime, history } = data;

  el.schedulerEnabledSwitch.checked = Boolean(config.enabled);
  el.schedulerCard.classList.toggle('is-enabled', Boolean(config.enabled));
  el.schedulerTime1.value = config.times?.[0] || '12:00';
  el.schedulerTime2.value = config.times?.[1] || '';
  el.schedulerContinuePartial.checked = Boolean(config.continueOnPartialFailure);

  // Header badge
  if (config.enabled) {
    el.schedulerHeaderPill.hidden = false;
    el.schedulerHeaderPill.className = `status-pill ${runtime.isRunning ? 'status-neutral' : 'status-ok'}`;
    el.schedulerHeaderText.textContent = runtime.isRunning
      ? `Auto: กำลังรัน (${runtime.currentStep})`
      : `Auto: ${config.times.join(', ')}`;
  } else {
    el.schedulerHeaderPill.hidden = true;
  }

  // Status badge inside scheduler card
  if (runtime.isRunning) {
    const stepText =
      runtime.currentStep === 'EXTRACTING'
        ? 'กำลังทำงาน: Step 1 ดึงข้อมูล (Run All)...'
        : 'กำลังทำงาน: Step 2 ส่งข้อมูล MOPH-ERP...';
    el.schedulerStatusBadge.textContent = stepText;
    el.schedulerStatusBadge.className = 'badge badge-warning';
    el.btnRunPipelineNow.disabled = true;
    startSchedulerLiveWatch();
  } else {
    el.btnRunPipelineNow.disabled = false;
    stopSchedulerLiveWatch();
    if (config.enabled) {
      el.schedulerStatusBadge.textContent = 'เปิดใช้งานอัตโนมัติ';
      el.schedulerStatusBadge.className = 'badge badge-success';
    } else {
      el.schedulerStatusBadge.textContent = 'ปิดใช้งาน';
      el.schedulerStatusBadge.className = 'badge badge-neutral';
    }
  }

  if (config.enabled && runtime.nextRun) {
    el.schedulerNextRun.textContent = `รอบถัดไป: ${runtime.nextRun.label} (เวลาเซิร์ฟเวอร์: ${runtime.serverTimeBangkok?.hhmm || '-'} น.)`;
  } else {
    el.schedulerNextRun.textContent = config.updatedAt
      ? `อัปเดตล่าสุด: ${fmtDateTime(config.updatedAt)}`
      : 'เปิด Switch ด้านบนเพื่อให้ระบบดึงและส่งข้อมูลอัตโนมัติทุกวัน';
  }

  // History table
  const list = history || [];
  if (list.length === 0) {
    el.schedulerHistoryTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">ยังไม่มีประวัติการทำงานอัตโนมัติ</td></tr>';
  } else {
    el.schedulerHistoryTbody.innerHTML = list.map((item) => {
      const s1 = item.step1 || {};
      const s2 = item.step2 || {};
      const s1Badge = s1.failedCount > 0 ? 'badge-warning' : 'badge-success';
      const s1Text = `+${fmtNum(s1.totalInserted || 0)} / ~${fmtNum(s1.totalUpdated || 0)}${s1.failedCount ? ` (พลาด ${s1.failedCount})` : ''}`;

      let s2Html = '';
      if (s2.skipped) {
        s2Html = `<span class="badge badge-warning" title="${escapeHtml(s2.reason || '')}">ข้ามการส่ง</span>`;
      } else if (s2.ok) {
        s2Html = `<span class="badge badge-success">HTTP ${s2.httpStatus}</span>`;
      } else {
        s2Html = `<span class="badge badge-danger" title="${escapeHtml(s2.errorMessage || '')}">${s2.httpStatus ? `HTTP ${s2.httpStatus}` : 'ERR'}</span>`;
      }

      const modeText = item.trigger === 'schedule' ? `Auto (${item.slot})` : 'Manual Run';
      const totalSec = ((item.totalDurationMs || 0) / 1000).toFixed(1);

      return `
        <tr>
          <td data-label="เวลาเริ่ม">${escapeHtml(fmtDateTime(item.startedAt))}</td>
          <td data-label="รอบ / โหมด"><span class="badge badge-info">${escapeHtml(modeText)}</span></td>
          <td data-label="วันที่ข้อมูล"><code>${escapeHtml(item.date)}</code></td>
          <td data-label="Step 1"><span class="badge ${s1Badge}">${s1Text}</span></td>
          <td data-label="Step 2">${s2Html}</td>
          <td data-label="เวลารวม (วินาที)" class="num">${totalSec} s</td>
        </tr>
      `;
    }).join('');
  }
}

async function loadSchedulerStatus() {
  try {
    const { data } = await apiFetch('/api/scheduler/status');
    renderSchedulerStatus(data);
  } catch (err) {
    // Silent if not logged in yet
  }
}

function startSchedulerLiveWatch() {
  if (schedulerLiveTimer) return;
  schedulerLiveTimer = setInterval(async () => {
    await loadCliLogs('', el.schedulerCliLog, 'กำลังรัน Pipeline...');
    try {
      const { data } = await apiFetch('/api/scheduler/status');
      renderSchedulerStatus(data);
      if (!data.runtime.isRunning) {
        await Promise.all([loadDashboard(), loadSubmitHistory()]);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, 1500);
}

function stopSchedulerLiveWatch() {
  if (schedulerLiveTimer) {
    clearInterval(schedulerLiveTimer);
    schedulerLiveTimer = null;
  }
}

function collectSchedulerTimes() {
  const times = [];
  if (el.schedulerTime1.value) times.push(el.schedulerTime1.value);
  if (el.schedulerTime2.value) times.push(el.schedulerTime2.value);
  return times;
}

async function saveSchedulerSettings(enabledOverride = null) {
  el.btnSaveScheduler.disabled = true;
  el.schedulerEnabledSwitch.disabled = true;
  try {
    const enabled = enabledOverride !== null ? enabledOverride : el.schedulerEnabledSwitch.checked;
    const res = await apiFetch('/api/scheduler/config', {
      method: 'PUT',
      body: JSON.stringify({
        enabled,
        times: collectSchedulerTimes(),
        continueOnPartialFailure: el.schedulerContinuePartial.checked
      })
    });
    renderSchedulerStatus(res.data);
    showToast(res.message || 'บันทึกการตั้งค่าเวลาอัตโนมัติเรียบร้อยแล้ว');
  } catch (err) {
    showToast(`บันทึกการตั้งค่าไม่สำเร็จ: ${err.message}`, 'error');
    await loadSchedulerStatus();
  } finally {
    el.btnSaveScheduler.disabled = false;
    el.schedulerEnabledSwitch.disabled = false;
  }
}

el.schedulerEnabledSwitch.addEventListener('change', () => {
  saveSchedulerSettings(el.schedulerEnabledSwitch.checked);
});

el.schedulerConfigForm.addEventListener('submit', (e) => {
  e.preventDefault();
  saveSchedulerSettings();
});

el.btnRunPipelineNow.addEventListener('click', async () => {
  const ok = await confirmAction(
    `ทดสอบรัน Pipeline ทันทีสำหรับวันที่ ${state.date}?`,
    `ระบบจะรัน Step 1 (Run All ดึงข้อมูลทั้ง 5 จุดบริการ) จนเสร็จ แล้วรัน Step 2 (ส่งข้อมูลเข้า MOPH-ERP) ต่ออัตโนมัติ`
  );
  if (!ok) return;

  el.btnRunPipelineNow.disabled = true;
  try {
    const { data } = await apiFetch('/api/scheduler/run-now', {
      method: 'POST',
      body: JSON.stringify({ date: state.date })
    });
    showToast(data.message || 'เริ่มรัน Pipeline แล้ว');
    startSchedulerLiveWatch();
    await loadSchedulerStatus();
  } catch (err) {
    showToast(`ไม่สามารถเริ่มรัน Pipeline ได้: ${err.message}`, 'error');
    el.btnRunPipelineNow.disabled = false;
  }
});

el.btnRefreshSchedulerLogs.addEventListener('click', () => {
  loadCliLogs('', el.schedulerCliLog, 'ยังไม่มีรายการ Log (รอถึงเวลาตั้งไว้ หรือกดทดสอบรัน Pipeline...)');
});

el.btnRefreshScheduler.addEventListener('click', loadSchedulerStatus);

/* ==================== AUTO-SUBMIT MOPH-ERP ==================== */
function resolveSubmitUrl(baseUrl, pathTemplate, dateStr) {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const cleanPath = String(pathTemplate || '/auto-submit/date/{date}').trim();
  return `${cleanBase}${cleanPath.replace(/\{(?:date|YYYY-MM-DD)\}/g, dateStr)}`;
}

async function loadMophConfig() {
  try {
    const { data } = await apiFetch('/api/moph/config');
    state.mophBaseUrl = data.baseUrl;
    state.mophPathTemplate = data.pathTemplate || '/auto-submit/date/{date}';
    state.mophTimeoutMs = data.timeoutMs || 60000;

    el.mophBaseUrlInput.value = state.mophBaseUrl;
    el.mophPathTemplateInput.value = state.mophPathTemplate;
    el.mophTimeoutInput.value = state.mophTimeoutMs;
    el.mophApiBadge.textContent = data.isCustom ? 'Custom API' : 'Default API';
    el.mophApiBadge.className = `badge ${data.isCustom ? 'badge-warning' : 'badge-neutral'}`;
    el.mophApiUpdatedAt.textContent = data.updatedAt
      ? `แก้ไขล่าสุด: ${fmtDateTime(data.updatedAt)}`
      : 'ใช้ค่าเริ่มต้นจากระบบ';
    updateSubmitPreview();
  } catch (err) {
    showToast(`โหลดการตั้งค่า MOPH-ERP API ไม่สำเร็จ: ${err.message}`, 'error');
  }
}

el.mophBaseUrlInput.addEventListener('input', () => {
  el.submitTargetUrl.textContent = resolveSubmitUrl(
    el.mophBaseUrlInput.value,
    el.mophPathTemplateInput.value,
    state.date
  );
});

el.mophPathTemplateInput.addEventListener('input', () => {
  el.submitTargetUrl.textContent = resolveSubmitUrl(
    el.mophBaseUrlInput.value,
    el.mophPathTemplateInput.value,
    state.date
  );
});

el.mophConfigForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.btnSaveMophApi.disabled = true;
  try {
    const res = await apiFetch('/api/moph/config', {
      method: 'PUT',
      body: JSON.stringify({
        baseUrl: el.mophBaseUrlInput.value.trim(),
        pathTemplate: el.mophPathTemplateInput.value.trim(),
        timeoutMs: Number(el.mophTimeoutInput.value || 60000)
      })
    });
    showToast(res.message || 'บันทึกการตั้งค่า API เรียบร้อยแล้ว');
    await loadMophConfig();
  } catch (err) {
    showToast(`บันทึกการตั้งค่า API ไม่สำเร็จ: ${err.message}`, 'error');
  } finally {
    el.btnSaveMophApi.disabled = false;
  }
});

el.btnResetMophApi.addEventListener('click', async () => {
  const ok = await confirmAction(
    'คืนค่าเริ่มต้น MOPH-ERP API?',
    'ระบบจะกลับไปใช้ URL และ Path เริ่มต้นที่กำหนดไว้ใน Environment'
  );
  if (!ok) return;

  el.btnResetMophApi.disabled = true;
  try {
    const res = await apiFetch('/api/moph/config/reset', { method: 'POST' });
    showToast(res.message || 'คืนค่าเริ่มต้น API เรียบร้อยแล้ว');
    await loadMophConfig();
  } catch (err) {
    showToast(`คืนค่าเริ่มต้น API ไม่สำเร็จ: ${err.message}`, 'error');
  } finally {
    el.btnResetMophApi.disabled = false;
  }
});

function updateSubmitPreview() {
  const start = state.startDate || state.date;
  const end = state.endDate || state.date;
  const dateToken = start === end ? start : `{${start} .. ${end}}`;
  el.submitTargetUrl.textContent = resolveSubmitUrl(
    state.mophBaseUrl,
    state.mophPathTemplate,
    dateToken
  );

  if (!state.summary) {
    el.submitStageSummary.innerHTML = '<span class="muted-text">ยังไม่ได้โหลดสรุปข้อมูลของวันที่เลือก</span>';
    el.submitAnomalyWarning.hidden = true;
    return;
  }

  const ov = state.summary.overall;
  if (ov.anomaly_count > 0) {
    el.submitAnomalyWarning.textContent = `คำเตือน: พบรายการเวลาผิดปกติ (NULL หรือติดลบ) จำนวน ${fmtNum(ov.anomaly_count)} รายการในวันที่ ${state.date} แนะนำให้ตรวจสอบก่อนส่งข้อมูล`;
    el.submitAnomalyWarning.hidden = false;
  } else {
    el.submitAnomalyWarning.hidden = true;
  }

  const totalPill = `
    <div class="stage-pill-item">
      <span class="badge badge-info">ยอดวันที่ ${escapeHtml(state.date)}</span>
      <strong>${fmtNum(ov.total_rows)} แถว (${fmtNum(ov.distinct_vn)} VN)</strong>
    </div>
  `;
  const stagePills = state.summary.stages
    .map(
      (s) => `
      <div class="stage-pill-item">
        <span class="badge ${s.total_rows > 0 ? 'badge-success' : 'badge-neutral'}">${escapeHtml(s.stage_code)}</span>
        <span>${fmtNum(s.total_rows)} แถว</span>
      </div>
    `
    )
    .join('');

  el.submitStageSummary.innerHTML = totalPill + stagePills;
}

el.btnSubmitMophRange.addEventListener('click', async () => {
  const startDate = el.rangeStartDate.value;
  const endDate = el.rangeEndDate.value;
  if (!startDate || !endDate) {
    showToast('กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด', 'warning');
    return;
  }
  if (startDate > endDate) {
    showToast('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
    return;
  }

  const dayDiff = Math.floor((new Date(endDate) - new Date(startDate)) / 86400000) + 1;
  const rangeText = startDate === endDate ? `วันที่ ${startDate}` : `วันที่ ${startDate} ถึง ${endDate} (รวม ${dayDiff} วัน)`;
  const ok = await confirmAction(
    `ยืนยันส่งข้อมูลเข้า MOPH-ERP (${dayDiff} วัน)?`,
    `ระบบจะส่งคำขอ POST ${rangeText} ไปยัง ${state.mophBaseUrl}`
  );
  if (!ok) return;

  el.btnSubmitMophRange.disabled = true;
  el.btnSubmitMophRange.textContent = 'กำลังส่งข้อมูล...';

  const stopPolling = startCliLogPolling(
    'MOPH-SUBMIT',
    el.submitCliLog,
    'กำลังส่งข้อมูลช่วงวันที่ไปยัง MOPH-ERP...'
  );

  try {
    const res = await fetch('/api/moph/submit-range', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ startDate, endDate })
    });
    const payload = await res.json();
    const d = payload.data;

    if (d) {
      el.submitLatestResult.hidden = false;
      el.submitResStatus.textContent =
        d.failedCount === 0
          ? `สำเร็จ ${d.successCount}/${d.totalDays} วัน`
          : `สำเร็จ ${d.successCount} / พลาด ${d.failedCount} วัน`;
      el.submitResStatus.className = `badge ${d.failedCount === 0 ? 'badge-success' : 'badge-danger'}`;
      el.submitResDuration.textContent = `${fmtNum(d.durationMs)} ms`;

      const failedDays = (d.results || []).filter((r) => !r.ok);
      if (el.submitErrorBanner) {
        if (failedDays.length > 0) {
          const firstErr = failedDays[0];
          const errMsg = firstErr.errorMessage || `HTTP ${firstErr.httpStatus || 'ERR'}`;
          const hintHtml = firstErr.errorHint
            ? `<div class="muted-text" style-hint="1"><strong>คำแนะนำ:</strong> ${escapeHtml(firstErr.errorHint)}</div>`
            : '';
          el.submitErrorBanner.innerHTML = `
            <strong>สาเหตุที่ส่งไม่สำเร็จ (${escapeHtml(firstErr.date)}):</strong>
            <code>${escapeHtml(errMsg)}</code>
            ${hintHtml}
          `;
          el.submitErrorBanner.hidden = false;
        } else {
          el.submitErrorBanner.hidden = true;
        }
      }

      el.submitResBody.textContent = JSON.stringify(
        {
          startDate: d.startDate,
          endDate: d.endDate,
          totalDays: d.totalDays,
          successCount: d.successCount,
          failedCount: d.failedCount,
          days: (d.results || []).map((r) => ({
            date: r.date,
            httpStatus: r.httpStatus,
            ok: r.ok,
            durationMs: r.durationMs,
            error: r.errorMessage || undefined,
            hint: r.errorHint || undefined
          }))
        },
        null,
        2
      );

      if (d.failedCount === 0) {
        showToast(`ส่งข้อมูล ${rangeText} เข้า MOPH-ERP สำเร็จ`);
      } else {
        const firstMsg = failedDays[0]?.errorMessage || 'กรุณาตรวจสอบรายละเอียดด้านล่าง';
        showToast(`ส่งข้อมูลไม่สำเร็จ (${d.failedCount}/${d.totalDays} วัน): ${firstMsg}`, 'error');
      }
      await loadSubmitHistory();
    } else {
      showToast(payload.error || 'ส่งข้อมูลช่วงวันที่ไม่สำเร็จ', 'error');
    }
  } catch (err) {
    showToast(`เกิดข้อผิดพลาดขณะส่งข้อมูลช่วงวันที่: ${err.message}`, 'error');
  } finally {
    stopPolling();
    await loadCliLogs('MOPH-SUBMIT', el.submitCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งส่งข้อมูล...)');
    el.btnSubmitMophRange.disabled = false;
    el.btnSubmitMophRange.textContent = 'ส่งข้อมูลช่วงวันที่';
  }
});

async function loadSubmitHistory() {
  try {
    const { data } = await apiFetch('/api/moph/history');
    if (data.baseUrl) state.mophBaseUrl = data.baseUrl;
    if (data.pathTemplate) state.mophPathTemplate = data.pathTemplate;
    updateSubmitPreview();

    const list = data.history || [];
    const emptyHtml = '<tr><td colspan="6" class="empty-cell">ยังไม่มีประวัติการส่งข้อมูล</td></tr>';
    if (list.length === 0) {
      if (el.historyTbody) el.historyTbody.innerHTML = emptyHtml;
      if (el.dashboardHistoryTbody) el.dashboardHistoryTbody.innerHTML = emptyHtml;
      return;
    }

    const rowsHtml = list.map((item) => {
      const respStr = item.errorMessage
        ? item.errorMessage
        : typeof item.responseBody === 'string'
          ? item.responseBody
          : JSON.stringify(item.responseBody);
      const shortResp = respStr.length > 140 ? `${respStr.slice(0, 140)}…` : respStr;
      const respClass = item.ok ? '' : 'text-danger';

      return `
        <tr>
          <td data-label="เวลาที่ส่ง">${escapeHtml(fmtDateTime(item.submittedAt))}</td>
          <td data-label="วันที่ข้อมูล"><code>${escapeHtml(item.date)}</code></td>
          <td data-label="จำนวนแถว" class="num">${item.recordCount !== null ? fmtNum(item.recordCount) : '-'}</td>
          <td data-label="HTTP Status">
            <span class="badge ${item.ok ? 'badge-success' : 'badge-danger'}">
              ${item.httpStatus ? `HTTP ${item.httpStatus}` : 'ERR'}
            </span>
          </td>
          <td data-label="เวลาที่ใช้ (ms)" class="num">${fmtNum(item.durationMs)}</td>
          <td data-label="ผลลัพธ์" title="${escapeHtml(item.errorHint ? `${respStr} — ${item.errorHint}` : respStr)}"><code class="${respClass}">${escapeHtml(shortResp || '-')}</code></td>
        </tr>
      `;
    }).join('');

    if (el.historyTbody) el.historyTbody.innerHTML = rowsHtml;
    if (el.dashboardHistoryTbody) el.dashboardHistoryTbody.innerHTML = rowsHtml;
  } catch (err) {
    showToast(`โหลดประวัติการส่งไม่สำเร็จ: ${err.message}`, 'error');
  }
}

el.btnRefreshHistory.addEventListener('click', loadSubmitHistory);
if (el.btnRefreshDashboardHistory) {
  el.btnRefreshDashboardHistory.addEventListener('click', loadSubmitHistory);
}

/* ==================== CLI LOGS ==================== */
function startCliLogPolling(tag, targetEl, emptyText, intervalMs = 700) {
  let stopped = false;
  const tick = () => {
    if (!stopped) loadCliLogs(tag, targetEl, emptyText);
  };
  const initTimer = setTimeout(tick, 150);
  const pollTimer = setInterval(tick, intervalMs);
  return () => {
    stopped = true;
    clearTimeout(initTimer);
    clearInterval(pollTimer);
  };
}

async function loadCliLogs(tag, targetEl, emptyText) {
  if (!targetEl) return;
  try {
    const { data } = await apiFetch(`/api/logs?tag=${encodeURIComponent(tag)}&limit=80`);
    if (!data || data.length === 0) {
      targetEl.textContent = emptyText;
      return;
    }
    targetEl.textContent = data.map((item) => item.line).join('\n');
    targetEl.scrollTop = targetEl.scrollHeight;
  } catch {
    // Keep existing text if unavailable
  }
}

el.btnRefreshExtractLogs.addEventListener('click', () => {
  loadCliLogs('EXTRACT', el.extractCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งดึงข้อมูล...)');
});

el.btnRefreshSubmitLogs.addEventListener('click', () => {
  loadCliLogs('MOPH-SUBMIT', el.submitCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งส่งข้อมูล...)');
});

el.clearAllLogBtns.forEach((btn) => {
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await apiFetch('/api/logs', { method: 'DELETE' });
      if (el.extractCliLog) el.extractCliLog.textContent = 'ยังไม่มีรายการ Log (รอคำสั่งดึงข้อมูล...)';
      if (el.submitCliLog) el.submitCliLog.textContent = 'ยังไม่มีรายการ Log (รอคำสั่งส่งข้อมูล...)';
      if (el.schedulerCliLog) el.schedulerCliLog.textContent = 'ยังไม่มีรายการ Log (รอถึงเวลาตั้งไว้ หรือกดทดสอบรัน Pipeline...)';
      showToast('ล้าง CLI Log ทั้งหมดเรียบร้อยแล้ว');
    } catch (err) {
      showToast(`ล้าง CLI Log ไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      btn.disabled = false;
    }
  });
});

/* ==================== EXECUTIVE PUBLIC DASHBOARD ==================== */
function renderExecutiveHeatmap() {
  const summary = state.execSummary;
  const stageFilter = el.execHeatmapStageFilter?.value || 'ALL';
  const isBottleneck = state.execHeatmapMode === 'bottleneck';
  const threshold = state.execHeatmapThreshold;
  const thLabel = threshold === 60 ? '1 ชม.' : '30 นาที';
  const thShort = threshold === 60 ? '> 1 ชม.' : '> 30 น.';

  if (el.btnExecHmStandard) {
    el.btnExecHmStandard.classList.toggle('is-active', !isBottleneck);
    el.btnExecHmStandard.setAttribute('aria-pressed', String(!isBottleneck));
  }
  if (el.btnExecHmBottleneck) {
    el.btnExecHmBottleneck.classList.toggle('is-active', isBottleneck);
    el.btnExecHmBottleneck.setAttribute('aria-pressed', String(isBottleneck));
  }
  if (el.execHmThresholdGroup) el.execHmThresholdGroup.hidden = !isBottleneck;
  if (el.btnExecHmTh30) {
    el.btnExecHmTh30.classList.toggle('is-active', threshold === 30);
    el.btnExecHmTh30.setAttribute('aria-pressed', String(threshold === 30));
  }
  if (el.btnExecHmTh60) {
    el.btnExecHmTh60.classList.toggle('is-active', threshold === 60);
    el.btnExecHmTh60.setAttribute('aria-pressed', String(threshold === 60));
  }
  if (el.execHeatmapDesc) {
    el.execHeatmapDesc.textContent = isBottleneck
      ? `โหมดเจาะลึกคอขวด: แสดงจำนวนเคส (VN) ที่รอคอยเกิน ${thLabel} ในแต่ละคลินิกแยกรายชั่วโมง`
      : 'แสดงจำนวนผู้รับบริการ (VN) ในแต่ละคลินิกแบ่งเป็นรายชั่วโมง เพื่อวิเคราะห์ช่วงเวลาที่คนไข้กระจุกตัว (Peak Hours)';
  }
  if (el.execHmPeakHourLabel) {
    el.execHmPeakHourLabel.textContent = isBottleneck ? `ช่วงเวลาคอขวดสูงสุด (${thShort})` : 'ช่วงเวลาหนาแน่นสูงสุด (Peak Hour)';
  }
  if (el.execHmPeakClinicLabel) {
    el.execHmPeakClinicLabel.textContent = isBottleneck ? `คลินิกที่มีเคสคอขวดสูงสุด (${thShort})` : 'คลินิกที่หนาแน่นที่สุด';
  }
  if (el.execHmPeakCellLabel) {
    el.execHmPeakCellLabel.textContent = isBottleneck ? 'จุดคอขวดสูงสุด (คลินิก × ชม.)' : 'จุดกระจุกตัวสูงสุด (คลินิก × ชม.)';
  }
  if (el.execHmLegendLabel) el.execHmLegendLabel.textContent = isBottleneck ? `ระดับคอขวด (${thShort}):` : 'ความหนาแน่น:';
  if (el.execHmLegChipMax) el.execHmLegChipMax.textContent = isBottleneck ? 'คอขวดวิกฤต' : 'Peak Hour';
  if (el.execHmTotalCol) el.execHmTotalCol.textContent = isBottleneck ? `เกิน ${thShort.replace('> ', '')}` : 'รวม VN';
  if (el.execHmAvgCol) el.execHmAvgCol.textContent = isBottleneck ? 'เฉลี่ยเคสเกิน (น.)' : 'เฉลี่ย (น.)';
  if (el.execHeatmapLegend) el.execHeatmapLegend.classList.toggle('is-bottleneck', isBottleneck);
  if (el.execClinicHeatmapTable) el.execClinicHeatmapTable.classList.toggle('is-bottleneck', isBottleneck);

  const rawList =
    stageFilter === 'ALL'
      ? summary?.hourlyHeatmap?.all || []
      : (summary?.hourlyHeatmap?.byStage || []).filter((r) => r.stage_code === stageFilter);

  if (!rawList || rawList.length === 0) {
    el.execHmPeakHour.textContent = '-';
    el.execHmPeakClinic.textContent = '-';
    el.execHmPeakCell.textContent = '-';
    el.execClinicHeatmapTbody.innerHTML = `<tr><td colspan="12" class="empty-cell">ไม่พบข้อมูลช่วงเวลา 08:00–16:00 น. สำหรับช่วงวันที่ที่เลือก</td></tr>`;
    el.execClinicHeatmapTfoot.innerHTML = '';
    return;
  }

  const clinicMap = new Map();
  const hourTotals = new Map(HEATMAP_HOURS.map((h) => [h, 0]));
  let maxCellVal = 0;
  let peakCell = null;

  for (const row of rawList) {
    const clinic = row.clinic_code;
    const clinicLabel = row.clinic_label || row.clinic_code;
    const hr = Number(row.hour_slot);
    const totalVn = Number(row.distinct_vn) || 0;
    const metricVn = isBottleneck ? Number(threshold === 60 ? row.over_60_vn : row.over_30_vn) || 0 : totalVn;
    const avg = isBottleneck ? (threshold === 60 ? row.over_60_avg_wait : row.over_30_avg_wait) : row.avg_wait_min;

    if (!clinicMap.has(clinic)) {
      clinicMap.set(clinic, { clinic_code: clinic, clinic_label: clinicLabel, hours: new Map(), totalVal: 0, totalAllVn: 0, weightedWait: 0, waitVnCount: 0 });
    }
    const entry = clinicMap.get(clinic);
    entry.hours.set(hr, { vn: metricVn, totalVn, avg });
    entry.totalVal += metricVn;
    entry.totalAllVn += totalVn;
    if (avg !== null && avg !== undefined && metricVn > 0) {
      entry.weightedWait += Number(avg) * metricVn;
      entry.waitVnCount += metricVn;
    }
    if (hourTotals.has(hr)) hourTotals.set(hr, hourTotals.get(hr) + metricVn);
    if (metricVn > maxCellVal) {
      maxCellVal = metricVn;
      peakCell = { clinicLabel, hr, vn: metricVn };
    }
  }

  const clinicsSorted = Array.from(clinicMap.values())
    .filter((c) => (!isBottleneck || c.totalVal > 0))
    .sort((a, b) => b.totalVal - a.totalVal || a.clinic_code.localeCompare(b.clinic_code));

  if (clinicsSorted.length === 0) {
    el.execHmPeakHour.textContent = 'ไม่พบเคสคอขวด (0 VN)';
    el.execHmPeakClinic.textContent = '-';
    el.execHmPeakCell.textContent = '-';
    el.execClinicHeatmapTbody.innerHTML = `<tr><td colspan="12" class="empty-cell">ไม่พบเคสที่รอคอยเกิน ${escapeHtml(thLabel)} ในช่วงเวลา 08:00–16:00 น.</td></tr>`;
    el.execClinicHeatmapTfoot.innerHTML = '';
    return;
  }

  let peakHourSlot = null;
  let peakHourVn = 0;
  for (const [hr, cnt] of hourTotals.entries()) {
    if (cnt > peakHourVn) {
      peakHourVn = cnt;
      peakHourSlot = hr;
    }
  }

  const topClinic = clinicsSorted[0];
  el.execHmPeakHour.textContent = peakHourSlot !== null ? `${String(peakHourSlot).padStart(2, '0')}:00–${String(peakHourSlot).padStart(2, '0')}:59 น. (${fmtNum(peakHourVn)} VN)` : '-';
  el.execHmPeakClinic.textContent = topClinic
    ? isBottleneck
      ? `${topClinic.clinic_label} (${fmtNum(topClinic.totalVal)} / ${fmtNum(topClinic.totalAllVn)} VN)`
      : `${topClinic.clinic_label} (${fmtNum(topClinic.totalVal)} VN)`
    : '-';
  el.execHmPeakCell.textContent = peakCell ? `${peakCell.clinicLabel} ช่วง ${String(peakCell.hr).padStart(2, '0')}:00 น. (${fmtNum(peakCell.vn)} VN)` : '-';

  el.execClinicHeatmapTbody.innerHTML = clinicsSorted.map((c) => {
    const avgWait = c.waitVnCount > 0 ? c.weightedWait / c.waitVnCount : null;
    const cellsHtml = HEATMAP_HOURS.map((hr) => {
      const cell = c.hours.get(hr);
      const vn = cell?.vn || 0;
      const lvl = getHeatmapLevel(vn, maxCellVal);
      const avgText = cell?.avg !== null && cell?.avg !== undefined ? `${fmtNum(cell.avg, 1)} นาที` : '-';
      const title = `${c.clinic_label} | ${String(hr).padStart(2, '0')}:00–${String(hr).padStart(2, '0')}:59 น. | ${fmtNum(vn)} VN | เฉลี่ย ${avgText}`;
      return `<td class="hm-cell hm-lvl-${lvl}" data-label="${String(hr).padStart(2, '0')}:00" title="${escapeHtml(title)}">${vn > 0 ? fmtNum(vn) : '-'}</td>`;
    }).join('');
    return `
      <tr>
        <td class="hm-clinic-cell" data-label="Clinic" title="${escapeHtml(c.clinic_label)}">${escapeHtml(c.clinic_label)}</td>
        ${cellsHtml}
        <td class="num" data-label="รวม"><strong>${fmtNum(c.totalVal)}</strong></td>
        <td class="num" data-label="เฉลี่ย">${avgWait !== null ? fmtNum(avgWait, 1) : '-'}</td>
      </tr>
    `;
  }).join('');

  const grandTotalVn = clinicsSorted.reduce((s, c) => s + c.totalVal, 0);
  const footCells = HEATMAP_HOURS.map((hr) => {
    const cnt = hourTotals.get(hr) || 0;
    const isPeak = hr === peakHourSlot && cnt > 0;
    return `<td>${isPeak ? `🔥 ${fmtNum(cnt)}` : fmtNum(cnt)}</td>`;
  }).join('');

  el.execClinicHeatmapTfoot.innerHTML = `
    <tr>
      <td class="hm-clinic-cell">${isBottleneck ? `รวมเคสเกิน ${escapeHtml(thLabel)}` : 'รวมรายชั่วโมง'}</td>
      ${footCells}
      <td class="num">${fmtNum(grandTotalVn)}</td>
      <td class="num">-</td>
    </tr>
  `;
}

function syncExecDateRange(changedField = null) {
  let start = el.execStartDate?.value || state.today;
  let end = el.execEndDate?.value || start;
  if (start > end) {
    if (changedField === 'start') {
      end = start;
      if (el.execEndDate) el.execEndDate.value = end;
    } else {
      start = end;
      if (el.execStartDate) el.execStartDate.value = start;
    }
  }
  const dayDiff = Math.floor((new Date(end) - new Date(start)) / 86400000) + 1;
  if (el.execRangeBadge) {
    el.execRangeBadge.textContent = `${dayDiff} วัน`;
    el.execRangeBadge.className = `badge ${dayDiff > 1 ? 'badge-warning' : 'badge-info'}`;
  }
  return { start, end, dayDiff };
}

async function loadExecutiveDashboard(startOverride = null, endOverride = null) {
  if (startOverride && el.execStartDate) el.execStartDate.value = startOverride;
  if (endOverride && el.execEndDate) el.execEndDate.value = endOverride;
  const { start, end } = syncExecDateRange();
  if (el.execUpdatedLabel) el.execUpdatedLabel.textContent = 'กำลังโหลดข้อมูล...';

  try {
    const params = new URLSearchParams({ startDate: start, endDate: end });
    const res = await fetch(`/api/public/executive?${params.toString()}`);
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      throw new Error(payload.error || `HTTP ${res.status}`);
    }
    const data = payload.data;
    state.execSummary = data;

    el.execKpiVn.textContent = fmtNum(data.overall.distinct_vn);
    el.execKpiRows.textContent = `รวมทั้งหมด ${fmtNum(data.overall.total_rows)} รายการ`;
    el.execKpiAvg.textContent = data.overall.avg_wait_min !== null ? fmtNum(data.overall.avg_wait_min, 2) : '-';
    el.execKpiMinMax.textContent = data.overall.min_wait_min !== null
      ? `${fmtNum(data.overall.min_wait_min, 1)} / ${fmtNum(data.overall.max_wait_min, 1)}`
      : '-';
    el.execKpiAnomaly.textContent = fmtNum(data.overall.anomaly_count);
    el.execKpiAnomalyDetail.textContent = `NULL: ${fmtNum(data.overall.null_time_count)} | ติดลบ: ${fmtNum(data.overall.negative_time_count)}`;

    renderStageChart(data.stages, el.execChartStage);
    const scrFilter = Array.isArray(data.appliedClinicFilter) ? data.appliedClinicFilter : [];
    const execClinicBadge = document.getElementById('exec-clinic-filter-badge');
    const execClinicTitle = document.getElementById('exec-clinic-chart-title');
    if (execClinicBadge) {
      execClinicBadge.textContent = scrFilter.length > 0
        ? `คลินิก SCR (${fmtNum(scrFilter.length)})`
        : 'ทุกคลินิก (Top 12)';
      execClinicBadge.className = `badge ${scrFilter.length > 0 ? 'badge-info' : 'badge-neutral'}`;
    }
    if (execClinicTitle) {
      execClinicTitle.textContent = scrFilter.length > 0
        ? 'จำนวน VN & เวลารอคอยเฉลี่ย แยกตามคลินิก'
        : 'จำนวน VN & เวลารอคอยเฉลี่ย แยกตามคลินิก (Top 12)';
    }
    renderClinicChart(data.clinics, el.execChartClinic, {
      interactive: false,
      maxItems: scrFilter.length > 0 ? 0 : 12
    });
    renderExecutiveHeatmap();
    const rangeLabel = start === end ? start : `${start} ถึง ${end} (${data.totalDays || 1} วัน)`;
    const filterNote = scrFilter.length > 0 ? ` · กรองตามคลินิก SCR (${fmtNum(scrFilter.length)} คลินิก)` : '';
    if (el.execUpdatedLabel) el.execUpdatedLabel.textContent = `ข้อมูลช่วง ${rangeLabel}${filterNote} · อัปเดต: ${fmtDateTime(new Date().toISOString())}`;
  } catch (err) {
    if (el.execUpdatedLabel) el.execUpdatedLabel.textContent = `โหลดข้อมูลไม่สำเร็จ: ${err.message}`;
    el.execClinicHeatmapTbody.innerHTML = `<tr><td colspan="12" class="empty-cell text-danger">โหลดข้อมูลไม่สำเร็จ: ${escapeHtml(err.message)}</td></tr>`;
  }
}

function showExecutiveView() {
  el.loginView.hidden = true;
  el.appShell.hidden = true;
  el.executiveView.hidden = false;
  loadExecutiveDashboard(el.execStartDate?.value || state.today, el.execEndDate?.value || state.today);
}

if (el.btnOpenExecutive) el.btnOpenExecutive.addEventListener('click', showExecutiveView);
if (el.btnExecBackLogin) el.btnExecBackLogin.addEventListener('click', showLoginView);
if (el.btnExecRefresh) el.btnExecRefresh.addEventListener('click', () => loadExecutiveDashboard());
if (el.btnExecSearch) el.btnExecSearch.addEventListener('click', () => loadExecutiveDashboard());
if (el.execStartDate) {
  el.execStartDate.addEventListener('change', () => {
    syncExecDateRange('start');
    loadExecutiveDashboard();
  });
}
if (el.execEndDate) {
  el.execEndDate.addEventListener('change', () => {
    syncExecDateRange('end');
    loadExecutiveDashboard();
  });
}
if (el.btnExecToday) {
  el.btnExecToday.addEventListener('click', () => {
    if (!state.today) return;
    loadExecutiveDashboard(state.today, state.today);
  });
}
if (el.execHeatmapStageFilter) el.execHeatmapStageFilter.addEventListener('change', renderExecutiveHeatmap);
if (el.btnExecHmStandard) {
  el.btnExecHmStandard.addEventListener('click', () => {
    state.execHeatmapMode = 'standard';
    renderExecutiveHeatmap();
  });
}
if (el.btnExecHmBottleneck) {
  el.btnExecHmBottleneck.addEventListener('click', () => {
    state.execHeatmapMode = 'bottleneck';
    renderExecutiveHeatmap();
  });
}
if (el.btnExecHmTh30) {
  el.btnExecHmTh30.addEventListener('click', () => {
    state.execHeatmapThreshold = 30;
    renderExecutiveHeatmap();
  });
}
if (el.btnExecHmTh60) {
  el.btnExecHmTh60.addEventListener('click', () => {
    state.execHeatmapThreshold = 60;
    renderExecutiveHeatmap();
  });
}

/* ==================== GLOBAL DATE RANGE & INIT ==================== */
function syncSharedDateRange(changedField = null) {
  let start = el.rangeStartDate.value;
  let end = el.rangeEndDate.value;
  if (!start && end) start = end;
  if (!end && start) end = start;
  if (!start || !end) return;

  if (start > end) {
    if (changedField === 'start') {
      end = start;
      el.rangeEndDate.value = end;
    } else {
      start = end;
      el.rangeStartDate.value = start;
    }
  }

  state.startDate = start;
  state.endDate = end;
  state.date = end;

  const dayDiff = Math.floor((new Date(end) - new Date(start)) / 86400000) + 1;
  if (el.rangeDaysBadge) {
    el.rangeDaysBadge.textContent = `${dayDiff} วัน`;
    el.rangeDaysBadge.className = `badge ${dayDiff > 1 ? 'badge-warning' : 'badge-info'}`;
  }

  state.rawPage = 1;
  state.selectedAnomalyIds.clear();
  updateSubmitPreview();
  loadDashboard();
}

el.rangeStartDate.addEventListener('change', () => syncSharedDateRange('start'));
el.rangeEndDate.addEventListener('change', () => syncSharedDateRange('end'));

el.btnToday.addEventListener('click', () => {
  if (!state.today) return;
  el.rangeStartDate.value = state.today;
  el.rangeEndDate.value = state.today;
  syncSharedDateRange('start');
});

/* ==================== SYSTEM UPDATER ==================== */
let updaterPollTimer = null;

function renderUpdaterInfo(data) {
  if (!data) return;
  el.updateAvailableDot.hidden = !data.hasUpdate;

  const remoteHtml = data.remote?.reachable
    ? `<div><strong>GitHub ล่าสุด (${escapeHtml(data.branch)}):</strong> <code>${escapeHtml(data.remote.sha)}</code> — ${escapeHtml(data.remote.message)}</div>`
    : `<div class="muted-text">ไม่สามารถดึงข้อมูลจาก GitHub ได้ (${escapeHtml(data.remote?.error || 'Offline')})</div>`;

  const currentHtml = `<div><strong>เวอร์ชันปัจจุบัน:</strong> <code>v${escapeHtml(data.appVersion)}</code> ${data.currentSha ? `(Commit <code>${escapeHtml(data.currentSha)}</code>)` : ''}</div>`;

  const modeHtml = data.webUpdaterEnabled
    ? `<div><strong>โหมด Web Updater:</strong> <span class="badge badge-success">เปิดใช้งาน (พร้อมกดอัปเดต)</span></div>`
    : `<div><strong>โหมด Web Updater:</strong> <span class="badge badge-warning">ยังไม่เปิดใช้งาน</span> <span class="muted-text">(ตั้ง <code>ENABLE_WEB_UPDATER=true</code> ใน <code>.env</code> และติดตั้ง <code>scripts/host-updater.sh</code> บน Host)</span></div>`;

  el.updaterInfoBox.innerHTML = currentHtml + remoteHtml + modeHtml;
  el.btnTriggerUpdate.disabled = !data.webUpdaterEnabled || data.pendingRequest || data.lastUpdate?.status === 'RUNNING';

  if (data.lastUpdate) {
    const st = data.lastUpdate.status;
    el.updaterStatusAlert.hidden = false;
    el.updaterStatusAlert.className = `alert ${
      st === 'SUCCESS' ? 'alert-success' : st === 'FAILED' ? 'alert-danger' : 'alert-warning'
    }`;
    el.updaterStatusAlert.textContent = `[${st}] ${data.lastUpdate.message || ''} (${fmtDateTime(data.lastUpdate.updatedAt)})`;
  }
}

async function checkSystemVersion(checkRemote = true) {
  try {
    const { data } = await apiFetch(`/api/system/version?remote=${checkRemote ? 'true' : 'false'}`);
    renderUpdaterInfo(data);
    return data;
  } catch (err) {
    if (el.updaterDialog.open) {
      el.updaterInfoBox.innerHTML = `<span class="text-danger">ตรวจสอบเวอร์ชันไม่สำเร็จ: ${escapeHtml(err.message)}</span>`;
    }
    return null;
  }
}

function startUpdaterStatusPoll() {
  if (updaterPollTimer) return;
  let attempts = 0;
  updaterPollTimer = setInterval(async () => {
    attempts += 1;
    try {
      const res = await fetch('/api/system/version?remote=false');
      if (!res.ok) return;
      const payload = await res.json();
      if (payload?.data) {
        renderUpdaterInfo(payload.data);
        const st = payload.data.lastUpdate?.status;
        if (st === 'SUCCESS') {
          clearInterval(updaterPollTimer);
          updaterPollTimer = null;
          showToast('อัปเดตระบบสำเร็จ! กำลังรีเฟรชหน้าเว็บ...');
          setTimeout(() => window.location.reload(), 1500);
        } else if (st === 'FAILED' || attempts > 45) {
          clearInterval(updaterPollTimer);
          updaterPollTimer = null;
        }
      }
    } catch {
      // Container is restarting — keep polling until it comes back up!
      el.updaterStatusAlert.hidden = false;
      el.updaterStatusAlert.className = 'alert alert-warning';
      el.updaterStatusAlert.textContent = 'Container กำลัง Rebuild & Restart กรุณารอสักครู่...';
    }
  }, 3000);
}

el.btnOpenUpdater.addEventListener('click', () => {
  el.updaterStatusAlert.hidden = true;
  el.updaterDialog.showModal();
  checkSystemVersion(true);
});

el.btnCloseUpdater.addEventListener('click', () => {
  el.updaterDialog.close();
});

el.btnCheckVersion.addEventListener('click', () => {
  el.updaterInfoBox.innerHTML = '<span class="muted-text">กำลังตรวจสอบเวอร์ชันจาก GitHub...</span>';
  checkSystemVersion(true);
});

el.btnCopyUpdateCmd.addEventListener('click', async () => {
  const text = 'git pull && docker compose up -d --build';
  try {
    await navigator.clipboard.writeText(text);
    showToast('คัดลอกคำสั่งอัปเดตแล้ว');
  } catch {
    showToast('คัดลอกไม่สำเร็จ กรุณาคัดลอกข้อความด้วยตนเอง', 'warning');
  }
});

el.btnTriggerUpdate.addEventListener('click', async () => {
  const ok = await confirmAction(
    'ยืนยันอัปเดตระบบ (git pull && docker compose up -d --build)?',
    'ระบบจะส่งคำสั่งไปยัง Host Watcher เพื่อดึงโค้ดล่าสุดจาก GitHub และ Rebuild Container (หน้าเว็บจะรีสตาร์ทชั่วคราวประมาณ 15–60 วินาที)'
  );
  if (!ok) return;

  el.btnTriggerUpdate.disabled = true;
  try {
    const res = await apiFetch('/api/system/update', { method: 'POST' });
    showToast(res.message || 'ส่งคำสั่งอัปเดตแล้ว');
    el.updaterStatusAlert.hidden = false;
    el.updaterStatusAlert.className = 'alert alert-warning';
    el.updaterStatusAlert.textContent = res.data?.message || 'กำลังดำเนินการอัปเดต...';
    startUpdaterStatusPoll();
  } catch (err) {
    showToast(`สั่งอัปเดตไม่สำเร็จ: ${err.message}`, 'error');
    el.btnTriggerUpdate.disabled = false;
  }
});

/* ==================== USER MANAGEMENT (ADMIN) ==================== */
let resetPwTargetUsername = null;

async function loadUsers() {
  if (state.userRole !== 'admin' || !el.usersTbody) return;
  try {
    const { data } = await apiFetch('/api/users');
    if (!data || data.length === 0) {
      el.usersTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">ไม่พบรายชื่อผู้ใช้งาน</td></tr>';
      return;
    }

    el.usersTbody.innerHTML = data.map((u) => {
      const roleBadge = u.role === 'admin'
        ? '<span class="badge badge-info">Admin</span>'
        : '<span class="badge badge-neutral">User</span>';
      const statusBadge = u.active
        ? '<span class="badge badge-success">ใช้งานอยู่</span>'
        : '<span class="badge badge-danger">ปิดใช้งาน</span>';
      const isSelf = state.currentUsername.toLowerCase() === String(u.username || '').toLowerCase();

      const actionsHtml = u.isEnvAdmin
        ? '<span class="muted-text">ตั้งค่าใน docker-compose.yml</span>'
        : `
          <div class="user-actions-cell">
            <button type="button" class="btn btn-secondary btn-sm btn-user-reset-pw" data-username="${escapeHtml(u.username)}">เปลี่ยนรหัส</button>
            <button type="button" class="btn btn-ghost btn-sm btn-user-toggle" data-username="${escapeHtml(u.username)}" data-active="${u.active ? '1' : '0'}" ${isSelf ? 'disabled' : ''}>${u.active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}</button>
            <button type="button" class="btn btn-danger-outline btn-sm btn-user-delete" data-username="${escapeHtml(u.username)}" ${isSelf ? 'disabled' : ''}>ลบ</button>
          </div>
        `;

      return `
        <tr>
          <td data-label="Username"><code>${escapeHtml(u.username)}</code>${isSelf ? ' <span class="muted-text">(คุณ)</span>' : ''}</td>
          <td data-label="ชื่อแสดง">${escapeHtml(u.displayName || u.username)}</td>
          <td data-label="สิทธิ์">${roleBadge}</td>
          <td data-label="สถานะ">${statusBadge}</td>
          <td data-label="อัปเดตล่าสุด">${u.updatedAt ? escapeHtml(fmtDateTime(u.updatedAt)) : '-'}</td>
          <td data-label="จัดการ">${actionsHtml}</td>
        </tr>
      `;
    }).join('');

    el.usersTbody.querySelectorAll('.btn-user-reset-pw').forEach((btn) => {
      btn.addEventListener('click', () => {
        resetPwTargetUsername = btn.dataset.username;
        el.resetPwDesc.textContent = `ตั้งรหัสผ่านใหม่สำหรับผู้ใช้ "${resetPwTargetUsername}"`;
        el.resetPwInput.value = '';
        el.resetPwDialog.showModal();
        el.resetPwInput.focus();
      });
    });

    el.usersTbody.querySelectorAll('.btn-user-toggle').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        const currentlyActive = btn.dataset.active === '1';
        try {
          const res = await apiFetch(`/api/users/${encodeURIComponent(username)}`, {
            method: 'PUT',
            body: JSON.stringify({ active: !currentlyActive })
          });
          showToast(res.message || 'อัปเดตสถานะผู้ใช้งานแล้ว');
          await loadUsers();
        } catch (err) {
          showToast(`อัปเดตไม่สำเร็จ: ${err.message}`, 'error');
        }
      });
    });

    el.usersTbody.querySelectorAll('.btn-user-delete').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const username = btn.dataset.username;
        const ok = await confirmAction(
          `ยืนยันลบผู้ใช้งาน "${username}"?`,
          'บัญชีนี้จะไม่สามารถเข้าสู่ระบบได้อีกต่อไป'
        );
        if (!ok) return;
        try {
          const res = await apiFetch(`/api/users/${encodeURIComponent(username)}`, {
            method: 'DELETE'
          });
          showToast(res.message || `ลบผู้ใช้งาน ${username} แล้ว`, 'warning');
          await loadUsers();
        } catch (err) {
          showToast(`ลบผู้ใช้งานไม่สำเร็จ: ${err.message}`, 'error');
        }
      });
    });
  } catch (err) {
    el.usersTbody.innerHTML = `<tr><td colspan="6" class="empty-cell text-danger">โหลดรายชื่อไม่สำเร็จ: ${escapeHtml(err.message)}</td></tr>`;
  }
}

if (el.userCreateForm) {
  el.userCreateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    el.btnCreateUser.disabled = true;
    try {
      const res = await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          username: el.newUserUsername.value.trim(),
          displayName: el.newUserDisplay.value.trim(),
          password: el.newUserPassword.value,
          role: el.newUserRole.value
        })
      });
      showToast(res.message || 'เพิ่มผู้ใช้งานเรียบร้อยแล้ว');
      el.userCreateForm.reset();
      await loadUsers();
    } catch (err) {
      showToast(`เพิ่มผู้ใช้งานไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      el.btnCreateUser.disabled = false;
    }
  });
}

if (el.btnRefreshUsers) {
  el.btnRefreshUsers.addEventListener('click', loadUsers);
}

if (el.btnCancelResetPw) {
  el.btnCancelResetPw.addEventListener('click', () => {
    resetPwTargetUsername = null;
    el.resetPwDialog.close();
  });
}

if (el.resetPwForm) {
  el.resetPwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!resetPwTargetUsername) return;
    el.btnConfirmResetPw.disabled = true;
    try {
      const res = await apiFetch(`/api/users/${encodeURIComponent(resetPwTargetUsername)}`, {
        method: 'PUT',
        body: JSON.stringify({ password: el.resetPwInput.value })
      });
      showToast(res.message || 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
      el.resetPwDialog.close();
      resetPwTargetUsername = null;
      await loadUsers();
    } catch (err) {
      showToast(`เปลี่ยนรหัสผ่านไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      el.btnConfirmResetPw.disabled = false;
    }
  });
}

/* ==================== AUTH ==================== */
function renderLoginJourneySvg(data) {
  if (!data) return;
  const avgEl = document.getElementById('login-svg-avg-wait');
  const peakEl = document.getElementById('login-svg-peak-badge');
  const dateEl = document.getElementById('login-svg-live-date');

  if (avgEl) {
    const avg = data.overall?.avg_wait_min;
    avgEl.textContent = avg !== null && avg !== undefined
      ? `รอคอยเฉลี่ย ${fmtNum(avg, 1)} นาที`
      : 'ยังไม่มีข้อมูลวันนี้';
  }

  if (dateEl) {
    const vnCount = Number(data.overall?.distinct_vn || 0);
    dateEl.textContent = data.date
      ? `${data.date} (${fmtNum(vnCount)} VN)`
      : 'ข้อมูลจริงวันนี้';
  }

  // Update 5-stage OPD journey wait times (SCR -> PE -> LAB -> XRAY -> DRUG)
  const stageMap = new Map(
    (Array.isArray(data.stages) ? data.stages : []).map((s) => [String(s.stage_code || '').toUpperCase(), s])
  );
  STAGE_ORDER.forEach((code) => {
    const node = document.getElementById(`login-svg-time-${code.toLowerCase()}`);
    if (!node) return;
    const st = stageMap.get(code);
    const avg = st?.avg_wait_min;
    node.textContent = avg !== null && avg !== undefined ? `${fmtNum(avg, 1)} นาที` : '- นาที';
  });

  // Update hourly bars (08:00 - 15:00) from real hourlyHeatmap.all
  const hours = [8, 9, 10, 11, 12, 13, 14, 15];
  const hourVn = new Map(hours.map((h) => [h, 0]));
  for (const row of data.hourlyHeatmap?.all || []) {
    const hr = Number(row.hour_slot);
    if (hourVn.has(hr)) {
      hourVn.set(hr, hourVn.get(hr) + (Number(row.distinct_vn) || 0));
    }
  }

  let maxVn = 0;
  let peakHour = null;
  for (const [hr, cnt] of hourVn.entries()) {
    if (cnt > maxVn) {
      maxVn = cnt;
      peakHour = hr;
    }
  }

  if (peakEl) {
    peakEl.textContent = peakHour !== null && maxVn > 0
      ? `Peak ${String(peakHour).padStart(2, '0')}:00`
      : 'Peak -';
  }

  const baseLineY = 134;
  const maxBarHeight = 72;
  const minBarHeight = 6;

  hours.forEach((hr) => {
    const bar = document.getElementById(`login-svg-bar-${String(hr).padStart(2, '0')}`);
    if (!bar) return;
    const cnt = hourVn.get(hr) || 0;
    const h = maxVn > 0 && cnt > 0
      ? Math.max(10, Math.round((cnt / maxVn) * maxBarHeight))
      : minBarHeight;
    bar.setAttribute('height', String(h));
    bar.setAttribute('y', String(baseLineY - h));
    bar.setAttribute(
      'fill',
      maxVn > 0 && cnt >= maxVn * 0.85 ? 'url(#wtBarPeak)' : 'url(#wtBarTeal)'
    );
  });
}

async function loadLoginLivePreview() {
  try {
    if (state.execSummary && state.execSummary.startDate === state.today && state.execSummary.endDate === state.today) {
      renderLoginJourneySvg(state.execSummary);
      return;
    }
    const targetDate = state.today || '';
    const qs = targetDate ? `?startDate=${encodeURIComponent(targetDate)}&endDate=${encodeURIComponent(targetDate)}` : '';
    const res = await fetch(`/api/public/executive${qs}`);
    const payload = await res.json();
    if (res.ok && payload.ok && payload.data) {
      renderLoginJourneySvg(payload.data);
    }
  } catch {
    // Keep neutral placeholders if DB is not yet configured
  }
}

function showLoginView() {
  el.appShell.hidden = true;
  if (el.executiveView) el.executiveView.hidden = true;
  el.loginView.hidden = false;
  el.loginError.hidden = true;
  el.loginUsername.value = '';
  el.loginPassword.value = '';
  loadLoginLivePreview();
  requestAnimationFrame(() => el.loginUsername.focus());
}

function showDashboardView(usingDefaultPassword = false, username = '', role = 'user') {
  state.currentUsername = username || '';
  state.userRole = role === 'admin' ? 'admin' : 'user';
  el.loginView.hidden = true;
  if (el.executiveView) el.executiveView.hidden = true;
  el.appShell.hidden = false;
  el.btnLogout.hidden = !state.authEnabled;
  if (el.tabUsers) {
    el.tabUsers.hidden = state.userRole !== 'admin';
  }
  if (el.logoutBtnText) {
    el.logoutBtnText.textContent = username ? `ออกจากระบบ (${username})` : 'ออกจากระบบ';
  }
  el.defaultPasswordBanner.hidden = !usingDefaultPassword;
}

function openLoginDialog() {
  showLoginView();
}

if (el.btnTogglePassword) {
  el.btnTogglePassword.addEventListener('click', () => {
    const isHidden = el.loginPassword.type === 'password';
    el.loginPassword.type = isHidden ? 'text' : 'password';
    el.btnTogglePassword.textContent = isHidden ? 'ซ่อน' : 'แสดง';
  });
}

el.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  el.btnLoginSubmit.disabled = true;
  el.loginError.hidden = true;

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: el.loginUsername.value.trim(),
        password: el.loginPassword.value
      })
    });
    const payload = await res.json();
    if (!res.ok || !payload.ok) {
      el.loginError.textContent = payload.error || 'เข้าสู่ระบบไม่สำเร็จ';
      el.loginError.hidden = false;
      return;
    }
    showDashboardView(Boolean(payload.usingDefaultPassword), payload.username || '', payload.role || 'user');
    showToast(`เข้าสู่ระบบสำเร็จ (${payload.username})`);
    await loadAllInitialData();
  } catch (err) {
    el.loginError.textContent = err.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้';
    el.loginError.hidden = false;
  } finally {
    el.btnLoginSubmit.disabled = false;
  }
});

el.btnLogout.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  el.btnLogout.hidden = true;
  showExecutiveView();
});

async function loadAllInitialData() {
  await Promise.all([
    loadQueries(),
    loadDbConfig(),
    loadMophConfig(),
    loadExtractOptions(),
    loadSchedulerStatus(),
    checkSystemVersion(true),
    checkDbHealthSilent(),
    loadSubmitHistory(),
    loadCliLogs('EXTRACT', el.extractCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งดึงข้อมูล...)'),
    loadCliLogs('MOPH-SUBMIT', el.submitCliLog, 'ยังไม่มีรายการ Log (รอคำสั่งส่งข้อมูล...)'),
    loadCliLogs('', el.schedulerCliLog, 'ยังไม่มีรายการ Log (รอถึงเวลาตั้งไว้ หรือกดทดสอบรัน Pipeline...)')
  ]);
  await loadDashboard();
}

async function init() {
  try {
    const health = await apiFetch('/api/health');
    state.today = health.today;
    state.date = health.today;
    state.authEnabled = Boolean(health.authEnabled);
    if (health.version) {
      document.querySelectorAll('.app-version-pill').forEach((node) => {
        node.textContent = `v${health.version}`;
      });
    }
  } catch {
    const now = new Date();
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    state.today = localDate;
    state.date = localDate;
  }

  state.startDate = state.date;
  state.endDate = state.date;
  el.rangeStartDate.value = state.date;
  el.rangeEndDate.value = state.date;
  if (el.execStartDate) el.execStartDate.value = state.date;
  if (el.execEndDate) el.execEndDate.value = state.date;
  if (el.execRangeBadge) el.execRangeBadge.textContent = '1 วัน';
  if (el.rangeDaysBadge) el.rangeDaysBadge.textContent = '1 วัน';

  try {
    const authStatus = await fetch('/api/auth/status').then((r) => r.json());
    state.authEnabled = Boolean(authStatus.authEnabled);
    if (authStatus.authEnabled && !authStatus.authenticated) {
      showExecutiveView();
      return;
    }
    showDashboardView(Boolean(authStatus.usingDefaultPassword), authStatus.username || '', authStatus.role || 'user');
  } catch {
    showExecutiveView();
    return;
  }

  await loadAllInitialData();
}

init();

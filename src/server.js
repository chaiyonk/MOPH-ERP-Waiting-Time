const path = require('path');
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/authRoutes');
const extractRoutes = require('./routes/extractRoutes');
const queryRoutes = require('./routes/queryRoutes');
const dbRoutes = require('./routes/dbRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const mophRoutes = require('./routes/mophRoutes');
const schedulerRoutes = require('./routes/schedulerRoutes');
const systemRoutes = require('./routes/systemRoutes');
const userRoutes = require('./routes/userRoutes');
const {
  isAuthEnabled,
  requireAuth,
  requireAdmin,
  securityHeaders,
  createRateLimiter,
  buildCorsOptions
} = require('./middleware/security');
const { closePool } = require('./db/poolManager');
const { getTodayBangkok, isValidDate, expandDateRange } = require('./utils/validators');
const { getDashboardSummary } = require('./services/dashboardService');
const { getMophConfig } = require('./services/mophService');
const { loadExtractConfig } = require('./config/store');
const { startScheduler, stopScheduler } = require('./services/schedulerService');
const logger = require('./utils/logger');
const pkg = require('../package.json');

const PORT = Number(process.env.PORT || 3000);
const app = express();

app.disable('x-powered-by');
if (process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

app.use(securityHeaders);
app.use(cors(buildCorsOptions()));
app.use(express.json({ limit: '512kb' }));

const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT_PER_MIN || 120),
  message: 'ส่งคำขอ API ถี่เกินกำหนด กรุณารอสักครู่'
});

// Public health check (minimal info — no internal URLs or credentials)
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'moph-erp-waiting-time-dashboard',
    version: pkg.version,
    today: getTodayBangkok(),
    authEnabled: isAuthEnabled(),
    timestamp: new Date().toISOString()
  });
});

// Public read-only Executive Dashboard summary (aggregate metrics only — no patient VN/PII)
app.get('/api/public/executive', apiRateLimiter, async (req, res) => {
  const today = getTodayBangkok();
  const startDate = req.query.startDate || req.query.date || today;
  const endDate = req.query.endDate || req.query.date || startDate;

  const check = expandDateRange(startDate, endDate);
  if (!check.valid) {
    return res.status(400).json({ ok: false, error: check.error });
  }
  try {
    const extractCfg = loadExtractConfig();
    const scrClinics = Array.isArray(extractCfg.clinicsByStage?.SCR) ? extractCfg.clinicsByStage.SCR : [];
    const summary = await getDashboardSummary(startDate, endDate, { clinicFilter: scrClinics });
    return res.json({
      ok: true,
      data: {
        date: summary.date,
        startDate: summary.startDate,
        endDate: summary.endDate,
        totalDays: check.dates.length,
        appliedClinicFilter: summary.appliedClinicFilter,
        overall: summary.overall,
        stages: summary.stages,
        clinics: summary.clinics,
        hourlyHeatmap: summary.hourlyHeatmap
      }
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'ไม่สามารถโหลดข้อมูลสรุปสำหรับผู้บริหารได้'
    });
  }
});

// Auth endpoints
app.use('/api/auth', authRoutes);

// Protected API Routes
app.get('/api/logs', apiRateLimiter, requireAuth, (req, res) => {
  const tag = req.query.tag ? String(req.query.tag).trim().toUpperCase() : null;
  const limit = Number(req.query.limit || 100);
  res.json({
    ok: true,
    data: logger.getRecentLogs(tag, limit)
  });
});

app.delete('/api/logs', apiRateLimiter, requireAuth, (req, res) => {
  const tag = req.query.tag ? String(req.query.tag).trim().toUpperCase() : null;
  const cleared = logger.clearLogs(tag);
  res.json({
    ok: true,
    cleared,
    message: tag ? `ล้าง CLI Log (${tag}) เรียบร้อยแล้ว` : 'ล้าง CLI Log ทั้งหมดเรียบร้อยแล้ว'
  });
});

app.use('/api/extract', apiRateLimiter, requireAuth, extractRoutes);
app.use('/api/queries', apiRateLimiter, requireAuth, queryRoutes);
app.use('/api/db', apiRateLimiter, requireAuth, dbRoutes);
app.use('/api/dashboard', apiRateLimiter, requireAuth, dashboardRoutes);
app.use('/api/moph', apiRateLimiter, requireAuth, mophRoutes);
app.use('/api/scheduler', apiRateLimiter, requireAuth, schedulerRoutes);
app.use('/api/system', apiRateLimiter, requireAuth, systemRoutes);
app.use('/api/users', apiRateLimiter, requireAuth, requireAdmin, userRoutes);

// Static Frontend
const publicDir = path.join(__dirname, '../public');
app.use(express.static(publicDir));

// Fallback to index.html for unknown non-API paths
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: 'ไม่พบ API endpoint ที่เรียกใช้งาน' });
  }
  return res.sendFile(path.join(publicDir, 'index.html'));
});

const server = app.listen(PORT, '0.0.0.0', () => {
  const mophConfig = getMophConfig();
  console.log(`[MOPH-ERP Dashboard] Listening on http://0.0.0.0:${PORT}`);
  console.log(`[MOPH-ERP Dashboard] Auth protection: ${isAuthEnabled() ? 'ENABLED (ADMIN_PASSWORD set)' : 'DISABLED (set ADMIN_PASSWORD in .env for production!)'}`);
  console.log(`[MOPH-ERP Dashboard] Target Auto-Submit URL: ${mophConfig.baseUrl}${mophConfig.pathTemplate}`);
  startScheduler();
});

async function shutdown(signal) {
  console.log(`[MOPH-ERP Dashboard] Received ${signal}, shutting down...`);
  stopScheduler();
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

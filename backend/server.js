/**
 * Sorabyte Public School ERP — Server Entry Point
 */

require('dotenv').config();

// Override console methods in production for security and compliance
if (process.env.NODE_ENV === 'production') {
  console.log = () => {};
  console.info = () => {};
  console.warn = () => {};
  console.error = () => {};
}

const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const mongoSanitize = require('express-mongo-sanitize');
const xss = require('xss-clean');
const path = require('path');

// Utilities
const connectDB = require('./utils/db');
const logger = require('./utils/logger');
const startCronJobs = require('./utils/cronJobs');

// Middleware
const errorHandler = require('./middleware/errorHandler');

// Routes
const healthRoutes = require('./routes/healthRoutes');
const authRoutes = require('./routes/authRoutes');
const studentRoutes = require('./routes/studentRoutes');
const teacherRoutes = require('./routes/teacherRoutes');
const adminRoutes = require('./routes/adminRoutes');
const attendanceRoutes = require('./routes/attendanceRoutes');
const feeRoutes = require('./routes/feeRoutes');
const academicRoutes = require('./routes/academicRoutes');
const timetableRoutes = require('./routes/timetableRoutes');
const adminTimetableRoutes = require('./routes/adminTimetableRoutes');
const announcementRoutes = require('./routes/announcementRoutes');
const admissionRequestRoutes = require('./routes/admissionRequestRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const holidayRoutes = require('./routes/holidayRoutes');
const leaveRoutes = require('./routes/leaveRoutes');
const homeworkRoutes = require('./routes/homeworkRoutes');
const examRoutes = require('./routes/examRoutes');
const identityRoutes = require('./routes/identityRoutes');

// Swagger
const swaggerUi = require('swagger-ui-express');
const swaggerSpecs = require('./config/swagger');

// Auth middleware
const { protect, isAdmin, isTeacher } = require('./middleware/auth');

// ──────────────────────────────────────────────
// Initialize App
// ──────────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 5000;

// Trust proxy for Render/Vercel (needed for express-rate-limit)
app.set('trust proxy', 1);

// ──────────────────────────────────────────────
// Security Middleware
// ──────────────────────────────────────────────
// Dynamic CORS & CSP whitelisting from Environment variables
const allowedOrigins = [
  'http://localhost:5000',
  'http://localhost:5173',
  'http://localhost:3000'
];

if (process.env.ALLOWED_ORIGINS) {
  const customOrigins = process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim());
  allowedOrigins.push(...customOrigins);
}

// Build CSP connect-src dynamically
const cspConnectSrc = ["'self'", "http://localhost:5000", "http://localhost:5173"];
if (process.env.BACKEND_URL) {
  cspConnectSrc.push(process.env.BACKEND_URL);
}
// Add all allowed origins to CSP connect-src to permit client-server handshakes
allowedOrigins.forEach(origin => {
  if (!cspConnectSrc.includes(origin)) {
    cspConnectSrc.push(origin);
  }
});

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      imgSrc: ["'self'", "data:", "https://res.cloudinary.com"],
      connectSrc: cspConnectSrc,
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      objectSrc: ["'none'"],
      upgradeInsecureRequests: [],
    },
  },
  xssFilter: true, // Prevent Cross-site scripting (XSS) attacks
  noSniff: true, // Prevent MIME-sniffing
}));

app.use(cors({
  origin: function (origin, callback) {
    const isLocal = origin && (
      origin.startsWith('http://localhost:') || 
      origin.startsWith('http://127.0.0.1:')
    );
    const isVercel = Boolean(origin && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin));
    
    if (!origin || isLocal || isVercel || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`CORS not allowed for origin: ${origin}`));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key']
}));

// Rate limiting (Default to 100 requests per 15 mins to protect against brute force attacks, customizable via env)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: process.env.NODE_ENV === 'production' ? (parseInt(process.env.RATE_LIMIT_MAX) || 100) : 10000,
  message: { success: false, message: 'Too many requests, please try again after 15 minutes.' },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false,  // Disable the `X-RateLimit-*` headers
});
app.use('/api', limiter);

// Dedicated login brute-force protection. Count failed login responses only;
// successful logins do not consume the failure budget.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many failed login attempts. Please wait 15 minutes before trying again.',
  },
});
app.use('/api/auth/login', loginLimiter);

// Meta WhatsApp webhooks need the raw request body for signature verification.
// Register before express.json() so the original payload bytes remain available.
const whatsappWebhookController = require('./controllers/whatsappWebhookController');
app.get('/api/webhooks/whatsapp', whatsappWebhookController.verifyWebhook);
app.post(
  '/api/webhooks/whatsapp',
  express.raw({ type: 'application/json', limit: '2mb' }),
  whatsappWebhookController.receiveWebhook
);

// ──────────────────────────────────────────────
// Body Parsers & Logging & Compression
// ──────────────────────────────────────────────
app.use(compression()); // Compress all responses
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Express 5.x compatibility workaround: Make req.query and req.params writable properties
// Express 5 implements req.query and req.params as read-only getters, which crashes older sanitization libraries
app.use((req, res, next) => {
  Object.defineProperty(req, 'query', {
    value: { ...req.query },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  Object.defineProperty(req, 'params', {
    value: { ...req.params },
    writable: true,
    configurable: true,
    enumerable: true,
  });
  next();
});

// Sanitization against NoSQL query injection
app.use(mongoSanitize());

// Custom Data sanitization against NoSQL query injection & XSS (Express 5 compatibility fix)
const { clean: xssClean } = require('xss-clean/lib/xss');

const sanitizeObj = (obj) => {
  if (obj && typeof obj === 'object') {
    for (let key in obj) {
      if (typeof key === 'string' && key.startsWith('$')) {
        delete obj[key];
        continue;
      }
      if (typeof obj[key] === 'string') {
        obj[key] = xssClean(obj[key]);
      } else if (typeof obj[key] === 'object') {
        sanitizeObj(obj[key]);
      }
    }
  }
};

app.use((req, res, next) => {
  sanitizeObj(req.body);
  sanitizeObj(req.query);
  sanitizeObj(req.params);
  next();
});

// Removed global app.use(xss()) to prevent Express 5.x property assignment crash

if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// ──────────────────────────────────────────────
// Static Files
// ──────────────────────────────────────────────
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// ──────────────────────────────────────────────
// API Routes
// ──────────────────────────────────────────────
app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin/academic', academicRoutes);
app.use('/api/admin/timetable', adminTimetableRoutes);
app.use('/api/timetable', timetableRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/fees', feeRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/teachers', teacherRoutes);
app.use('/api/announcements', announcementRoutes);
app.use('/api/admission-requests', admissionRequestRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/holidays', holidayRoutes);
app.use('/api/leaves', leaveRoutes); // Teacher Leave Request & Approval Routes
app.use('/api/homework', homeworkRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/identity', identityRoutes);

// Swagger Docs
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpecs));

// ──────────────────────────────────────────────
// Protected Routes Examples
// ──────────────────────────────────────────────
app.get('/api/dashboard/today-collection', protect, isAdmin, async (req, res, next) => {
  try {
    const adminService = require('./services/adminService');
    const data = await adminService.getTodayCollection(req.query.date);
    res.json({
      success: true,
      data,
      message: 'Today fee collection fetched successfully'
    });
  } catch (error) {
    next(error);
  }
});

app.get('/api/admin/dashboard', protect, isAdmin, (req, res) => {
  res.json({
    success: true,
    message: 'Welcome to Admin Dashboard',
    user: req.user,
  });
});

app.get('/api/teacher/dashboard', protect, isTeacher, (req, res) => {
  res.json({
    success: true,
    message: 'Welcome to Teacher Dashboard',
    user: req.user,
  });
});

// ──────────────────────────────────────────────
// 404 & Error Handling
// ──────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

app.use(errorHandler);

// ──────────────────────────────────────────────
// Start Server
// ──────────────────────────────────────────────
const startServer = async () => {
  try {
    await connectDB();
    // Ensure the outbox's unique payment key exists before workers begin processing.
    await require('./models/WhatsAppOutbox').createIndexes();
    startCronJobs(); // Initialize background cron jobs
    app.listen(PORT, () => {
      logger.info(`Server running on port ${PORT}`);
    });
  } catch (err) {
    logger.error(`Failed to start server: ${err.message}`);
    process.exit(1);
  }
};

startServer();

module.exports = app;

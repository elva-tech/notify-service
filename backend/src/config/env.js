require('dotenv').config({ path: require('path').join(__dirname, '../../../.env') });
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const port = parseInt(process.env.PORT || '3000', 10);

if (Number.isNaN(port) || port < 1 || port > 65535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`);
}

const redisPort = parseInt(process.env.REDIS_PORT || '6379', 10);
if (Number.isNaN(redisPort) || redisPort < 1 || redisPort > 65535) {
  throw new Error(`Invalid REDIS_PORT: ${process.env.REDIS_PORT}`);
}

const redisDb = process.env.REDIS_DB
  ? parseInt(process.env.REDIS_DB, 10)
  : undefined;
if (redisDb !== undefined && (Number.isNaN(redisDb) || redisDb < 0)) {
  throw new Error(`Invalid REDIS_DB: ${process.env.REDIS_DB}`);
}

function parseBoolFlag(raw, defaultValue) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return defaultValue;
  }
  return String(raw).trim().toLowerCase() === 'true';
}

function parseInrEnvToPaise(raw, fallbackPaise) {
  const { parseInrToPaise } = require('../utils/moneyPaise');
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallbackPaise;
  }
  const paise = parseInrToPaise(String(raw).trim());
  if (paise === null) {
    return fallbackPaise;
  }
  return paise;
}

function parseAlertEmails(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return [];
  }
  return raw.split(',').map((e) => e.trim()).filter(Boolean);
}

const mongoMaxPoolSize = parseInt(process.env.MONGODB_MAX_POOL_SIZE || '10', 10);
const mongoMinPoolSize = parseInt(process.env.MONGODB_MIN_POOL_SIZE || '1', 10);
const mongoServerSelectionTimeoutMs = parseInt(process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS || '5000', 10);

const reportHour = parseInt(process.env.NOTIFY_DAILY_REPORT_HOUR || '8', 10);
const reportMinute = parseInt(process.env.NOTIFY_DAILY_REPORT_MINUTE || '0', 10);
const walletCheckIntervalMinutes = parseInt(process.env.FAST2SMS_WALLET_CHECK_INTERVAL || '60', 10);
const walletRequestTimeoutMs = parseInt(process.env.FAST2SMS_WALLET_REQUEST_TIMEOUT_MS || '15000', 10);
const emailProviderTimeoutMs = parseInt(process.env.EMAIL_PROVIDER_TIMEOUT_MS || '15000', 10);

function parseEmailProviderOrder(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return ['brevo', 'resend', 'sendgrid'];
  }
  return raw.split(',').map((entry) => entry.trim().toLowerCase()).filter(Boolean);
}

module.exports = {
  port,
  nodeEnv: process.env.NODE_ENV || 'development',
  otp: {
    dltEnabled: process.env.OTP_DLT_ENABLED === 'true',
  },
  fast2sms: {
    apiKey: process.env.FAST2SMS_API_KEY,
    entityId: process.env.FAST2SMS_ENTITY_ID || null,
    defaultSenderId: process.env.FAST2SMS_DEFAULT_SENDER_ID || null,
  },
  fast2smsWallet: {
    enabled: parseBoolFlag(process.env.FAST2SMS_WALLET_MONITOR_ENABLED, true),
    costPerSmsPaise: parseInrEnvToPaise(process.env.FAST2SMS_SMS_COST, 25),
    warningThresholdPaise: parseInrEnvToPaise(process.env.FAST2SMS_WALLET_WARNING_THRESHOLD, 2500),
    criticalThresholdPaise: parseInrEnvToPaise(process.env.FAST2SMS_WALLET_CRITICAL_THRESHOLD, 1000),
    checkIntervalMinutes: Number.isNaN(walletCheckIntervalMinutes) ? 60 : walletCheckIntervalMinutes,
    requestTimeoutMs: Number.isNaN(walletRequestTimeoutMs) ? 15000 : walletRequestTimeoutMs,
    alertEmails: parseAlertEmails(process.env.FAST2SMS_WALLET_ALERT_EMAILS),
    recoveryEmailEnabled: parseBoolFlag(process.env.FAST2SMS_WALLET_RECOVERY_EMAIL_ENABLED, true),
  },
  sendgrid: {
    apiKey: process.env.SENDGRID_API_KEY,
  },
  emailProviders: {
    order: parseEmailProviderOrder(process.env.EMAIL_PROVIDER_ORDER),
    failoverOnTemporaryFailure: parseBoolFlag(process.env.EMAIL_FAILOVER_ON_TEMPORARY_FAILURE, true),
    providerTimeoutMs: Number.isNaN(emailProviderTimeoutMs) ? 15000 : emailProviderTimeoutMs,
    brevo: {
      enabled: parseBoolFlag(process.env.BREVO_ENABLED, false),
      apiKey: process.env.BREVO_API_KEY?.trim() || null,
      fromEmail: process.env.BREVO_FROM_EMAIL?.trim() || null,
      fromName: process.env.BREVO_FROM_NAME?.trim() || 'ELVA Notify',
    },
    resend: {
      enabled: parseBoolFlag(process.env.RESEND_ENABLED, false),
      apiKey: process.env.RESEND_API_KEY?.trim() || null,
      fromEmail: process.env.RESEND_FROM_EMAIL?.trim() || null,
      fromName: process.env.RESEND_FROM_NAME?.trim() || 'ELVA Notify',
    },
    sendgrid: {
      enabled: parseBoolFlag(process.env.SENDGRID_ENABLED, false),
      apiKey: process.env.SENDGRID_API_KEY?.trim() || null,
      fromEmail: process.env.SENDGRID_FROM_EMAIL?.trim() || null,
      fromName: process.env.SENDGRID_FROM_NAME?.trim() || null,
    },
  },
  email: {
    from: process.env.EMAIL_FROM,
  },
  integrations: {
    adminNotifyEmail: process.env.ADMIN_NOTIFY_EMAIL?.trim() || null,
    opsAdminToken: process.env.OPS_ADMIN_TOKEN?.trim() || null,
    publicPlatformUrl: process.env.PLATFORM_PUBLIC_URL?.trim() || 'http://localhost:3000',
    integrationAppId: process.env.INTEGRATION_APP_ID?.trim() || null,
  },
  mongodb: {
    uri: process.env.MONGODB_URI || null,
    database: process.env.MONGODB_DATABASE?.trim() || 'elva_notify',
    maxPoolSize: Number.isNaN(mongoMaxPoolSize) ? 10 : mongoMaxPoolSize,
    minPoolSize: Number.isNaN(mongoMinPoolSize) ? 1 : mongoMinPoolSize,
    serverSelectionTimeoutMs: Number.isNaN(mongoServerSelectionTimeoutMs) ? 5000 : mongoServerSelectionTimeoutMs,
  },
  dailyReport: {
    enabled: parseBoolFlag(process.env.NOTIFY_DAILY_REPORT_ENABLED, true),
    email: process.env.NOTIFY_DAILY_REPORT_EMAIL?.trim() || null,
    timezone: process.env.NOTIFY_REPORT_TIMEZONE?.trim() || 'Asia/Kolkata',
    hour: Number.isNaN(reportHour) ? 8 : Math.min(23, Math.max(0, reportHour)),
    minute: Number.isNaN(reportMinute) ? 0 : Math.min(59, Math.max(0, reportMinute)),
  },
  redis: {
    url: process.env.REDIS_URL || null,
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: redisPort,
    username: process.env.REDIS_USERNAME || undefined,
    password: process.env.REDIS_PASSWORD || undefined,
    tls: process.env.REDIS_TLS === 'true',
    db: redisDb,
  },
};
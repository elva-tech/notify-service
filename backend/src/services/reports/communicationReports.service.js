/**
 * Multi-tenant communication reporting (admin-only).
 */

const config = require('../../config/env');
const { COLLECTIONS } = require('../../db/collections');
const { getDb, isMongoConfigured } = require('../../db/connection');
const {
  formatYmdInTimeZone,
  previousCalendarDayBounds,
  zonedLocalToUtc,
} = require('../../utils/timezoneBounds');
const {
  aggregateEmailMetrics,
  aggregateSmsMetrics,
  emailCustomerMatch,
  pct,
} = require('./dailyReport.metrics');
const {
  loadTenantDirectory,
  resolveTenant,
  UNATTRIBUTED_ID,
} = require('./tenantDirectory.service');
const {
  serializeEmailTransaction,
  serializeSmsTransaction,
  stripMessageBodyForList,
  emailAuditStatus,
  smsAuditStatus,
} = require('./communicationAuditSerializer');

const MAX_RANGE_DAYS = 31;
const MAX_LIST_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 25;
const MAX_CALENDAR_SPAN_DAYS = 62;

/**
 * @param {object} query
 * @returns {{ ok: true, bounds: object, timeZone: string, from?: string, to?: string } | { ok: false, status: number, error: string, message: string }}
 */
function resolveReportingBounds(query = {}) {
  const timeZone = config.dailyReport?.timezone || 'Asia/Kolkata';
  const mode = typeof query.mode === 'string' ? query.mode.trim().toLowerCase() : 'day';

  if (mode === 'day' || mode === 'single') {
    const date = typeof query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date.trim())
      ? query.date.trim()
      : formatYmdInTimeZone(new Date(), timeZone);
    const bounds = previousCalendarDayBounds(date, timeZone);
    return { ok: true, bounds, timeZone, from: date, to: date, mode: 'day' };
  }

  const from = typeof query.from === 'string' ? query.from.trim() : '';
  const to = typeof query.to === 'string' ? query.to.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_date_range',
      message: 'from and to are required as YYYY-MM-DD',
    };
  }
  if (from > to) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_date_range',
      message: 'from must be on or before to',
    };
  }

  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const start = zonedLocalToUtc(fy, fm, fd, 0, 0, 0, 0, timeZone);
  const end = zonedLocalToUtc(ty, tm, td, 23, 59, 59, 999, timeZone);
  const spanMs = end.getTime() - start.getTime();
  const maxMs = MAX_RANGE_DAYS * 24 * 60 * 60 * 1000;
  if (spanMs > maxMs) {
    return {
      ok: false,
      status: 400,
      error: 'date_range_too_large',
      message: `Date range cannot exceed ${MAX_RANGE_DAYS} days`,
    };
  }

  return {
    ok: true,
    bounds: { start, end, reportDate: `${from}_${to}`, timeZone },
    timeZone,
    from,
    to,
    mode: 'range',
  };
}

function clampLimit(raw, fallback = DEFAULT_LIST_LIMIT) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) {
    return fallback;
  }
  return Math.min(MAX_LIST_LIMIT, Math.floor(n));
}

function smsCustomerMatch(bounds) {
  return {
    channel: 'SMS',
    createdAt: { $gte: bounds.start, $lte: bounds.end },
    brandId: { $ne: 'ELVA_OPS' },
  };
}

function statusFilterMatch(statusFilter) {
  if (!statusFilter || statusFilter === 'all') {
    return null;
  }
  const s = String(statusFilter).toLowerCase();
  if (s === 'success' || s === 'successful') {
    return {
      email: { $or: [{ finalOutcome: 'ACCEPTED' }, { status: 'SUCCESS' }] },
      sms: { status: 'provider_accepted' },
    };
  }
  if (s === 'failed') {
    return {
      email: { $or: [{ finalOutcome: 'FAILED' }, { status: 'FAILED' }] },
      sms: { status: 'failed' },
    };
  }
  if (s === 'unknown') {
    return {
      email: { $or: [{ finalOutcome: 'UNKNOWN' }, { status: 'UNKNOWN' }] },
      sms: { status: 'unknown' },
    };
  }
  if (s === 'pending') {
    return {
      email: {
        $and: [
          { finalOutcome: { $nin: ['ACCEPTED', 'FAILED', 'UNKNOWN'] } },
          { status: { $nin: ['SUCCESS', 'FAILED', 'UNKNOWN'] } },
        ],
      },
      sms: { status: { $in: ['created', 'processing', 'pending'] } },
    };
  }
  return null;
}

/**
 * @param {{ start: Date, end: Date }} bounds
 */
async function aggregateByBrand(bounds) {
  if (!isMongoConfigured()) {
    return [];
  }
  const db = await getDb();
  if (!db) {
    return [];
  }

  const directory = await loadTenantDirectory();
  const emailMatch = emailCustomerMatch(bounds.start, bounds.end);
  const smsMatch = smsCustomerMatch(bounds);

  const [emailGroups, smsGroups] = await Promise.all([
    db.collection(COLLECTIONS.EMAIL_TRANSACTIONS).aggregate([
      { $match: emailMatch },
      {
        $group: {
          _id: { $ifNull: ['$brandId', UNATTRIBUTED_ID] },
          emailTotal: { $sum: 1 },
          emailSuccess: {
            $sum: {
              $cond: [
                { $or: [{ $eq: ['$finalOutcome', 'ACCEPTED'] }, { $eq: ['$status', 'SUCCESS'] }] },
                1,
                0,
              ],
            },
          },
          emailFailed: {
            $sum: {
              $cond: [
                { $or: [{ $eq: ['$finalOutcome', 'FAILED'] }, { $eq: ['$status', 'FAILED'] }] },
                1,
                0,
              ],
            },
          },
          emailUnknown: {
            $sum: {
              $cond: [
                { $or: [{ $eq: ['$finalOutcome', 'UNKNOWN'] }, { $eq: ['$status', 'UNKNOWN'] }] },
                1,
                0,
              ],
            },
          },
          providers: { $push: { $ifNull: ['$selectedProvider', 'unknown'] } },
        },
      },
    ]).toArray(),
    db.collection(COLLECTIONS.MESSAGES).aggregate([
      { $match: smsMatch },
      {
        $group: {
          _id: { $ifNull: ['$brandId', UNATTRIBUTED_ID] },
          smsTotal: { $sum: 1 },
          smsSuccess: { $sum: { $cond: [{ $eq: ['$status', 'provider_accepted'] }, 1, 0] } },
          smsFailed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
          smsUnknown: { $sum: { $cond: [{ $eq: ['$status', 'unknown'] }, 1, 0] } },
          smsPending: {
            $sum: {
              $cond: [{ $in: ['$status', ['created', 'processing', 'pending']] }, 1, 0],
            },
          },
          providers: { $push: { $ifNull: ['$provider.name', 'fast2sms'] } },
        },
      },
    ]).toArray(),
  ]);

  const merged = new Map();

  for (const row of emailGroups) {
    const brandId = row._id === UNATTRIBUTED_ID ? null : row._id;
    const tenant = resolveTenant(brandId, null, directory);
    const key = tenant.tenantId;
    const existing = merged.get(key) || {
      tenantId: tenant.tenantId,
      accountName: tenant.accountName,
      brandId: tenant.brandId,
      sms: 0,
      email: 0,
      total: 0,
      successful: 0,
      failed: 0,
      unknown: 0,
      pending: 0,
      providerUsage: {},
    };
    existing.email += row.emailTotal || 0;
    existing.successful += row.emailSuccess || 0;
    existing.failed += row.emailFailed || 0;
    existing.unknown += row.emailUnknown || 0;
    for (const p of row.providers || []) {
      existing.providerUsage[p] = (existing.providerUsage[p] || 0) + 1;
    }
    merged.set(key, existing);
  }

  for (const row of smsGroups) {
    const brandId = row._id === UNATTRIBUTED_ID ? null : row._id;
    const tenant = resolveTenant(brandId, null, directory);
    const key = tenant.tenantId;
    const existing = merged.get(key) || {
      tenantId: tenant.tenantId,
      accountName: tenant.accountName,
      brandId: tenant.brandId,
      sms: 0,
      email: 0,
      total: 0,
      successful: 0,
      failed: 0,
      unknown: 0,
      pending: 0,
      providerUsage: {},
    };
    existing.sms += row.smsTotal || 0;
    existing.successful += row.smsSuccess || 0;
    existing.failed += row.smsFailed || 0;
    existing.unknown += row.smsUnknown || 0;
    existing.pending += row.smsPending || 0;
    for (const p of row.providers || []) {
      existing.providerUsage[p] = (existing.providerUsage[p] || 0) + 1;
    }
    merged.set(key, existing);
  }

  const accounts = [...merged.values()].map((a) => {
    const total = a.sms + a.email;
    return {
      ...a,
      total,
      successRatePct: pct(a.successful, total),
    };
  });

  accounts.sort((x, y) => y.total - x.total || x.accountName.localeCompare(y.accountName));
  return accounts;
}

/**
 * @param {{ start: Date, end: Date }} bounds
 */
async function buildDashboardOverview(bounds) {
  const [email, sms, accounts, directory] = await Promise.all([
    aggregateEmailMetrics(bounds),
    aggregateSmsMetrics(bounds),
    aggregateByBrand(bounds),
    loadTenantDirectory(),
  ]);

  const pending = sms.pending || 0;
  const total = email.total + sms.total;
  const successful = email.successful + sms.successful;
  const failed = email.failed + sms.failed;
  const unknown = email.unknown + sms.unknown;

  const activeTenantIds = new Set();
  for (const a of accounts) {
    if (a.tenantId && a.tenantId !== UNATTRIBUTED_ID && a.total > 0) {
      activeTenantIds.add(a.tenantId);
    }
  }

  const providerUsage = { ...email.providerUsage };
  for (const [k, v] of Object.entries(sms.providerUsage || {})) {
    providerUsage[k] = (providerUsage[k] || 0) + v;
  }

  return {
    mongoConfigured: isMongoConfigured(),
    timeZone: bounds.timeZone || config.dailyReport?.timezone,
    window: {
      startUtc: bounds.start.toISOString(),
      endUtc: bounds.end.toISOString(),
      reportDate: bounds.reportDate,
    },
    overall: {
      totalCommunications: total,
      smsTransactions: sms.total,
      emailTransactions: email.total,
      successful,
      failed,
      unknown,
      pending,
      successRatePct: pct(successful, total),
      activeTenantAccounts: activeTenantIds.size,
    },
    email: {
      ...email,
      failoverTransactions: email.usedFallback,
    },
    sms,
    providerUsage,
    failover: {
      emailTransactionsWithFallback: email.usedFallback,
    },
    accounts,
    tenantDirectorySize: directory.brands.size,
  };
}

/**
 * @param {number} year
 * @param {number} month 1-12
 */
async function getCalendarActivity(year, month) {
  const timeZone = config.dailyReport?.timezone || 'Asia/Kolkata';
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return { ok: false, status: 400, error: 'invalid_month', message: 'year and month required' };
  }

  const start = zonedLocalToUtc(year, month, 1, 0, 0, 0, 0, timeZone);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = zonedLocalToUtc(year, month, lastDay, 23, 59, 59, 999, timeZone);

  const spanMs = end.getTime() - start.getTime();
  if (spanMs > MAX_CALENDAR_SPAN_DAYS * 24 * 60 * 60 * 1000) {
    return { ok: false, status: 400, error: 'range_too_large', message: 'Calendar span too large' };
  }

  if (!isMongoConfigured()) {
    return {
      ok: true,
      year,
      month,
      timeZone,
      days: {},
    };
  }
  const db = await getDb();
  if (!db) {
    return { ok: true, year, month, timeZone, days: {} };
  }

  const emailMatch = {
    ...emailCustomerMatch(start, end),
  };
  const smsMatch = {
    channel: 'SMS',
    createdAt: { $gte: start, $lte: end },
    brandId: { $ne: 'ELVA_OPS' },
  };

  const dateExpr = {
    $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: timeZone },
  };

  const [emailDays, smsDays] = await Promise.all([
    db.collection(COLLECTIONS.EMAIL_TRANSACTIONS).aggregate([
      { $match: emailMatch },
      { $group: { _id: dateExpr, count: { $sum: 1 } } },
    ]).toArray(),
    db.collection(COLLECTIONS.MESSAGES).aggregate([
      { $match: smsMatch },
      { $group: { _id: dateExpr, count: { $sum: 1 } } },
    ]).toArray(),
  ]);

  const days = {};
  for (const row of [...emailDays, ...smsDays]) {
    const key = row._id;
    if (!key) continue;
    days[key] = (days[key] || 0) + (row.count || 0);
  }

  return { ok: true, year, month, timeZone, days };
}

/**
 * Daily volume breakdown for charts (in reporting timezone).
 * @param {{ start: Date, end: Date, timeZone: string }} bounds
 */
async function getDailyVolumeSeries(bounds) {
  if (!isMongoConfigured()) {
    return [];
  }
  const db = await getDb();
  if (!db) {
    return [];
  }
  const timeZone = bounds.timeZone || config.dailyReport?.timezone || 'Asia/Kolkata';
  const dateExpr = {
    $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: timeZone },
  };

  const emailMatch = emailCustomerMatch(bounds.start, bounds.end);
  const smsMatch = smsCustomerMatch(bounds);

  const [emailSeries, smsSeries] = await Promise.all([
    db.collection(COLLECTIONS.EMAIL_TRANSACTIONS).aggregate([
      { $match: emailMatch },
      { $group: { _id: dateExpr, email: { $sum: 1 } } },
    ]).toArray(),
    db.collection(COLLECTIONS.MESSAGES).aggregate([
      { $match: smsMatch },
      { $group: { _id: dateExpr, sms: { $sum: 1 } } },
    ]).toArray(),
  ]);

  const map = new Map();
  for (const row of emailSeries) {
    map.set(row._id, { date: row._id, email: row.email, sms: 0, total: row.email });
  }
  for (const row of smsSeries) {
    const existing = map.get(row._id) || { date: row._id, email: 0, sms: 0, total: 0 };
    existing.sms = row.sms;
    existing.total = (existing.email || 0) + row.sms;
    map.set(row._id, existing);
  }

  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * @param {object} bounds
 * @param {object} filters
 * @param {number} limit
 * @param {number} skip
 */
async function listTransactions(bounds, filters = {}, limit = DEFAULT_LIST_LIMIT, skip = 0) {
  if (!isMongoConfigured()) {
    return { items: [], total: 0 };
  }
  const db = await getDb();
  if (!db) {
    return { items: [], total: 0 };
  }

  const directory = await loadTenantDirectory();
  const statusMatch = statusFilterMatch(filters.status);

  let emailMatch = { ...emailCustomerMatch(bounds.start, bounds.end) };
  let smsMatch = { ...smsCustomerMatch(bounds) };

  if (filters.brandId) {
    const brand = String(filters.brandId);
    if (brand === UNATTRIBUTED_ID) {
      emailMatch = { $and: [emailMatch, { $or: [{ brandId: null }, { brandId: 'unknown' }, { brandId: { $exists: false } }] }] };
      smsMatch = { $and: [smsMatch, { $or: [{ brandId: null }, { brandId: 'unknown' }, { brandId: { $exists: false } }] }] };
    } else {
      emailMatch = { $and: [emailMatch, { brandId: brand }] };
      smsMatch = { $and: [smsMatch, { brandId: brand }] };
    }
  }

  if (filters.channel === 'email' || filters.channel === 'EMAIL') {
    smsMatch = { _id: null };
  } else if (filters.channel === 'sms' || filters.channel === 'SMS') {
    emailMatch = { _id: null };
  }

  if (filters.provider) {
    const p = String(filters.provider);
    emailMatch = { $and: [emailMatch, { selectedProvider: p }] };
    smsMatch = { $and: [smsMatch, { 'provider.name': p }] };
  }

  if (filters.transactionId) {
    const tid = String(filters.transactionId).trim();
    emailMatch = { $and: [emailMatch, { transactionId: tid }] };
    smsMatch = { $and: [smsMatch, { $or: [{ transactionId: tid }, { messageId: tid }] }] };
  }

  if (statusMatch) {
    emailMatch = { $and: [emailMatch, statusMatch.email] };
    smsMatch = { $and: [smsMatch, statusMatch.sms] };
  }

  const fetchCap = Math.min(500, skip + limit + 50);

  const [emailDocs, smsDocs] = await Promise.all([
    emailMatch._id === null
      ? []
      : db.collection(COLLECTIONS.EMAIL_TRANSACTIONS)
        .find(emailMatch)
        .sort({ createdAt: -1 })
        .limit(fetchCap)
        .toArray(),
    smsMatch._id === null
      ? []
      : db.collection(COLLECTIONS.MESSAGES)
        .find(smsMatch)
        .sort({ createdAt: -1 })
        .limit(fetchCap)
        .toArray(),
  ]);

  const rows = [
    ...emailDocs.map((d) => serializeEmailTransaction(d, directory, { includeFailedBodies: false })),
    ...smsDocs.map((d) => serializeSmsTransaction(d, directory, { includeFailedBodies: false })),
  ].map(stripMessageBodyForList);

  const sortField = filters.sort === 'timestamp_asc' ? 1 : -1;
  rows.sort((a, b) => {
    const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
    return sortField === 1 ? ta - tb : tb - ta;
  });

  const totalEstimate = rows.length;
  const items = rows.slice(skip, skip + limit).map((r) => ({
    ...r,
    timestamp: r.timestamp instanceof Date ? r.timestamp.toISOString() : r.timestamp,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
    completedAt: r.completedAt instanceof Date ? r.completedAt.toISOString() : r.completedAt,
  }));

  return { items, total: totalEstimate };
}

/**
 * @param {string} id transactionId or messageId
 * @param {{ includeFailedBodies?: boolean }} [options]
 */
async function getTransactionDetail(id, options = {}) {
  if (!id || !isMongoConfigured()) {
    return null;
  }
  const db = await getDb();
  if (!db) {
    return null;
  }
  const directory = await loadTenantDirectory();
  const includeBodies = Boolean(options.includeFailedBodies);

  const emailDoc = await db.collection(COLLECTIONS.EMAIL_TRANSACTIONS).findOne({
    $or: [{ transactionId: id }, { messageId: id }],
  });
  if (emailDoc) {
    const row = serializeEmailTransaction(emailDoc, directory, { includeFailedBodies: includeBodies });
    if (row.status !== 'failed') {
      delete row.messageBody;
    }
    return row;
  }

  const smsDoc = await db.collection(COLLECTIONS.MESSAGES).findOne({
    $or: [{ messageId: id }, { transactionId: id }],
    channel: 'SMS',
  });
  if (smsDoc) {
    const row = serializeSmsTransaction(smsDoc, directory, { includeFailedBodies: includeBodies });
    if (row.status !== 'failed') {
      delete row.messageBody;
    }
    return row;
  }

  return null;
}

/**
 * @param {object} bounds
 * @param {object} filters
 * @param {boolean} includeFailedBodies
 */
async function buildCsvExport(bounds, filters, includeFailedBodies) {
  const { items } = await listTransactions(bounds, filters, MAX_LIST_LIMIT, 0);
  const header = [
    'timestamp',
    'account',
    'transactionId',
    'type',
    'provider',
    'recipient',
    'status',
    'attempts',
    'failureReason',
  ];
  if (includeFailedBodies) {
    header.push('messageBody');
  }

  const lines = [header.join(',')];
  for (const row of items) {
    const fields = [
      row.timestamp || '',
      row.accountName || '',
      row.transactionId || row.messageId || '',
      row.communicationType || '',
      row.provider || '',
      row.recipientMasked || '',
      row.status || '',
      String(row.attemptCount ?? ''),
      (row.failureReason || '').replace(/"/g, '""'),
    ];
    if (includeFailedBodies) {
      if (row.status === 'failed') {
        const detail = await getTransactionDetail(
          row.transactionId || row.messageId,
          { includeFailedBodies: true },
        );
        fields.push((detail?.messageBody || '').replace(/"/g, '""'));
      } else {
        fields.push('');
      }
    }
    lines.push(fields.map((f) => `"${String(f)}"`).join(','));
  }
  return lines.join('\n');
}

module.exports = {
  MAX_RANGE_DAYS,
  MAX_LIST_LIMIT,
  resolveReportingBounds,
  clampLimit,
  buildDashboardOverview,
  aggregateByBrand,
  getCalendarActivity,
  getDailyVolumeSeries,
  listTransactions,
  getTransactionDetail,
  buildCsvExport,
  emailAuditStatus,
  smsAuditStatus,
};
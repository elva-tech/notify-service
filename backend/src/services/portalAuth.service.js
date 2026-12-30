/**
 * Email OTP sign-in for integrator self-service portal.
 */

const crypto = require('crypto');
const config = require('../config/env');
const { sendEmail } = require('./email/email.service');
const { wrapPlatformHtmlEmail, buildPlatformUrl } = require('./email/platformEmailHtml');
const redisService = require('./redis.service');

const OTP_TTL_SECONDS = 10 * 60;
const SESSION_TTL_SECONDS = 24 * 60 * 60;
const OTP_PREFIX = 'portal:otp:';
const SESSION_PREFIX = 'portal:session:';

/** @type {Map<string, { code: string, expiresAt: number }>} */
const memoryOtps = new Map();
/** @type {Map<string, { email: string, expiresAt: number }>} */
const memorySessions = new Map();

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function generateOtpCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function redisSet(key, value, ttlSeconds) {
  try {
    const client = await redisService.getClient();
    await client.set(key, value, { EX: ttlSeconds });
    return true;
  } catch {
    return false;
  }
}

async function redisGet(key) {
  try {
    const client = await redisService.getClient();
    return client.get(key);
  } catch {
    return null;
  }
}

async function redisDel(key) {
  try {
    const client = await redisService.getClient();
    await client.del(key);
  } catch {
    // ignore
  }
}

function memorySetOtp(email, code) {
  memoryOtps.set(email, { code, expiresAt: Date.now() + OTP_TTL_SECONDS * 1000 });
}

function memoryGetOtp(email) {
  const row = memoryOtps.get(email);
  if (!row || row.expiresAt < Date.now()) {
    memoryOtps.delete(email);
    return null;
  }
  return row.code;
}

function memorySetSession(token, email) {
  memorySessions.set(token, { email, expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000 });
}

function memoryGetSession(token) {
  const row = memorySessions.get(token);
  if (!row || row.expiresAt < Date.now()) {
    memorySessions.delete(token);
    return null;
  }
  return row.email;
}

/**
 * @param {string} email
 * @param {{ eligible: boolean }} meta
 */
async function sendPortalLoginCode(email, meta = { eligible: true }) {
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) {
    throw new Error('A valid email is required');
  }
  if (!meta.eligible) {
    const error = new Error('No integration requests found for this email');
    error.code = 'email_not_found';
    throw error;
  }

  const code = generateOtpCode();
  const redisOk = await redisSet(`${OTP_PREFIX}${normalized}`, code, OTP_TTL_SECONDS);
  if (!redisOk) {
    memorySetOtp(normalized, code);
  }

  const portalUrl = buildPlatformUrl('/onboard/portal');
  const html = wrapPlatformHtmlEmail(`
    <p>Your ELVA Notify portal sign-in code is:</p>
    <p style="font-size:24px;font-weight:700;letter-spacing:4px;">${code}</p>
    <p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
    <p><a href="${portalUrl}">Open integrator portal</a></p>
  `, { title: 'Portal sign-in code' });

  await sendEmail({
    to: normalized,
    subject: 'Your ELVA Notify portal sign-in code',
    html,
  });

  return { sent: true, expiresInSeconds: OTP_TTL_SECONDS };
}

/**
 * @param {string} email
 * @param {string} code
 */
async function verifyPortalLoginCode(email, code) {
  const normalized = normalizeEmail(email);
  const submitted = typeof code === 'string' ? code.trim() : '';
  if (!isValidEmail(normalized) || !/^\d{6}$/.test(submitted)) {
    const error = new Error('Invalid email or code');
    error.code = 'invalid_code';
    throw error;
  }

  let expected = await redisGet(`${OTP_PREFIX}${normalized}`);
  if (expected == null) {
    expected = memoryGetOtp(normalized);
  }

  if (!expected || expected !== submitted) {
    const error = new Error('Invalid or expired code');
    error.code = 'invalid_code';
    throw error;
  }

  await redisDel(`${OTP_PREFIX}${normalized}`);
  memoryOtps.delete(normalized);

  const token = generateSessionToken();
  const redisOk = await redisSet(`${SESSION_PREFIX}${token}`, normalized, SESSION_TTL_SECONDS);
  if (!redisOk) {
    memorySetSession(token, normalized);
  }

  return { token, email: normalized, expiresInSeconds: SESSION_TTL_SECONDS };
}

/**
 * @param {string} token
 * @returns {Promise<string | null>}
 */
async function resolvePortalSessionEmail(token) {
  if (typeof token !== 'string' || !token.trim()) {
    return null;
  }
  const key = token.trim();
  let email = await redisGet(`${SESSION_PREFIX}${key}`);
  if (!email) {
    email = memoryGetSession(key);
  }
  return email ? normalizeEmail(email) : null;
}

async function revokePortalSession(token) {
  if (typeof token !== 'string' || !token.trim()) return;
  const key = token.trim();
  await redisDel(`${SESSION_PREFIX}${key}`);
  memorySessions.delete(key);
}

module.exports = {
  normalizeEmail,
  isValidEmail,
  sendPortalLoginCode,
  verifyPortalLoginCode,
  resolvePortalSessionEmail,
  revokePortalSession,
  SESSION_TTL_SECONDS,
};
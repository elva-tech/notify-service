const config = require('../../../config/env');
const { logSystem } = require('../../logging/businessLogger.service');
const { parseInrToPaise } = require('../../../utils/moneyPaise');

const WALLET_API_URL = 'https://www.fast2sms.com/dev/wallet';

/**
 * @typedef {object} Fast2SmsWalletResult
 * @property {boolean} ok
 * @property {number | null} balancePaise
 * @property {number | null} smsCount
 * @property {number | null} httpStatus
 * @property {string | null} message
 */

/**
 * Fetch Fast2SMS wallet balance (POST /dev/wallet).
 * @returns {Promise<Fast2SmsWalletResult>}
 */
async function fetchWalletBalance() {
  const apiKey = config.fast2sms?.apiKey?.trim();
  if (!apiKey) {
    return {
      ok: false,
      balancePaise: null,
      smsCount: null,
      httpStatus: null,
      message: 'FAST2SMS_API_KEY is not set',
    };
  }

  const timeoutMs = config.fast2smsWallet?.requestTimeoutMs ?? 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  let body;
  try {
    response = await fetch(WALLET_API_URL, {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });
    const text = await response.text();
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { message: String(text).slice(0, 200) };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'wallet_request_failed';
    logSystem('fast2sms_wallet_fetch_failed', 'failed', {}, { message });
    return {
      ok: false,
      balancePaise: null,
      smsCount: null,
      httpStatus: null,
      message,
    };
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const message = (body && typeof body.message === 'string' && body.message)
      || `HTTP ${response.status}`;
    logSystem('fast2sms_wallet_fetch_failed', 'failed', {}, {
      httpStatus: response.status,
      message,
    });
    return {
      ok: false,
      balancePaise: null,
      smsCount: null,
      httpStatus: response.status,
      message,
    };
  }

  if (!body || body.return !== true) {
    const message = (body && typeof body.message === 'string' && body.message)
      || 'wallet_return_false';
    logSystem('fast2sms_wallet_invalid_response', 'failed', {}, { message });
    return {
      ok: false,
      balancePaise: null,
      smsCount: null,
      httpStatus: response.status,
      message,
    };
  }

  const balancePaise = parseInrToPaise(body.wallet);
  if (balancePaise === null) {
    logSystem('fast2sms_wallet_invalid_response', 'failed', {}, { reason: 'invalid_wallet_amount' });
    return {
      ok: false,
      balancePaise: null,
      smsCount: null,
      httpStatus: response.status,
      message: 'invalid_wallet_field',
    };
  }

  const smsCount = body.sms_count != null ? Number(body.sms_count) : null;
  return {
    ok: true,
    balancePaise,
    smsCount: Number.isFinite(smsCount) ? smsCount : null,
    httpStatus: response.status,
    message: 'ok',
  };
}

module.exports = {
  fetchWalletBalance,
  WALLET_API_URL,
};
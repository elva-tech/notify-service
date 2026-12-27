/**
 * Wallet monitoring emails → shared email orchestrator (mocked providers).
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { OUTCOMES } = require('../src/services/email/providers/result');

const ENV_KEYS = [
  'EMAIL_PROVIDER_ORDER',
  'EMAIL_FAILOVER_ON_TEMPORARY_FAILURE',
  'EMAIL_PROVIDER_TIMEOUT_MS',
  'BREVO_ENABLED',
  'BREVO_API_KEY',
  'BREVO_FROM_EMAIL',
  'RESEND_ENABLED',
  'RESEND_API_KEY',
  'RESEND_FROM_EMAIL',
  'SENDGRID_ENABLED',
  'SENDGRID_API_KEY',
  'EMAIL_FROM',
  'MONGODB_URI',
  'FAST2SMS_WALLET_ALERT_EMAILS',
];

const MODULES = [
  '../src/config/env',
  '../src/db/connection',
  '../src/repositories/emailTransaction.repository',
  '../src/services/email/orchestrator',
  '../src/services/email/email.service',
  '../src/services/wallet/walletAlertNotification.service',
];

function clearModules() {
  for (const rel of MODULES) {
    try {
      delete require.cache[require.resolve(rel)];
    } catch {
      // ignore
    }
  }
}

function stubModule(resolvedPath, exports) {
  const id = require.resolve(resolvedPath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

function enableAllProviders() {
  return {
    EMAIL_PROVIDER_ORDER: 'brevo,resend,sendgrid',
    EMAIL_FAILOVER_ON_TEMPORARY_FAILURE: 'true',
    EMAIL_PROVIDER_TIMEOUT_MS: '15000',
    BREVO_ENABLED: 'true',
    BREVO_API_KEY: 'brevo-key',
    BREVO_FROM_EMAIL: 'notify@example.com',
    RESEND_ENABLED: 'true',
    RESEND_API_KEY: 'resend-key',
    RESEND_FROM_EMAIL: 'notify@example.com',
    SENDGRID_ENABLED: 'true',
    SENDGRID_API_KEY: 'sg-key',
    EMAIL_FROM: 'notify@example.com',
    MONGODB_URI: '',
    FAST2SMS_WALLET_ALERT_EMAILS: 'ops@example.com',
  };
}

function loadWithProviderMocks(outcomesByName) {
  clearModules();
  const calls = { brevo: 0, resend: 0, sendgrid: 0 };

  function mockProvider(name) {
    return {
      name,
      isConfigured: () => true,
      isEnabled: () => true,
      sendEmail: async () => {
        calls[name] += 1;
        const outcome = outcomesByName[name] || OUTCOMES.ACCEPTED;
        return {
          provider: name,
          outcome,
          statusCode: outcome === OUTCOMES.ACCEPTED ? 200 : 401,
          providerMessageId: outcome === OUTCOMES.ACCEPTED ? `${name}-msg` : null,
          message: outcome,
          rawSafeMetadata: null,
        };
      },
    };
  }

  stubModule('../src/db/connection', {
    isMongoConfigured: () => false,
    getDb: async () => null,
  });

  stubModule('../src/services/email/providers/registry', {
    listEnabledProviders: () => [
      mockProvider('brevo'),
      mockProvider('resend'),
      mockProvider('sendgrid'),
    ],
    getPrimaryProviderName: () => 'brevo',
  });

  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
  const env = enableAllProviders();
  for (const [k, v] of Object.entries(env)) {
    process.env[k] = v;
  }

  require('../src/config/env');
  return { calls, walletAlerts: require('../src/services/wallet/walletAlertNotification.service') };
}

describe('wallet alert emails use orchestrator failover', () => {
  const saved = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
    }
  });

  afterEach(() => {
    clearModules();
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('Brevo ACCEPTED → Resend and SendGrid not called (warning email)', async () => {
    const { calls, walletAlerts } = loadWithProviderMocks({ brevo: OUTCOMES.ACCEPTED });
    const result = await walletAlerts.sendWarningMilestoneAlert({
      milestonePaise: 2000,
      verifiedBalancePaise: 1990,
      estimatedBalancePaise: 1980,
      transactionReference: 'fast2sms:t1',
      totalBillableSmsSinceSync: 1,
      verifiedAt: new Date().toISOString(),
    });
    assert.equal(result.delivered, true);
    assert.equal(calls.brevo, 1);
    assert.equal(calls.resend, 0);
    assert.equal(calls.sendgrid, 0);
  });

  it('Brevo TEMPORARY_FAILURE → Resend ACCEPTED (critical txn email)', async () => {
    const { calls, walletAlerts } = loadWithProviderMocks({
      brevo: OUTCOMES.TEMPORARY_FAILURE,
      resend: OUTCOMES.ACCEPTED,
    });
    const result = await walletAlerts.sendCriticalTransactionAlert({
      estimatedBalancePaise: 975,
      criticalThresholdPaise: 1000,
      transactionReference: 'fast2sms:txn-1',
      totalBillableSmsSinceSync: 2,
      verifiedAt: new Date().toISOString(),
    });
    assert.equal(result.delivered, true);
    assert.equal(calls.brevo, 1);
    assert.equal(calls.resend, 1);
    assert.equal(calls.sendgrid, 0);
  });

  it('Brevo and Resend REJECTED → SendGrid attempted (recovery email)', async () => {
    const { calls, walletAlerts } = loadWithProviderMocks({
      brevo: OUTCOMES.REJECTED,
      resend: OUTCOMES.REJECTED,
      sendgrid: OUTCOMES.ACCEPTED,
    });
    const result = await walletAlerts.sendRecoveryAlert({
      verifiedBalancePaise: 3000,
      verifiedAt: new Date().toISOString(),
    });
    assert.equal(result.delivered, true);
    assert.equal(calls.brevo, 1);
    assert.equal(calls.resend, 1);
    assert.equal(calls.sendgrid, 1);
  });

  it('Brevo UNKNOWN → no failover (test email not delivered)', async () => {
    const { calls, walletAlerts } = loadWithProviderMocks({ brevo: OUTCOMES.UNKNOWN });
    const result = await walletAlerts.sendWalletMonitoringTestEmail('test@example.com');
    assert.equal(result.sent, false);
    assert.equal(result.reason, 'provider_outcome_unknown');
    assert.equal(calls.brevo, 1);
    assert.equal(calls.resend, 0);
    assert.equal(calls.sendgrid, 0);
  });

  it('all wallet email entry points route through orchestrator', async () => {
    const { calls, walletAlerts } = loadWithProviderMocks({ brevo: OUTCOMES.ACCEPTED });
    await walletAlerts.sendWarningMilestoneAlert({
      milestonePaise: 2500,
      estimatedBalancePaise: 2400,
      verifiedBalancePaise: 2490,
      totalBillableSmsSinceSync: 0,
      verifiedAt: new Date().toISOString(),
    });
    await walletAlerts.sendCriticalThresholdAlert({
      estimatedBalancePaise: 1000,
      verifiedBalancePaise: 1000,
      criticalThresholdPaise: 1000,
      totalBillableSmsSinceSync: 0,
      verifiedAt: new Date().toISOString(),
    });
    assert.ok(calls.brevo >= 2);
    assert.equal(calls.resend, 0);
  });
});
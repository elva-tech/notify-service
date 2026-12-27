/**
 * Fast2SMS wallet monitoring tests (mocked provider + in-memory Mongo stubs).
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { parseInrToPaise, formatPaiseAsInr } = require('../src/utils/moneyPaise');
const { isBillableFast2SmsOutcome } = require('../src/services/sms/smsBillingClassification');

describe('money paise helpers', () => {
  it('parses INR strings to integer paise', () => {
    assert.equal(parseInrToPaise('25'), 2500);
    assert.equal(parseInrToPaise('0.25'), 25);
    assert.equal(parseInrToPaise('4850.7500'), 485075);
  });

  it('formats paise as INR', () => {
    assert.equal(formatPaiseAsInr(2500), '25.00');
    assert.equal(formatPaiseAsInr(25), '0.25');
  });
});

describe('sms billing classification', () => {
  it('billable only when HTTP ok and return is not false', () => {
    assert.equal(isBillableFast2SmsOutcome({ httpOk: true, body: { return: true } }), true);
    assert.equal(isBillableFast2SmsOutcome({ httpOk: true, body: { return: false } }), false);
    assert.equal(isBillableFast2SmsOutcome({ httpOk: false, body: { return: true } }), false);
    assert.equal(isBillableFast2SmsOutcome({ httpOk: true, body: null }), true);
  });
});

describe('fast2sms wallet API', () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    delete require.cache[require.resolve('../src/config/env')];
    process.env.FAST2SMS_API_KEY = 'test-key';
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.FAST2SMS_API_KEY;
  });

  it('1. successful wallet response', async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ return: true, wallet: '100.50', sms_count: 400 }),
    });
    delete require.cache[require.resolve('../src/services/sms/providers/fast2smsWallet')];
    const { fetchWalletBalance } = require('../src/services/sms/providers/fast2smsWallet');
    const result = await fetchWalletBalance();
    assert.equal(result.ok, true);
    assert.equal(result.balancePaise, 10050);
    assert.equal(result.smsCount, 400);
  });

  it('2. invalid wallet response return false', async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ return: false, message: 'bad' }),
    });
    delete require.cache[require.resolve('../src/services/sms/providers/fast2smsWallet')];
    const { fetchWalletBalance } = require('../src/services/sms/providers/fast2smsWallet');
    const result = await fetchWalletBalance();
    assert.equal(result.ok, false);
    assert.equal(result.balancePaise, null);
  });

  it('3. wallet API timeout', async () => {
    global.fetch = async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    };
    delete require.cache[require.resolve('../src/services/sms/providers/fast2smsWallet')];
    const { fetchWalletBalance } = require('../src/services/sms/providers/fast2smsWallet');
    const result = await fetchWalletBalance();
    assert.equal(result.ok, false);
    assert.equal(result.balancePaise, null);
  });

  it('4. wallet API auth failure HTTP 401', async () => {
    global.fetch = async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ message: 'Unauthorized' }),
    });
    delete require.cache[require.resolve('../src/services/sms/providers/fast2smsWallet')];
    const { fetchWalletBalance } = require('../src/services/sms/providers/fast2smsWallet');
    const result = await fetchWalletBalance();
    assert.equal(result.ok, false);
    assert.equal(result.httpStatus, 401);
  });
});

describe('wallet milestones', () => {
  const milestones = require('../src/services/wallet/walletMilestones');

  it('lists downward warning crossings', () => {
    assert.deepEqual(milestones.listCrossedWarningMilestones(3000, 2400), [2500]);
    assert.deepEqual(milestones.listCrossedWarningMilestones(2600, 1900), [2500, 2000]);
    assert.deepEqual(milestones.listCrossedWarningMilestones(3000, 2990), []);
  });
});

describe('wallet monitor in-memory repository stubs', () => {
  let state;
  const deductions = new Set();
  const notificationClaims = new Set();

  function loadMonitor(mocks) {
    jestResetModules();
    stubModule('../src/db/connection', {
      isMongoConfigured: () => true,
      withTransaction: async (fn) => fn(null),
      connectMongo: async () => ({}),
      getDb: async () => ({}),
    });
    stubModule('../src/repositories/walletMonitoring.repository', mocks.walletRepo);
    stubModule('../src/repositories/smsBillingDeduction.repository', mocks.deductionRepo);
    stubModule('../src/repositories/walletNotificationClaim.repository', mocks.claimRepo ?? {
      claimNotification: async (key) => {
        if (notificationClaims.has(key)) return false;
        notificationClaims.add(key);
        return true;
      },
    });
    stubModule('../src/services/wallet/walletAlertNotification.service', mocks.alerts);
    if (mocks.walletApi) {
      stubModule('../src/services/sms/providers/fast2smsWallet', mocks.walletApi);
    }
    process.env.FAST2SMS_WALLET_MONITOR_ENABLED = 'true';
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/test';
    process.env.FAST2SMS_SMS_COST = '0.25';
    process.env.FAST2SMS_WALLET_WARNING_THRESHOLD = '25';
    process.env.FAST2SMS_WALLET_CRITICAL_THRESHOLD = '10';
    delete require.cache[require.resolve('../src/config/env')];
    return require('../src/services/wallet/fast2smsWalletMonitor.service');
  }

  function jestResetModules() {
    const paths = [
      '../src/services/wallet/fast2smsWalletMonitor.service',
      '../src/config/env',
      '../src/db/connection',
      '../src/repositories/walletMonitoring.repository',
      '../src/repositories/smsBillingDeduction.repository',
      '../src/repositories/walletNotificationClaim.repository',
      '../src/services/wallet/walletAlertNotification.service',
      '../src/services/sms/providers/fast2smsWallet',
    ];
    for (const p of paths) {
      try { delete require.cache[require.resolve(p)]; } catch { /* ignore */ }
    }
  }

  function stubModule(resolvedPath, exports) {
    const id = require.resolve(resolvedPath);
    require.cache[id] = { id, filename: id, loaded: true, exports };
  }

  function defaultWalletRepo() {
    return {
      getState: async () => state,
      upsertState: async (doc) => { state = { ...state, ...doc }; return state; },
      deductEstimatedBalancePaise: async (cost) => {
        state.estimatedBalancePaise -= cost;
        state.totalBillableSmsSinceSync += 1;
        return { matched: true, state: { ...state } };
      },
      patchState: async (patch) => { state = { ...state, ...patch }; return state; },
      PROVIDER: 'fast2sms',
    };
  }

  function defaultAlerts(track) {
    return {
      sendWarningMilestoneAlert: async (ctx) => {
        track.warnings.push(ctx.milestonePaise);
        return { delivered: true };
      },
      sendCriticalThresholdAlert: async () => {
        track.criticalEntry += 1;
        return { delivered: true };
      },
      sendCriticalTransactionAlert: async (ctx) => {
        track.criticalTxn.push(ctx.transactionReference);
        return { delivered: true };
      },
      sendRecoveryAlert: async () => {
        track.recovery += 1;
        return { delivered: true };
      },
    };
  }

  beforeEach(() => {
    state = {
      provider: 'fast2sms',
      estimatedBalancePaise: 3000,
      actualBalancePaise: 3000,
      alertStatus: 'NORMAL',
      alertCycleId: 1,
      criticalModeEnabled: false,
      totalBillableSmsSinceSync: 0,
      lastWarningMilestonePaise: null,
    };
    deductions.clear();
    notificationClaims.clear();
  });

  it('6–8. billable deduction + duplicate prevention', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: {
        insertDeduction: async ({ billingReferenceId }) => {
          if (deductions.has(billingReferenceId)) return 'duplicate';
          deductions.add(billingReferenceId);
          return 'inserted';
        },
      },
      alerts: defaultAlerts(track),
    });

    const body = { return: true, request_id: 'abc123' };
    await monitor.recordBillableSmsIfApplicable({
      route: 'dlt',
      phone: '9999999999',
      logContext: { requestId: 'req1' },
      providerBody: body,
      httpOk: true,
    });
    await monitor.recordBillableSmsIfApplicable({
      route: 'dlt',
      phone: '9999999999',
      logContext: { requestId: 'req1' },
      providerBody: body,
      httpOk: true,
    });
    assert.equal(deductions.size, 1);
    assert.equal(state.totalBillableSmsSinceSync, 1);
  });

  it('7. non-billable SMS exclusion', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    const monitor = loadMonitor({
      walletRepo: {
        getState: async () => state,
        upsertState: async () => {},
        deductEstimatedBalancePaise: async () => assert.fail('should not deduct'),
        patchState: async () => state,
      },
      deductionRepo: { insertDeduction: async () => assert.fail('should not insert') },
      alerts: defaultAlerts(track),
    });

    await monitor.recordBillableSmsIfApplicable({
      route: 'q',
      phone: '1',
      logContext: {},
      providerBody: { return: false },
      httpOk: true,
    });
    assert.equal(deductions.size, 0);
    assert.equal(track.criticalTxn.length, 0);
  });

  it('1–3. orange notifications at ₹25, ₹20, ₹15 after wallet verify', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
      walletApi: {
        fetchWalletBalance: async () => ({
          ok: true,
          balancePaise: 2490,
          smsCount: 5,
        }),
      },
    });

    await monitor.verifyAndNotifyWarningMilestone(2500, { billingReferenceId: 'fast2sms:t1' });
    assert.deepEqual(track.warnings, [2500]);
    assert.equal(state.lastWarningMilestonePaise, 2500);

    await monitor.verifyAndNotifyWarningMilestone(2500, { billingReferenceId: 'fast2sms:t2' });
    assert.deepEqual(track.warnings, [2500]);

    state = { ...state, estimatedBalancePaise: 1990 };
    stubModule('../src/services/sms/providers/fast2smsWallet', {
      fetchWalletBalance: async () => ({ ok: true, balancePaise: 1980, smsCount: 3 }),
    });
    delete require.cache[require.resolve('../src/services/wallet/fast2smsWalletMonitor.service')];
    const monitor2 = require('../src/services/wallet/fast2smsWalletMonitor.service');
    await monitor2.verifyAndNotifyWarningMilestone(2000, { billingReferenceId: 'fast2sms:t3' });

    stubModule('../src/services/sms/providers/fast2smsWallet', {
      fetchWalletBalance: async () => ({ ok: true, balancePaise: 1490, smsCount: 2 }),
    });
    delete require.cache[require.resolve('../src/services/wallet/fast2smsWalletMonitor.service')];
    const monitor3 = require('../src/services/wallet/fast2smsWalletMonitor.service');
    await monitor3.verifyAndNotifyWarningMilestone(1500, { billingReferenceId: 'fast2sms:t4' });
    assert.deepEqual(track.warnings, [2500, 2000, 1500]);
  });

  it('4. red critical at ₹10 with verify', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
      walletApi: {
        fetchWalletBalance: async () => ({
          ok: true,
          balancePaise: 1000,
          smsCount: 1,
        }),
      },
    });

    await monitor.verifyAndNotifyCriticalEntry({ billingReferenceId: 'fast2sms:entry' });
    assert.equal(track.criticalEntry, 1);
    assert.equal(state.criticalModeEnabled, true);
    await monitor.verifyAndNotifyCriticalEntry({ billingReferenceId: 'fast2sms:entry2' });
    assert.equal(track.criticalEntry, 1);
  });

  it('5. critical transaction email per billable SMS in critical mode', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    state = {
      ...state,
      criticalModeEnabled: true,
      estimatedBalancePaise: 975,
      lastVerifiedBalancePaise: 1000,
    };
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
    });

    await monitor.notifyCriticalTransactionIfNeeded('fast2sms:txn-a', state);
    await monitor.notifyCriticalTransactionIfNeeded('fast2sms:txn-a', state);
    state.estimatedBalancePaise = 950;
    await monitor.notifyCriticalTransactionIfNeeded('fast2sms:txn-b', state);
    assert.deepEqual(track.criticalTxn, ['fast2sms:txn-a', 'fast2sms:txn-b']);
    assert.equal(notificationClaims.size, 2);
  });

  it('handleAlertsAfterDeduction triggers milestone then critical entry', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    let fetchCount = 0;
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
      walletApi: {
        fetchWalletBalance: async () => {
          fetchCount += 1;
          return {
            ok: true,
            balancePaise: 950,
            smsCount: 1,
          };
        },
      },
    });

    await monitor.handleAlertsAfterDeduction({
      previousEstimate: 2600,
      newState: { ...state, estimatedBalancePaise: 975, criticalModeEnabled: false },
      billingReferenceId: 'fast2sms:big-drop',
    });
    assert.ok(track.warnings.includes(2500));
    assert.ok(track.warnings.includes(2000));
    assert.ok(track.warnings.includes(1500));
    assert.equal(track.criticalEntry, 1);
    assert.ok(fetchCount >= 4);
  });

  it('9. wallet API failure sets pending verification', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
      walletApi: {
        fetchWalletBalance: async () => ({ ok: false, balancePaise: null }),
      },
    });

    await monitor.verifyAndNotifyWarningMilestone(2500, {});
    assert.equal(state.pendingVerification, true);
    assert.equal(state.pendingVerificationLevel, 'WARN:2500');
    assert.equal(track.warnings.length, 0);
    assert.equal(notificationClaims.size, 0);
  });

  it('10–12. recovery email and new alert cycle after recharge', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    state = {
      ...state,
      alertStatus: 'CRITICAL',
      criticalModeEnabled: true,
      alertCycleId: 2,
      lastWarningMilestonePaise: 1500,
    };
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
    });

    const recovered = await monitor.applyRecoveryFromVerifiedWallet(state, {
      balancePaise: 3000,
      smsCount: 50,
    });
    assert.equal(recovered, true);
    assert.equal(track.recovery, 1);
    assert.equal(state.criticalModeEnabled, false);
    assert.equal(state.alertCycleId, 3);
    assert.equal(state.lastWarningMilestonePaise, null);
  });

  it('13. persisted state fields survive patch (restart persistence)', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    const repo = defaultWalletRepo();
    const monitor = loadMonitor({
      walletRepo: repo,
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
      walletApi: {
        fetchWalletBalance: async () => ({ ok: true, balancePaise: 2480, smsCount: 2 }),
      },
    });

    await monitor.verifyAndNotifyWarningMilestone(2500, { billingReferenceId: 'x' });
    const reloaded = await repo.getState();
    assert.equal(reloaded.alertCycleId, 1);
    assert.equal(reloaded.lastWarningMilestonePaise, 2500);
    assert.equal(reloaded.alertStatus, 'WARNING');
  });

  it('concurrent milestone claims only deliver once per cycle', async () => {
    const track = { warnings: [], criticalEntry: 0, criticalTxn: [], recovery: 0 };
    const monitor = loadMonitor({
      walletRepo: defaultWalletRepo(),
      deductionRepo: { insertDeduction: async () => 'inserted' },
      alerts: defaultAlerts(track),
      walletApi: {
        fetchWalletBalance: async () => ({ ok: true, balancePaise: 2490, smsCount: 2 }),
      },
    });

    await Promise.all([
      monitor.verifyAndNotifyWarningMilestone(2500, { billingReferenceId: 'a' }),
      monitor.verifyAndNotifyWarningMilestone(2500, { billingReferenceId: 'b' }),
    ]);
    assert.equal(track.warnings.filter((m) => m === 2500).length, 1);
  });
});

describe('daily report wallet section', () => {
  it('17–18. renders wallet section and stale marker', () => {
    delete require.cache[require.resolve('../src/config/env')];
    process.env.FAST2SMS_WALLET_MONITOR_ENABLED = 'true';
    process.env.FAST2SMS_SMS_COST = '0.25';
    const monitor = require('../src/services/wallet/fast2smsWalletMonitor.service');
    const htmlFresh = monitor.renderWalletOverviewForReport({
      actualBalancePaise: 2500,
      estimatedBalancePaise: 2400,
      billableSmsCount: 4,
      estimatedSpendPaise: 100,
      alertStatus: 'NORMAL',
      criticalModeEnabled: false,
      lastWarningMilestonePaise: 2500,
      lastSyncedAt: '2026-01-01T00:00:00.000Z',
      providerSmsCount: 10,
      walletStale: false,
    });
    assert.match(htmlFresh, /FAST2SMS WALLET OVERVIEW/);
    assert.match(htmlFresh, /Billable SMS/);
    assert.match(htmlFresh, /Critical mode/);
    assert.match(htmlFresh, /Last notified warning milestone/);

    const htmlStale = monitor.renderWalletOverviewForReport({
      actualBalancePaise: 2500,
      estimatedBalancePaise: 2400,
      billableSmsCount: 0,
      estimatedSpendPaise: 0,
      alertStatus: 'NORMAL',
      lastSyncedAt: null,
      providerSmsCount: null,
      walletStale: true,
    });
    assert.match(htmlStale, /last known good balance/i);
  });
});

describe('billing reference + stale balance', () => {
  it('5. billing reference uses provider request_id when present', () => {
    const monitor = require('../src/services/wallet/fast2smsWalletMonitor.service');
    const id = monitor.buildBillingReferenceId({
      route: 'dlt',
      phone: '999',
      logContext: { requestId: 'req-a' },
      providerBody: { request_id: 'provider-1' },
    });
    assert.equal(id, 'fast2sms:provider-1');
  });

  it('API failure does not zero balances during sync', async () => {
    const state = {
      lastKnownGoodBalancePaise: 5000,
      estimatedBalancePaise: 4500,
      actualBalancePaise: 5000,
    };
    const stubs = {
      walletRepo: {
        getState: async () => state,
        patchState: async () => state,
        upsertState: async () => {},
      },
    };
    require.cache[require.resolve('../src/services/sms/providers/fast2smsWallet')] = {
      id: 'mock',
      filename: 'mock',
      loaded: true,
      exports: {
        fetchWalletBalance: async () => ({
          ok: false,
          balancePaise: null,
          message: 'timeout',
        }),
      },
    };
    process.env.FAST2SMS_WALLET_MONITOR_ENABLED = 'true';
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/test';
    delete require.cache[require.resolve('../src/config/env')];
    delete require.cache[require.resolve('../src/services/wallet/fast2smsWalletMonitor.service')];
    require.cache[require.resolve('../src/db/connection')] = {
      id: 'mock-db',
      filename: 'mock-db',
      loaded: true,
      exports: { isMongoConfigured: () => true },
    };
    require.cache[require.resolve('../src/repositories/walletMonitoring.repository')] = {
      id: 'mock-repo',
      filename: 'mock-repo',
      loaded: true,
      exports: stubs.walletRepo,
    };
    const monitor = require('../src/services/wallet/fast2smsWalletMonitor.service');
    const result = await monitor.syncActualWallet();
    assert.equal(result.stale, true);
    assert.equal(result.state.estimatedBalancePaise, 4500);
    assert.equal(result.state.lastKnownGoodBalancePaise, 5000);
  });
});

describe('scheduler overlap protection', () => {
  it('20. wallet monitor scheduler skips overlapping tick', async () => {
    delete require.cache[require.resolve('../src/services/wallet/walletMonitor.scheduler')];
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    require.cache[require.resolve('../src/services/wallet/fast2smsWalletMonitor.service')] = {
      id: 'mock',
      filename: 'mock',
      loaded: true,
      exports: {
        isEnabled: () => true,
        processPendingVerifications: async () => gate,
      },
    };
    const scheduler = require('../src/services/wallet/walletMonitor.scheduler');
    const first = scheduler.tick();
    const second = await scheduler.tick();
    assert.equal(second.skipped, true);
    release();
    await first;
  });
});
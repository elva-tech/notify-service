/**
 * Multi-tenant communication reporting — attribution, privacy, auth, env.
 */

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  serializeEmailTransaction,
  serializeSmsTransaction,
  emailAuditStatus,
  smsAuditStatus,
} = require('../src/services/reports/communicationAuditSerializer');
const { resolveTenant, UNATTRIBUTED_ID, safeCredentialRef } = require('../src/services/reports/tenantDirectory.service');
const { parseEmailList, isValidEmail } = require('../src/utils/emailList');

const directory = {
  brands: new Map([
    ['enandi', { brandId: 'enandi', brandName: 'Enandi' }],
  ]),
  applications: new Map([
    ['app-1', { applicationId: 'app-1', applicationName: 'enandi-prod', brandId: 'enandi', appId: 'enandi-app' }],
  ]),
  appIdByApplicationId: new Map([['app-1', 'enandi-app']]),
};

describe('tenant directory', () => {
  it('marks unknown brand as UNATTRIBUTED', () => {
    const t = resolveTenant(null, null, directory);
    assert.equal(t.tenantId, UNATTRIBUTED_ID);
    assert.match(t.accountName, /Unattributed/i);
  });

  it('resolves application name over brand name', () => {
    const t = resolveTenant('enandi', 'app-1', directory);
    assert.equal(t.accountName, 'enandi-prod');
    assert.equal(t.appId, 'enandi-app');
  });

  it('safe credential ref never exposes full id', () => {
    const ref = safeCredentialRef('cred-abcdefghijklmnop');
    assert.ok(ref.startsWith('cred_…'));
    assert.ok(!ref.includes('abcdefghijklmnop'));
  });
});

describe('message privacy serializer', () => {
  it('suppresses body on successful email', () => {
    const row = serializeEmailTransaction({
      transactionId: 'ntf_1',
      brandId: 'enandi',
      applicationId: 'app-1',
      finalOutcome: 'ACCEPTED',
      selectedProvider: 'resend',
      recipient: { valueNormalized: 'a@b.com' },
      attempts: [{ provider: 'resend', outcome: 'ACCEPTED' }],
      htmlBody: 'secret otp 1234',
      createdAt: new Date(),
    }, directory, { includeFailedBodies: true });
    assert.equal(row.status, 'success');
    assert.equal(row.messageBody, undefined);
  });

  it('shows body for failed email when includeFailedBodies', () => {
    const row = serializeEmailTransaction({
      transactionId: 'ntf_2',
      brandId: 'enandi',
      finalOutcome: 'FAILED',
      recipient: { valueNormalized: 'a@b.com' },
      attempts: [{ provider: 'brevo', outcome: 'FAILED', message: 'bounce' }],
      htmlBody: 'failed content',
      createdAt: new Date(),
    }, directory, { includeFailedBodies: true });
    assert.equal(row.status, 'failed');
    assert.equal(row.messageBody, 'failed content');
  });

  it('SMS success never includes content even when requested', () => {
    const row = serializeSmsTransaction({
      messageId: 'm1',
      brandId: 'enandi',
      channel: 'SMS',
      status: 'provider_accepted',
      recipient: { valueNormalized: '+919999999999' },
      content: 'hello',
      provider: { name: 'fast2sms' },
      createdAt: new Date(),
    }, directory, { includeFailedBodies: true });
    assert.equal(smsAuditStatus({ status: 'provider_accepted' }), 'success');
    assert.equal(row.messageBody, undefined);
  });

  it('SMS failed may include body for admins', () => {
    const row = serializeSmsTransaction({
      messageId: 'm2',
      brandId: 'venkatesh-traders',
      status: 'failed',
      content: 'sms fail body',
      recipient: { valueNormalized: '+919999999999' },
      provider: { name: 'fast2sms', errorMessage: 'DLT error' },
      createdAt: new Date(),
    }, directory, { includeFailedBodies: true });
    assert.equal(emailAuditStatus({ finalOutcome: 'UNKNOWN' }), 'unknown');
    assert.equal(row.status, 'failed');
    assert.equal(row.messageBody, 'sms fail body');
  });
});

describe('NOTIFY_DAILY_REPORT_EMAILS precedence', () => {
  const prevMulti = process.env.NOTIFY_DAILY_REPORT_EMAILS;
  const prevSingle = process.env.NOTIFY_DAILY_REPORT_EMAIL;

  afterEach(() => {
    if (prevMulti !== undefined) process.env.NOTIFY_DAILY_REPORT_EMAILS = prevMulti;
    else delete process.env.NOTIFY_DAILY_REPORT_EMAILS;
    if (prevSingle !== undefined) process.env.NOTIFY_DAILY_REPORT_EMAIL = prevSingle;
    else delete process.env.NOTIFY_DAILY_REPORT_EMAIL;
    delete require.cache[require.resolve('../src/config/env')];
  });

  it('prefers NOTIFY_DAILY_REPORT_EMAILS list', () => {
    process.env.NOTIFY_DAILY_REPORT_EMAILS = 'a@x.com, b@x.com';
    process.env.NOTIFY_DAILY_REPORT_EMAIL = 'single@x.com';
    delete require.cache[require.resolve('../src/config/env')];
    const config = require('../src/config/env');
    assert.deepEqual(config.dailyReport.emails, ['a@x.com', 'b@x.com']);
  });

  it('parseEmailList validates and trims', () => {
    assert.deepEqual(parseEmailList('  ops@elvatech.in , bad, admin@elvatech.in '), [
      'ops@elvatech.in',
      'admin@elvatech.in',
    ]);
    assert.equal(isValidEmail('not-an-email'), false);
  });
});

describe('ops admin route wiring', () => {
  it('protects communication report endpoints with requireOpsAdmin', () => {
    const routesPath = path.join(__dirname, '../src/routes/ops.routes.js');
    const src = fs.readFileSync(routesPath, 'utf8');
    assert.match(src, /\/ops\/communication-reports\/overview[\s\S]*requireOpsAdmin/);
    assert.match(src, /\/ops\/communication-reports\/transactions\/:id[\s\S]*requireOpsAdmin/);
    assert.match(src, /\/ops\/communication-reports\/export[\s\S]*requireOpsAdmin/);
    assert.match(src, /\/ops\/communication-reports\/share-email[\s\S]*requireOpsAdmin/);
  });
});
const fs = require('fs');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const brandRequest = require('../src/services/brandRequest.service');
const brandRegistry = require('../src/services/brandRegistry.service');
const brandAdmin = require('../src/services/brandAdmin.service');
const brandStore = require('../src/services/brandStore.service');
const { buildScopesFromRequest } = require('../src/services/approvalProvisioning.service');

const TEST_BRAND = 'demo';

describe('brand lifecycle admin', () => {
  let originalRegistry;
  let originalRequests;
  let originalDemoStatus;

  before(() => {
    require('../src/businesses');
    originalRegistry = fs.readFileSync(brandRegistry.BRAND_REGISTRY_PATH, 'utf8');
    originalRequests = fs.existsSync(brandRequest.BRAND_REQUESTS_PATH)
      ? fs.readFileSync(brandRequest.BRAND_REQUESTS_PATH, 'utf8')
      : null;
    originalDemoStatus = brandRegistry.loadBrandRegistryFile().brands.demo?.status ?? 'active';
  });

  after(async () => {
    fs.writeFileSync(brandRegistry.BRAND_REGISTRY_PATH, originalRegistry, 'utf8');
    brandRegistry.invalidateBrandRegistryCache();
    if (originalRequests != null) {
      fs.writeFileSync(brandRequest.BRAND_REQUESTS_PATH, originalRequests, 'utf8');
    }
    await brandAdmin.setBrandOperationalStatus(TEST_BRAND, originalDemoStatus, 'test-restore');
  });

  it('suspends and reactivates a brand in registry', async () => {
    await brandAdmin.setBrandOperationalStatus(TEST_BRAND, 'suspended', 'test');
    const suspended = await brandStore.getBrand(TEST_BRAND);
    assert.equal(suspended.status, 'suspended');

    await brandAdmin.setBrandOperationalStatus(TEST_BRAND, 'active', 'test');
    const active = await brandStore.getBrand(TEST_BRAND);
    assert.equal(active.status, 'active');
  });

  it('lists email-scoped requests', () => {
    const document = brandRequest.loadBrandRequestsFile();
    document.requests.unshift({
      id: 'req_test_email_scope',
      requestKind: 'onboarding',
      status: 'approved',
      submittedAt: new Date().toISOString(),
      submittedBy: {
        name: 'Tester',
        email: 'unique-tester@example.com',
        team: 'QA',
        notes: null,
      },
      brandId: TEST_BRAND,
      brandName: 'Lifecycle Test',
      businessModule: 'apnakart',
      templates: { otp: ['LOGIN_OTP'], notify: [], email: [] },
      otpPolicy: { templateKey: 'LOGIN_OTP', dltEnabled: true, legacyRouteEnabled: false },
      approvedAt: new Date().toISOString(),
      rejectedAt: null,
      rejectionReason: null,
      reviewedBy: 'ops',
      notes: null,
    });
    fs.writeFileSync(brandRequest.BRAND_REQUESTS_PATH, `${JSON.stringify(document, null, 2)}\n`, 'utf8');

    assert.equal(brandRequest.emailHasIntegrationHistory('unique-tester@example.com'), true);
    const rows = brandRequest.listBrandRequestsForEmail('unique-tester@example.com');
    assert.ok(rows.some((r) => r.id === 'req_test_email_scope'));
  });

  it('builds scopes when EMAIL templates are added', () => {
    const scopes = buildScopesFromRequest({
      templates: { otp: [], notify: [], email: ['NOTIFY_USER', 'LOGIN_OTP'] },
    });
    assert.ok(scopes.includes('notify:email'));
    assert.ok(scopes.includes('otp:send'));
  });
});
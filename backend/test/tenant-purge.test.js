const fs = require('fs');
const path = require('path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

const brandRequest = require('../src/services/brandRequest.service');
const brandRegistry = require('../src/services/brandRegistry.service');
const { removeBrandRequestsByBrandId } = require('../src/services/brandRequest.service');
const { removeBrandFromRegistry } = require('../src/services/brandRegistry.service');

const TEST_BRAND_ID = 'purge-test-brand-xyz';

describe('tenant purge config helpers', () => {
  let originalRequests;
  let originalRegistry;

  before(() => {
    originalRequests = fs.existsSync(brandRequest.BRAND_REQUESTS_PATH)
      ? fs.readFileSync(brandRequest.BRAND_REQUESTS_PATH, 'utf8')
      : null;
    originalRegistry = fs.readFileSync(brandRegistry.BRAND_REGISTRY_PATH, 'utf8');
  });

  after(() => {
    if (originalRequests != null) {
      fs.writeFileSync(brandRequest.BRAND_REQUESTS_PATH, originalRequests, 'utf8');
    }
    if (originalRegistry != null) {
      fs.writeFileSync(brandRegistry.BRAND_REGISTRY_PATH, originalRegistry, 'utf8');
      brandRegistry.invalidateBrandRegistryCache();
    }
  });

  it('removes all brand-requests entries for a brandId', () => {
    const document = brandRequest.loadBrandRequestsFile();
    document.requests.unshift({
      id: 'req_test_purge_1',
      status: 'approved',
      brandId: TEST_BRAND_ID,
      brandName: 'Purge Test',
      businessModule: 'apnakart',
      templates: { otp: [], notify: [], email: [] },
      submittedAt: new Date().toISOString(),
      submittedBy: { name: 'Test', email: 'test@example.com', team: 'QA', notes: null },
      otpPolicy: { templateKey: 'LOGIN_OTP', dltEnabled: true, legacyRouteEnabled: false },
    });
    fs.writeFileSync(brandRequest.BRAND_REQUESTS_PATH, `${JSON.stringify(document, null, 2)}\n`, 'utf8');

    const dry = removeBrandRequestsByBrandId(TEST_BRAND_ID, { dryRun: true });
    assert.equal(dry.removedCount, 1);

    const removed = removeBrandRequestsByBrandId(TEST_BRAND_ID);
    assert.equal(removed.removedCount, 1);
    assert.ok(removed.removedRequestIds.includes('req_test_purge_1'));

    const afterDoc = brandRequest.loadBrandRequestsFile();
    assert.ok(!afterDoc.requests.some((r) => r.brandId === TEST_BRAND_ID));
  });

  it('removeBrandFromRegistry dry-run detects existing registry keys', () => {
    const document = brandRegistry.loadBrandRegistryFile();
  const existingBrandId = Object.keys(document.brands ?? {})[0];
    assert.ok(existingBrandId, 'expected at least one brand in registry fixture');

    const dry = removeBrandFromRegistry(existingBrandId, { dryRun: true });
    assert.equal(dry.removed, true);

    const absent = removeBrandFromRegistry('no-such-brand', { dryRun: true });
    assert.equal(absent.removed, false);
  });
});
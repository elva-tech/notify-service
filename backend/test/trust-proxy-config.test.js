const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const ORIGINAL = { ...process.env };

describe('trust proxy config', () => {
  afterEach(() => {
    process.env = { ...ORIGINAL };
    delete require.cache[require.resolve('../src/config/env')];
  });

  it('defaults to enabled in production when TRUST_PROXY unset', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.TRUST_PROXY;
    delete require.cache[require.resolve('../src/config/env')];
    const config = require('../src/config/env');
    assert.equal(config.trustProxy, 1);
  });

  it('defaults to disabled in development when TRUST_PROXY unset', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.TRUST_PROXY;
    delete require.cache[require.resolve('../src/config/env')];
    const config = require('../src/config/env');
    assert.equal(config.trustProxy, false);
  });

  it('honors TRUST_PROXY=false in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.TRUST_PROXY = 'false';
    delete require.cache[require.resolve('../src/config/env')];
    const config = require('../src/config/env');
    assert.equal(config.trustProxy, false);
  });
});
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { wrapPlatformHtmlEmail, emailShell } = require('../src/services/email/platformEmailHtml');

describe('platformEmailHtml', () => {
  it('wrapPlatformHtmlEmail wraps inner HTML with optional title', () => {
    const html = wrapPlatformHtmlEmail('<p>code</p>', { title: 'Portal sign-in code' });
    assert.ok(html.includes('<!DOCTYPE html>'));
    assert.ok(html.includes('Portal sign-in code'));
    assert.ok(html.includes('<p>code</p>'));
    assert.equal(html, emailShell('<h2 style="margin:0 0 16px;font-size:20px;">Portal sign-in code</h2><p>code</p>'));
  });
});
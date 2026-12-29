/**
 * Parse comma-separated email lists for ops notifications.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/i;

function isValidEmail(value) {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 254) {
    return false;
  }
  return EMAIL_RE.test(trimmed);
}

/**
 * @param {string|undefined|null} raw
 * @returns {string[]}
 */
function parseEmailList(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return [];
  }
  const seen = new Set();
  const out = [];
  for (const part of raw.split(',')) {
    const email = part.trim();
    if (!email || !isValidEmail(email)) {
      continue;
    }
    const key = email.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(email);
  }
  return out;
}

module.exports = {
  isValidEmail,
  parseEmailList,
};
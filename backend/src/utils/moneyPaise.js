/**
 * Integer paise (1 INR = 100 paise) helpers — avoid float money comparisons.
 */

function parseInrToPaise(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const raw = String(value).trim();
  if (!raw) {
    return null;
  }
  if (!/^-?\d+(\.\d{1,4})?$/.test(raw)) {
    return null;
  }
  const negative = raw.startsWith('-');
  const normalized = negative ? raw.slice(1) : raw;
  const [whole, frac = ''] = normalized.split('.');
  const fracPadded = `${frac}0000`.slice(0, 4);
  const paiseFromFrac = Math.round(Number(fracPadded.slice(0, 2) + (fracPadded.length > 2 ? `.${fracPadded.slice(2)}` : '')));
  const wholePaise = Number(whole) * 100;
  const total = wholePaise + paiseFromFrac;
  return negative ? -total : total;
}

function formatPaiseAsInr(paise) {
  if (paise === null || paise === undefined || Number.isNaN(paise)) {
    return '—';
  }
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;
  const str = `${rupees}.${String(rem).padStart(2, '0')}`;
  return negative ? `-${str}` : str;
}

function subtractPaise(a, b) {
  return Math.trunc(a) - Math.trunc(b);
}

function comparePaise(a, b) {
  return Math.trunc(a) - Math.trunc(b);
}

module.exports = {
  parseInrToPaise,
  formatPaiseAsInr,
  subtractPaise,
  comparePaise,
};
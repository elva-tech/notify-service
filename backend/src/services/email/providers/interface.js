/**
 * Email provider interface contract (Phase 3).
 *
 * Each provider module must export:
 * - name: string
 * - isConfigured(): boolean
 * - isEnabled(): boolean
 * - sendEmail({ to, subject, html, fromEmail?, fromName? }): Promise<EmailProviderResult>
 */

/**
 * @typedef {object} EmailSendInput
 * @property {string|string[]} to
 * @property {string} subject
 * @property {string} html
 * @property {string} [fromEmail]
 * @property {string} [fromName]
 */

function normalizeToArray(to) {
  if (Array.isArray(to)) {
    return to.map((e) => (typeof e === 'string' ? e.trim() : '')).filter(Boolean);
  }
  if (typeof to === 'string' && to.trim()) {
    return [to.trim()];
  }
  throw new Error('At least one recipient email is required');
}

module.exports = {
  normalizeToArray,
};

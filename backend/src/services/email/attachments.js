/**
 * Normalize outbound email attachments for provider adapters.
 * @typedef {{ filename: string, content: Buffer|string, contentType?: string }} EmailAttachmentInput
 */

/**
 * @param {EmailAttachmentInput[]|undefined|null} attachments
 * @returns {{ filename: string, content: Buffer, contentType: string }[]}
 */
function normalizeAttachments(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return [];
  }
  const out = [];
  for (const raw of attachments) {
    if (!raw?.filename || !raw.content) {
      continue;
    }
    const content = Buffer.isBuffer(raw.content)
      ? raw.content
      : Buffer.from(String(raw.content), 'utf8');
    out.push({
      filename: String(raw.filename).replace(/[^\w.\-]+/g, '_'),
      content,
      contentType: raw.contentType || 'application/octet-stream',
    });
  }
  return out;
}

/**
 * @param {Buffer} buf
 */
function toBase64(buf) {
  return buf.toString('base64');
}

module.exports = {
  normalizeAttachments,
  toBase64,
};
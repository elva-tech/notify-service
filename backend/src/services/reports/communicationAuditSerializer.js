/**
 * Admin communication audit serialization with mandatory message-body privacy.
 */

const { maskRecipient, sanitizeErrorCategory } = require('../alerts/failureAlert.service');
const { resolveTenant, safeCredentialRef } = require('./tenantDirectory.service');

/**
 * @param {object} emailDoc
 * @returns {'success'|'failed'|'unknown'|'pending'}
 */
function emailAuditStatus(emailDoc) {
  const outcome = emailDoc.finalOutcome || emailDoc.status;
  if (outcome === 'ACCEPTED' || outcome === 'SUCCESS') {
    return 'success';
  }
  if (outcome === 'FAILED') {
    return 'failed';
  }
  if (outcome === 'UNKNOWN') {
    return 'unknown';
  }
  return 'pending';
}

/**
 * @param {object} smsDoc
 * @returns {'success'|'failed'|'unknown'|'pending'}
 */
function smsAuditStatus(smsDoc) {
  const status = smsDoc.status;
  if (status === 'provider_accepted') {
    return 'success';
  }
  if (status === 'failed') {
    return 'failed';
  }
  if (status === 'unknown') {
    return 'unknown';
  }
  if (status === 'created' || status === 'processing' || status === 'pending') {
    return 'pending';
  }
  return 'unknown';
}

function extractEmailBody(emailDoc) {
  if (typeof emailDoc.htmlBody === 'string' && emailDoc.htmlBody.trim()) {
    return emailDoc.htmlBody;
  }
  if (typeof emailDoc.textBody === 'string' && emailDoc.textBody.trim()) {
    return emailDoc.textBody;
  }
  if (typeof emailDoc.content === 'string' && emailDoc.content.trim()) {
    return emailDoc.content;
  }
  return null;
}

function extractSmsBody(smsDoc) {
  if (typeof smsDoc.content === 'string' && smsDoc.content.trim()) {
    return smsDoc.content;
  }
  if (smsDoc.content?.body && typeof smsDoc.content.body === 'string') {
    return smsDoc.content.body;
  }
  if (smsDoc.template?.body && typeof smsDoc.template.body === 'string') {
    return smsDoc.template.body;
  }
  return null;
}

/**
 * @param {object} emailDoc
 * @param {object} directory
 * @param {{ includeFailedBodies?: boolean }} [options]
 */
function serializeEmailTransaction(emailDoc, directory, options = {}) {
  const tenant = resolveTenant(emailDoc.brandId, emailDoc.applicationId, directory);
  const attempts = Array.isArray(emailDoc.attempts) ? emailDoc.attempts : [];
  const lastAttempt = attempts[attempts.length - 1] || {};
  const auditStatus = emailAuditStatus(emailDoc);
  const recipientRaw = emailDoc.recipient?.valueNormalized
    || emailDoc.recipient?.email
    || null;

  const row = {
    channel: 'EMAIL',
    communicationType: 'email',
    transactionId: emailDoc.transactionId ?? null,
    messageId: emailDoc.messageId ?? null,
    requestId: emailDoc.requestId ?? null,
    tenantId: tenant.tenantId,
    accountName: tenant.accountName,
    brandId: tenant.brandId,
    applicationId: tenant.applicationId,
    appId: tenant.appId,
    credentialRef: safeCredentialRef(emailDoc.credentialId),
    provider: emailDoc.selectedProvider ?? lastAttempt.provider ?? null,
    status: auditStatus,
    recipientMasked: maskRecipient(recipientRaw, 'email'),
    attemptCount: attempts.length,
    failureCategory: auditStatus === 'failed'
      ? sanitizeErrorCategory(lastAttempt.message || emailDoc.failureReason)
      : null,
    failureReason: auditStatus === 'failed'
      ? (lastAttempt.message || emailDoc.failureReason || null)
      : null,
    providerReferenceId: lastAttempt.providerMessageId
      || emailDoc.providerMessageId
      || null,
    providerResponseStatus: lastAttempt.statusCode ?? null,
    createdAt: emailDoc.createdAt ?? null,
    completedAt: emailDoc.completedAt ?? null,
    timestamp: emailDoc.completedAt || emailDoc.createdAt || null,
    fallbackOccurred: attempts.length > 1,
    attempts: attempts.map((a) => ({
      provider: a.provider ?? null,
      outcome: a.outcome ?? null,
      statusCode: a.statusCode ?? null,
      message: sanitizeErrorCategory(a.message),
      at: a.attemptedAt ?? a.createdAt ?? null,
    })),
  };

  if (auditStatus === 'failed' && options.includeFailedBodies) {
    row.messageBody = extractEmailBody(emailDoc);
  }

  return row;
}

/**
 * @param {object} smsDoc
 * @param {object} directory
 * @param {{ includeFailedBodies?: boolean }} [options]
 */
function serializeSmsTransaction(smsDoc, directory, options = {}) {
  const tenant = resolveTenant(smsDoc.brandId, smsDoc.applicationId, directory);
  const auditStatus = smsAuditStatus(smsDoc);
  const recipientRaw = smsDoc.recipient?.valueNormalized || null;

  const row = {
    channel: 'SMS',
    communicationType: 'sms',
    transactionId: smsDoc.transactionId ?? null,
    messageId: smsDoc.messageId ?? null,
    requestId: smsDoc.requestId ?? null,
    tenantId: tenant.tenantId,
    accountName: tenant.accountName,
    brandId: tenant.brandId,
    applicationId: tenant.applicationId,
    appId: tenant.appId,
    credentialRef: safeCredentialRef(smsDoc.credentialId),
    provider: smsDoc.provider?.name ?? 'fast2sms',
    status: auditStatus,
    recipientMasked: maskRecipient(recipientRaw, 'phone'),
    attemptCount: smsDoc.provider?.attemptCount ?? 1,
    failureCategory: auditStatus === 'failed'
      ? sanitizeErrorCategory(smsDoc.provider?.errorMessage)
      : null,
    failureReason: auditStatus === 'failed'
      ? (smsDoc.provider?.errorMessage || null)
      : null,
    providerReferenceId: smsDoc.provider?.messageId ?? null,
    providerResponseStatus: smsDoc.provider?.httpStatus ?? null,
    createdAt: smsDoc.createdAt ?? null,
    completedAt: smsDoc.timing?.sentAt || smsDoc.timing?.failedAt || null,
    timestamp: smsDoc.timing?.sentAt
      || smsDoc.timing?.failedAt
      || smsDoc.createdAt
      || null,
    fallbackOccurred: false,
    attempts: [{
      provider: smsDoc.provider?.name ?? 'fast2sms',
      outcome: auditStatus === 'success' ? 'ACCEPTED' : auditStatus.toUpperCase(),
      statusCode: smsDoc.provider?.httpStatus ?? null,
      message: sanitizeErrorCategory(smsDoc.provider?.errorMessage),
      at: smsDoc.timing?.sentAt || smsDoc.createdAt || null,
    }],
  };

  if (auditStatus === 'failed' && options.includeFailedBodies) {
    row.messageBody = extractSmsBody(smsDoc);
  }

  return row;
}

/**
 * Strip messageBody from list responses unless explicitly allowed for failed only.
 * @param {object} row
 */
function stripMessageBodyForList(row) {
  if (!row || typeof row !== 'object') {
    return row;
  }
  const { messageBody, ...rest } = row;
  return rest;
}

module.exports = {
  emailAuditStatus,
  smsAuditStatus,
  serializeEmailTransaction,
  serializeSmsTransaction,
  stripMessageBodyForList,
  extractEmailBody,
  extractSmsBody,
};
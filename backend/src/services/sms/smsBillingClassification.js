/**
 * Fast2SMS billing classification.
 *
 * ASSUMPTION (documented): Fast2SMS charges when the API accepts the submission
 * (HTTP 2xx and JSON `return !== false`). Failed HTTP responses and `return:false`
 * are treated as non-billable. Delivery outcome downstream is not tracked in this
 * service and is not used for wallet deduction.
 *
 * @param {{ httpOk: boolean, body: unknown }} outcome
 * @returns {boolean}
 */
function isBillableFast2SmsOutcome({ httpOk, body }) {
  if (!httpOk) {
    return false;
  }
  if (body != null && typeof body === 'object' && Object.prototype.hasOwnProperty.call(body, 'return')) {
    return body.return !== false;
  }
  return true;
}

module.exports = {
  isBillableFast2SmsOutcome,
};
/**
 * One-shot live email verification for Fast2SMS wallet monitoring templates.
 * Does not modify wallet monitoring MongoDB state.
 */
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const recipient = process.argv[2] || 'arunpn866@gmail.com';
const {
  sendWalletMonitoringTestEmail,
  isEmailConfigured,
} = require('../src/services/wallet/walletAlertNotification.service');

async function main() {
  if (!isEmailConfigured()) {
    console.error(
      'Email not configured: enable Brevo/Resend/SendGrid (BREVO_ENABLED, RESEND_ENABLED, or SENDGRID_ENABLED) with API keys and from addresses.',
    );
    process.exit(2);
  }
  const result = await sendWalletMonitoringTestEmail(recipient);
  console.log(JSON.stringify({
    recipient,
    sent: result.sent,
    reason: result.reason,
    provider: result.provider ?? null,
    transactionId: result.transactionId ?? null,
    message: result.message ?? null,
  }, null, 2));
  process.exit(result.sent ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
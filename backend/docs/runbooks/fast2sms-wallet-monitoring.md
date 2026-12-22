# Fast2SMS wallet monitoring

## Architecture

1. **Wallet API** — `POST https://www.fast2sms.com/dev/wallet` via `fast2smsWallet.js` (uses existing `FAST2SMS_API_KEY` authorization header).
2. **Internal tracking** — MongoDB `walletMonitoring` document (`provider: fast2sms`) stores actual/estimated balances in **integer paise**.
3. **Billable SMS deductions** — After Fast2SMS accepts a submission (`HTTP 2xx` and `return !== false`), `recordBillableSmsIfApplicable` inserts a deduped row in `smsBillingDeductions` and atomically decrements estimated balance.
4. **Milestone alerts** — Orange WARNING emails at verified downward crossings of **₹25**, **₹20**, and **₹15** (wallet API verification required per milestone).
5. **Critical mode** — Red CRITICAL email when verified balance reaches **₹10**; `criticalModeEnabled` then sends a CRITICAL email for **each** confirmed billable SMS (no wallet API per txn unless pending recovery).
6. **Notification dedupe** — MongoDB `walletNotificationClaims` (unique `notificationKey`) plus `alertCycleId` (incremented on recovery) prevent duplicate milestone/transaction alerts.
7. **Daily report** — Morning scheduler embeds **FAST2SMS WALLET OVERVIEW** (alert state, critical mode, last warning milestone).

## Billing assumption

Fast2SMS is treated as billable on successful API acceptance (`return: true`, HTTP 2xx). Failed/rejected API calls are not deducted. Downstream delivery status is not used (isolated in `smsBillingClassification.js`).

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `FAST2SMS_WALLET_MONITOR_ENABLED` | `true` | Master switch (requires `MONGODB_URI`) |
| `FAST2SMS_SMS_COST` | `0.25` | INR per billable SMS |
| `FAST2SMS_WALLET_WARNING_THRESHOLD` | `25` | INR — verified warning |
| `FAST2SMS_WALLET_CRITICAL_THRESHOLD` | `10` | INR — verified critical |
| `FAST2SMS_WALLET_CHECK_INTERVAL` | `60` | Minutes between pending verification retries |
| `FAST2SMS_WALLET_ALERT_EMAILS` | (empty) | Comma-separated; falls back to `ADMIN_NOTIFY_EMAIL` |
| `NOTIFY_DAILY_REPORT_*` | see `.env.example` | Morning report email + timezone |

## Alert lifecycle

- **NORMAL** — no active milestone notifications in the current `alertCycleId`.
- **WARNING** — at least one orange milestone (₹25/₹20/₹15) notified with verified wallet API balance.
- **CRITICAL** — verified ₹10 threshold crossed; `criticalModeEnabled=true`; each billable SMS triggers an additional CRITICAL transaction email until recovery.
- **Recovery** — verified balance ≥ ₹25 resets milestones, disables critical mode, increments `alertCycleId`, and optionally sends one recovery email.

Pending wallet API failures set `pendingVerification` / `pendingVerificationLevel`; `walletMonitor.scheduler.js` retries.

### MongoDB fields (`walletMonitoring`)

| Field | Purpose |
|-------|---------|
| `lastWarningMilestonePaise` | Last orange milestone notified |
| `lastCriticalMilestonePaise` | Critical entry milestone |
| `alertStatus` | `NORMAL` / `WARNING` / `CRITICAL` |
| `criticalModeEnabled` | Per-SMS critical emails active |
| `lastCriticalTransactionReference` | Last billable SMS reference alerted in critical mode |
| `alertCycleId` | Increments on recovery; scopes milestone dedupe keys |
| `lastAlertAt` | Last alert email timestamp |
| `lastVerifiedBalancePaise` | Last wallet API balance used for alerts |
| `pendingVerification` / `pendingVerificationLevel` | Deferred milestone/critical verify |

## Testing

```bash
cd backend
npm test
```

Tests mock Fast2SMS HTTP responses and use in-memory repository stubs (no live SMS/email).

Live wallet alert template check (optional, no MongoDB mutation):

```bash
node scripts/send-wallet-monitoring-test-email.cjs arunpn866@gmail.com
```

Requires `SENDGRID_API_KEY` and `EMAIL_FROM` (via `email.service.js` abstraction).

## Deployment

1. Set `MONGODB_URI` and `MONGODB_DATABASE`.
2. Configure thresholds and `FAST2SMS_WALLET_ALERT_EMAILS` or `ADMIN_NOTIFY_EMAIL`.
3. Restart the API — indexes are ensured on startup; schedulers start with the server.
4. Monitor logs: `fast2sms_wallet_*`, `daily_report_*`.

Wallet monitoring failures never block SMS sending.
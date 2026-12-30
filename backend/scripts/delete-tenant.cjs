/**
 * Complete tenant removal (JSON onboarding + Mongo).
 *
 * Usage:
 *   node scripts/delete-tenant.cjs <brandId> [--preserve-history]
 *
 * Set API_BASE_URL + OPS_ADMIN_TOKEN to purge via production API instead of local files/DB.
 */
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { purgeTenantCompletely, countTenantRecords } = require('../src/services/tenantPurge.service');

const args = process.argv.slice(2).filter((a) => a !== '--preserve-history');
const preserveHistory = process.argv.includes('--preserve-history');
const brandId = args[0]?.trim();

if (!brandId) {
  console.error('Usage: node scripts/delete-tenant.cjs <brandId> [--preserve-history]');
  process.exit(1);
}

const apiBase = process.env.API_BASE_URL?.trim() || process.env.NOTIFY_API_BASE_URL?.trim();
const opsToken = process.env.OPS_ADMIN_TOKEN?.trim();

async function purgeViaApi() {
  const url = `${apiBase.replace(/\/$/, '')}/ops/tenants/${encodeURIComponent(brandId)}/purge`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-ops-admin-token': opsToken,
    },
    body: JSON.stringify({
      preserveHistory,
      actor: 'delete-tenant-script',
    }),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error('API purge failed:', response.status, body);
    process.exit(4);
  }
  console.log(JSON.stringify(body, null, 2));
}

async function purgeLocally() {
  const preview = await countTenantRecords(brandId, { deleteMessageHistory: !preserveHistory });
  console.log('Preview:', JSON.stringify(preview, null, 2));

  const totalMongo = Object.values(preview.mongo ?? {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const hasConfig = (preview.config?.brandRequestsRemoved ?? 0) > 0 || preview.config?.registryBrandRemoved;
  if (!hasConfig && totalMongo === 0) {
    console.error('Nothing to purge for this brandId');
    process.exit(3);
  }

  const result = await purgeTenantCompletely(brandId, {
    deleteMessageHistory: !preserveHistory,
    actor: 'delete-tenant-script',
  });
  console.log('Purge result:', JSON.stringify(result, null, 2));
}

async function main() {
  if (apiBase && opsToken) {
    console.log(`Purging via API: ${apiBase}`);
    await purgeViaApi();
    return;
  }

  await purgeLocally();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
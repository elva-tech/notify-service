/**
 * Run ON THE PRODUCTION API SERVER (api.notify.elvatech.in host), from the backend deploy root.
 *
 *   node scripts/on-host-remove-brands.cjs venkatesh-traders
 *
 * Then restart the Node API process (pm2/systemd) so brand-registry cache reloads.
 */
const fs = require('fs');
const path = require('path');

const brandIds = process.argv.slice(2).map((id) => id.trim().toLowerCase()).filter(Boolean);
if (brandIds.length === 0) {
  console.error('Usage: node scripts/on-host-remove-brands.cjs <brandId> [brandId...]');
  process.exit(1);
}

const tenantsDir = path.join(__dirname, '..', 'config', 'tenants');
const registryPath = path.join(tenantsDir, 'brand-registry.json');
const requestsPath = path.join(tenantsDir, 'brand-requests.json');

function backup(filePath) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = `${filePath}.bak-${stamp}`;
  fs.copyFileSync(filePath, backupPath);
  console.log('backup:', backupPath);
}

backup(registryPath);
backup(requestsPath);

const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
for (const brandId of brandIds) {
  if (registry.brands?.[brandId]) {
    delete registry.brands[brandId];
    console.log('removed from brand-registry.json:', brandId);
  } else {
    console.log('not in registry (ok):', brandId);
  }
}
fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);

const requestsDoc = JSON.parse(fs.readFileSync(requestsPath, 'utf8'));
const before = requestsDoc.requests.length;
requestsDoc.requests = requestsDoc.requests.filter(
  (row) => !brandIds.includes(String(row.brandId ?? '').trim().toLowerCase()),
);
const removed = before - requestsDoc.requests.length;
fs.writeFileSync(requestsPath, `${JSON.stringify(requestsDoc, null, 2)}\n`);
console.log('removed from brand-requests.json:', removed, 'row(s)');

console.log('\nDone. Restart the API process now, then approve the pending request in the portal.');
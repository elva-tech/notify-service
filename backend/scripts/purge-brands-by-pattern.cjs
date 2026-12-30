/**
 * Delete all Mongo docs whose brandId (or template module id) matches a pattern.
 * Usage: node scripts/purge-brands-by-pattern.cjs venkatesh venky
 */
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { MongoClient } = require('mongodb');
const { COLLECTIONS } = require('../src/db/collections');

const parts = process.argv.slice(2).map((p) => p.trim()).filter(Boolean);
if (parts.length === 0) {
  console.error('Usage: node scripts/purge-brands-by-pattern.cjs <substring> [substring...]');
  process.exit(1);
}

const escaped = parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const brandIdRegex = new RegExp(escaped.join('|'), 'i');
const brandFilter = { brandId: { $regex: brandIdRegex } };

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DATABASE?.trim() || 'notifyDB';
if (!uri) {
  console.error('MONGODB_URI is not set');
  process.exit(2);
}

async function main() {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);

  const distinctBrandIds = await db.collection(COLLECTIONS.BRANDS).distinct('brandId', brandFilter);
  const fromApps = await db.collection(COLLECTIONS.APPLICATIONS).distinct('brandId', brandFilter);
  const fromMsgs = await db.collection(COLLECTIONS.MESSAGES).distinct('brandId', brandFilter);
  const brandIds = [...new Set([...distinctBrandIds, ...fromApps, ...fromMsgs])].sort();

  console.log('Database:', dbName);
  console.log('Pattern:', brandIdRegex.toString());
  console.log('Matched brandIds:', brandIds.length ? brandIds.join(', ') : '(none)');

  const deleted = {};

  for (const colName of Object.values(COLLECTIONS)) {
    let filter = brandFilter;
    if (colName === COLLECTIONS.TEMPLATES) {
      filter = { businessModuleId: { $regex: brandIdRegex } };
    }
    const result = await db.collection(colName).deleteMany(filter);
    if (result.deletedCount > 0) {
      deleted[colName] = result.deletedCount;
    }
  }

  const appIdFilter = { appId: { $regex: brandIdRegex } };
  for (const colName of [COLLECTIONS.APPLICATIONS, COLLECTIONS.API_CREDENTIALS]) {
    const extra = await db.collection(colName).deleteMany(appIdFilter);
    if (extra.deletedCount > 0) {
      deleted[`${colName}_by_appId`] = extra.deletedCount;
    }
  }

  console.log('Deleted:', deleted);

  const remaining = {};
  for (const colName of Object.values(COLLECTIONS)) {
    let filter = brandFilter;
    if (colName === COLLECTIONS.TEMPLATES) {
      filter = { businessModuleId: { $regex: brandIdRegex } };
    }
    const n = await db.collection(colName).countDocuments(filter);
    if (n > 0) remaining[colName] = n;
  }
  console.log('Remaining (should be empty):', Object.keys(remaining).length ? remaining : 'none');

  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
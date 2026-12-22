const { MongoClient } = require('mongodb');
const config = require('../config/env');
const { logSystem } = require('../services/logging/businessLogger.service');

/** @type {MongoClient | null} */
let client = null;
/** @type {import('mongodb').Db | null} */
let db = null;

function isMongoConfigured() {
  return Boolean(config.mongodb?.uri?.trim());
}

async function connectMongo() {
  if (db) {
    return db;
  }
  if (!isMongoConfigured()) {
    return null;
  }

  const uri = config.mongodb.uri.trim();
  client = new MongoClient(uri, {
    maxPoolSize: config.mongodb.maxPoolSize,
    minPoolSize: config.mongodb.minPoolSize,
    serverSelectionTimeoutMS: config.mongodb.serverSelectionTimeoutMs,
  });
  await client.connect();
  await client.db(config.mongodb.database).command({ ping: 1 });
  db = client.db(config.mongodb.database);
  logSystem('mongodb_connected', 'completed', {}, {
    database: config.mongodb.database,
  });
  return db;
}

function getDbSync() {
  return db;
}

async function getDb() {
  if (db) {
    return db;
  }
  return connectMongo();
}

async function disconnectMongo() {
  if (client) {
    await client.close();
    client = null;
    db = null;
    logSystem('mongodb_disconnected', 'completed', {}, {});
  }
}

/**
 * @param {(session: import('mongodb').ClientSession) => Promise<unknown>} fn
 */
async function withTransaction(fn) {
  if (!client) {
    throw new Error('MongoDB is not connected');
  }
  const session = client.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

module.exports = {
  isMongoConfigured,
  connectMongo,
  getDb,
  getDbSync,
  disconnectMongo,
  withTransaction,
};
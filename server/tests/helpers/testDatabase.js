import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { ensureIndexes } from '../../src/config/database.js';

// Each test file gets its own throwaway MongoDB running in memory,
// so tests never touch a real database and never interfere with each other.
let mongoServer;

export async function startTestDatabase() {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  // Unique indexes must exist before tests that rely on them (e.g. duplicate emails).
  await ensureIndexes();
}

export async function clearTestDatabase() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function stopTestDatabase() {
  await mongoose.disconnect();
  await mongoServer?.stop();
}

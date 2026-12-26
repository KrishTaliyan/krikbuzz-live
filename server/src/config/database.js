import mongoose from 'mongoose';

// Reject query filters on fields that are not in the schema instead of silently ignoring them.
mongoose.set('strictQuery', true);

export async function connectDatabase(uri) {
  await mongoose.connect(uri, {
    // Fail within 10 s if the database cannot be reached, instead of hanging.
    serverSelectionTimeoutMS: 10_000,
    // Without this a query on a half-open connection can wait forever and freeze the match.
    // Every query here takes milliseconds, so 45 s only ever cuts off a dead connection.
    socketTimeoutMS: 45_000,
  });
  return mongoose.connection;
}

// Logs connection changes after startup (the driver reconnects by itself), so the hosting
// logs show when and for how long the database was unreachable.
export function logDatabaseEvents(connection = mongoose.connection) {
  connection.on('disconnected', () => console.warn('[db] disconnected from MongoDB, reconnecting…'));
  connection.on('reconnected', () => console.log('[db] reconnected to MongoDB'));
  connection.on('error', (error) => console.error('[db] connection error:', error.message));
}

// Builds the indexes declared in every registered model (e.g. the unique email index) and
// waits for them. Running this before accepting traffic means database-level rules such as
// "no duplicate emails" are enforced from the very first request.
export async function ensureIndexes() {
  const models = Object.values(mongoose.models);
  await Promise.all(models.map((model) => model.cleanUpRemovedFeatures?.()));
  await Promise.all(models.map((model) => model.init()));
  // init() runs only once per process; createIndexes() builds any declared index still missing
  // (e.g. one just dropped above) and does nothing for those that exist.
  await Promise.all(models.map((model) => model.createIndexes()));
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}

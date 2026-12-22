import mongoose from 'mongoose';

// Reject query filters on fields that are not in the schema instead of silently ignoring them.
mongoose.set('strictQuery', true);

export async function connectDatabase(uri) {
  await mongoose.connect(uri, {
    // Fail within 10 s if the database cannot be reached, instead of hanging.
    serverSelectionTimeoutMS: 10_000,
  });
  return mongoose.connection;
}

// Builds the indexes declared in every registered model (e.g. the unique email index) and
// waits for them. Running this before accepting traffic means database-level rules such as
// "no duplicate emails" are enforced from the very first request.
export async function ensureIndexes() {
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
}

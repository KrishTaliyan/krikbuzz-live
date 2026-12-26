import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Prediction } from '../src/models/Prediction.js';
import { buildRecord, levelFor } from '../src/services/rewards.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';

// A scored runs prediction: picked `bucket`, the over went for `runs`.
const runsPick = (bucket, runs, points) => ({
  bucket,
  actualRuns: runs,
  actualBucket: runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+',
  points,
});
const badge = (record, id) => record.badges.find((entry) => entry.id === id).earned;

describe('levels', () => {
  it('starts at Rookie and moves up at the thresholds, saying how far the next one is', () => {
    expect(levelFor(0)).toMatchObject({ id: 'rookie', next: { id: 'club', pointsToGo: 25 } });
    expect(levelFor(24).id).toBe('rookie');
    expect(levelFor(25)).toMatchObject({ id: 'club', next: { id: 'state', pointsToGo: 50 } });
    expect(levelFor(199).id).toBe('state');
    expect(levelFor(200).id).toBe('national');
    expect(levelFor(5000)).toMatchObject({ id: 'legend', next: null });
  });
});

describe('the record', () => {
  it('is empty for a fan with no scored predictions', () => {
    const record = buildRecord([]);
    expect(record).toMatchObject({ points: 0, predictions: 0, exact: 0, close: 0, streak: 0, bestStreak: 0 });
    expect(record.level.id).toBe('rookie');
    expect(record.badges.every((entry) => !entry.earned)).toBe(true);
  });

  it('adds up points, exact and close picks', () => {
    const record = buildRecord([runsPick('6-10', 8, 10), runsPick('0-5', 7, 3), runsPick('11+', 2, 0)]);
    expect(record).toMatchObject({ points: 13, predictions: 3, exact: 1, close: 1 });
  });

  it('counts the current streak from the newest pick and keeps the best one', () => {
    const picks = [runsPick('6-10', 8, 10), runsPick('6-10', 9, 10), runsPick('0-5', 7, 3), runsPick('11+', 2, 0), runsPick('0-5', 4, 10)];
    expect(buildRecord(picks)).toMatchObject({ streak: 1, bestStreak: 3 });
    expect(buildRecord(picks.slice(0, 4))).toMatchObject({ streak: 0, bestStreak: 3 });
  });

  it('earns each badge exactly when the record shows it', () => {
    expect(badge(buildRecord([runsPick('11+', 2, 0)]), 'off-the-mark')).toBe(true);
    expect(badge(buildRecord([runsPick('0-5', 7, 3)]), 'bullseye')).toBe(false);
    expect(badge(buildRecord([runsPick('0-5', 3, 10)]), 'bullseye')).toBe(true);
    // Hat-trick: three scoring picks in a row, not just three scoring picks.
    expect(badge(buildRecord([runsPick('0-5', 3, 10), runsPick('11+', 2, 0), runsPick('0-5', 3, 10), runsPick('0-5', 3, 10)]), 'hat-trick')).toBe(false);
    expect(badge(buildRecord([runsPick('0-5', 3, 10), runsPick('0-5', 7, 3), runsPick('0-5', 3, 10)]), 'hat-trick')).toBe(true);
    // Maiden reader needs a 0-run over, not just a low one.
    expect(badge(buildRecord([runsPick('0-5', 1, 10)]), 'maiden-reader')).toBe(false);
    expect(badge(buildRecord([runsPick('0-5', 0, 10)]), 'maiden-reader')).toBe(true);
    expect(badge(buildRecord([runsPick('11+', 9, 3)]), 'carnage-call')).toBe(false);
    expect(badge(buildRecord([runsPick('11+', 14, 10)]), 'carnage-call')).toBe(true);
    const tens = Array.from({ length: 10 }, () => runsPick('6-10', 8, 10));
    expect(badge(buildRecord(tens), 'century')).toBe(true);
    expect(badge(buildRecord(tens), 'sharpshooter')).toBe(true);
    expect(badge(buildRecord(tens.slice(1)), 'century')).toBe(false);
  });
});

describe('the record and levels over the API', () => {
  let app;
  beforeAll(startTestDatabase);
  afterAll(stopTestDatabase);
  beforeEach(async () => {
    await clearTestDatabase();
    app = createApp();
  });

  it('GET predictions returns the record built from stored scored picks, in over order; the leaderboard shows levels', async () => {
    const signup = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'Record Fan', email: 'record@example.com', password: 'record-pass-1' })
      .expect(201);
    const userId = new mongoose.Types.ObjectId(signup.body.user.id);
    const stored = (over, pick, status = 'scored') => ({ matchId: 'demo', userId, game: 1, innings: 1, over, status, ...pick });
    // Stored out of order on purpose: the streak must follow the overs, not the insert order.
    await Prediction.insertMany([
      stored(3, runsPick('6-10', 8, 10)),
      stored(1, runsPick('11+', 12, 10)),
      stored(2, runsPick('11+', 2, 0)),
      stored(4, runsPick('0-5', 0, 10)),
      stored(5, { bucket: '6-10' }, 'pending'),
    ]);

    const { body } = await request(app)
      .get('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${signup.body.token}`)
      .expect(200);
    expect(body.record).toMatchObject({ points: 30, predictions: 4, exact: 3, streak: 2, bestStreak: 2, level: { id: 'club' } });
    const earned = body.record.badges.filter((entry) => entry.earned).map((entry) => entry.id);
    expect(earned).toEqual(['off-the-mark', 'bullseye', 'maiden-reader', 'carnage-call']);

    const board = await request(app).get('/api/matches/demo/leaderboard').expect(200);
    expect(board.body.leaderboard[0]).toMatchObject({ name: 'Record Fan', points: 30, level: { id: 'club', name: 'Club player' } });
  });
});

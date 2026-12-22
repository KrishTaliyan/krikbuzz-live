import bcrypt from 'bcrypt';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { requireAuth, requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { User } from '../src/models/User.js';
import { ensureDemoUsers } from '../src/services/demoUsers.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDatabase.js';

const app = createApp();

const validFan = { name: 'Krish', email: 'krish@example.com', password: 'cover-drive-4' };

function signup(body) {
  return request(app).post('/api/auth/signup').send(body);
}

function login(body) {
  return request(app).post('/api/auth/login').send(body);
}

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe('POST /api/auth/signup', () => {
  it('creates a fan and returns { token, user } without the password', async () => {
    const response = await signup(validFan);

    expect(response.status).toBe(201);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user).toEqual({
      id: expect.any(String),
      name: 'Krish',
      email: 'krish@example.com',
      role: 'fan',
    });
    expect(JSON.stringify(response.body)).not.toContain(validFan.password);
  });

  it('stores a bcrypt hash, never the plain password', async () => {
    await signup(validFan);

    const stored = await User.findOne({ email: validFan.email }).select('+passwordHash').lean();
    expect(stored.passwordHash).not.toBe(validFan.password);
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$10\$/);
    expect(await bcrypt.compare(validFan.password, stored.passwordHash)).toBe(true);
  });

  it('ignores a role sent by the client: nobody can sign up as admin', async () => {
    const response = await signup({ ...validFan, role: 'admin' });

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('fan');
    const stored = await User.findOne({ email: validFan.email }).lean();
    expect(stored.role).toBe('fan');
  });

  it('normalises the email so the same address cannot register twice in different case', async () => {
    await signup(validFan);
    const response = await signup({ ...validFan, email: '  KRISH@Example.com ' });

    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/already exists/);
  });

  it('allows only one account when the same email signs up concurrently', async () => {
    const responses = await Promise.all([signup(validFan), signup(validFan), signup(validFan)]);
    const statuses = responses.map((r) => r.status).sort();

    expect(statuses).toEqual([201, 409, 409]);
    expect(await User.countDocuments({ email: validFan.email })).toBe(1);
  });

  it.each([
    ['missing name', { email: 'a@b.com', password: 'password1' }, 'name'],
    ['invalid email', { name: 'Krish', email: 'not-an-email', password: 'password1' }, 'email'],
    ['short password', { name: 'Krish', email: 'a@b.com', password: 'short' }, 'password'],
    ['password over 72 bytes', { name: 'Krish', email: 'a@b.com', password: 'x'.repeat(73) }, 'password'],
  ])('rejects %s with 400', async (_label, body, field) => {
    const response = await signup(body);

    expect(response.status).toBe(400);
    expect(response.body.details.map((d) => d.field)).toContain(field);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(async () => {
    await signup(validFan);
  });

  it('returns { token, user } for correct credentials', async () => {
    const response = await login({ email: 'Krish@Example.com', password: validFan.password });

    expect(response.status).toBe(200);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user).toMatchObject({ email: 'krish@example.com', role: 'fan' });
  });

  it('returns the same 401 for a wrong password and an unknown email', async () => {
    const wrongPassword = await login({ email: validFan.email, password: 'wrong-password' });
    const unknownEmail = await login({ email: 'nobody@example.com', password: validFan.password });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error).toBe(unknownEmail.body.error);
  });

  it('rejects a missing password with 400', async () => {
    const response = await login({ email: validFan.email });
    expect(response.status).toBe(400);
  });
});

describe('GET /api/auth/me (bearer token authentication)', () => {
  it('returns the current user for a valid token', async () => {
    const { body } = await signup(validFan);

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${body.token}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual(body.user);
  });

  it('rejects requests without a token', async () => {
    const response = await request(app).get('/api/auth/me');
    expect(response.status).toBe(401);
  });

  it('rejects a token signed with a different secret', async () => {
    const forged = jwt.sign({ sub: '64b7f0f0f0f0f0f0f0f0f0f0' }, 'attacker-secret');
    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);

    expect(response.status).toBe(401);
    expect(response.body.error).toBe('Invalid token');
  });

  it('rejects an unsigned token (alg: none)', async () => {
    const { body } = await signup(validFan);
    const unsigned = jwt.sign({ sub: body.user.id }, null, { algorithm: 'none' });
    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${unsigned}`);

    expect(response.status).toBe(401);
  });

  it('rejects an expired token with a clear message', async () => {
    const { body } = await signup(validFan);
    const expired = jwt.sign(
      { sub: body.user.id, exp: Math.floor(Date.now() / 1000) - 60 },
      process.env.JWT_SECRET,
    );
    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`);

    expect(response.status).toBe(401);
    expect(response.body.error).toMatch(/expired/);
  });

  it('rejects a valid token whose user has been deleted', async () => {
    const { body } = await signup(validFan);
    await User.deleteOne({ email: validFan.email });

    const response = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${body.token}`);
    expect(response.status).toBe(401);
  });
});

describe('role authorization (requireRole)', () => {
  // A tiny app with one admin-only route, using the same middleware the real admin routes use.
  const adminApp = express();
  adminApp.get('/admin-only', requireAuth, requireRole('admin'), (req, res) => res.json({ ok: true }));
  adminApp.use(errorHandler);

  const adminAccount = { name: 'Demo Admin', email: 'admin@example.com', password: 'admin-pass-123', role: 'admin' };

  async function tokenFor(email, password) {
    const { body } = await login({ email, password });
    return body.token;
  }

  it('lets an admin through', async () => {
    await ensureDemoUsers([adminAccount]);
    const token = await tokenFor(adminAccount.email, adminAccount.password);

    const response = await request(adminApp).get('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
  });

  it('blocks a fan with 403', async () => {
    const { body } = await signup(validFan);

    const response = await request(adminApp).get('/admin-only').set('Authorization', `Bearer ${body.token}`);
    expect(response.status).toBe(403);
  });

  it('blocks anonymous requests with 401', async () => {
    const response = await request(adminApp).get('/admin-only');
    expect(response.status).toBe(401);
  });

  it('reads the role from the database, so demoting a user takes effect immediately', async () => {
    await ensureDemoUsers([adminAccount]);
    const token = await tokenFor(adminAccount.email, adminAccount.password);
    await User.updateOne({ email: adminAccount.email }, { role: 'fan' });

    const response = await request(adminApp).get('/admin-only').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(403);
  });
});

describe('demo account seeding', () => {
  const adminAccount = { name: 'Demo Admin', email: 'admin@example.com', password: 'admin-pass-123', role: 'admin' };

  it('is idempotent: running it twice leaves one admin', async () => {
    await ensureDemoUsers([adminAccount]);
    await ensureDemoUsers([adminAccount]);

    const admins = await User.find({ email: adminAccount.email }).lean();
    expect(admins).toHaveLength(1);
    expect(admins[0].role).toBe('admin');
  });

  it('locks out a stranger who signed up with the admin email first', async () => {
    await signup({ name: 'Stranger', email: adminAccount.email, password: 'stranger-pass' });
    await ensureDemoUsers([adminAccount]);

    const strangerLogin = await login({ email: adminAccount.email, password: 'stranger-pass' });
    expect(strangerLogin.status).toBe(401);
  });
});

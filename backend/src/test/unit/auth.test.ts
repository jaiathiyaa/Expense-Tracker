import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  deleteAccount,
} from '../../controllers/auth.controller';
import { getUserById, updateUserById } from '../../controllers/user.controller';
import { authMiddleware } from '../../middleware/authMiddleware';
import { createRateLimiter } from '../../middleware/rateLimiter';
import { getHealth } from '../../controllers/health.controller';
import { createMockReq, createMockRes } from './testHelpers';

describe('Backend Auth, Middleware, User & Health Unit Tests', () => {
  const originalJwtSecret = process.env.JWT_SECRET;
  const origPrismaUser = { ...prisma.user };
  const origQueryRaw = prisma.$queryRaw;
  const origBcryptHash = bcrypt.hash;
  const origBcryptCompare = bcrypt.compare;
  const origConsoleError = console.error;

  beforeEach(() => {
    process.env.JWT_SECRET = 'test-unit-secret-key-12345';
    console.error = () => {};
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalJwtSecret;
    Object.assign(prisma.user, origPrismaUser);
    (prisma as any).$queryRaw = origQueryRaw;
    (bcrypt as any).hash = origBcryptHash;
    (bcrypt as any).compare = origBcryptCompare;
    console.error = origConsoleError;
  });

  describe('auth.controller - register', () => {
    test('UT-AUTH-001: rejects registration when name is empty or whitespace', async () => {
      const req = createMockReq({ body: { name: '   ', email: 'user@example.com', password: 'password123' } });
      const { res, state } = createMockRes();
      await register(req, res);
      assert.equal(state.statusCode, 400);
      assert.match(state.body.error, /Name and email are required/);
    });

    test('UT-AUTH-002: rejects registration when email is missing or non-string', async () => {
      const req = createMockReq({ body: { name: 'Alice', email: '', password: 'password123' } });
      const { res, state } = createMockRes();
      await register(req, res);
      assert.equal(state.statusCode, 400);
    });

    test('UT-AUTH-003: rejects registration when password is shorter than 8 characters', async () => {
      const req = createMockReq({ body: { name: 'Alice', email: 'alice@example.com', password: 'short' } });
      const { res, state } = createMockRes();
      await register(req, res);
      assert.equal(state.statusCode, 400);
      assert.match(state.body.error, /at least 8 characters/);
    });

    test('UT-AUTH-004: rejects registration with 409 when normalized email already exists', async () => {
      (prisma.user as any).findUnique = async ({ where }: any) => {
        assert.equal(where.email, 'alice@example.com');
        return { id: 'u1', email: 'alice@example.com' };
      };
      const req = createMockReq({ body: { name: 'Alice', email: '  ALICE@Example.com ', password: 'password123' } });
      const { res, state } = createMockRes();
      await register(req, res);
      assert.equal(state.statusCode, 409);
      assert.match(state.body.error, /already exists/);
    });

    test('UT-AUTH-005: creates user with normalized email and hashed password on valid input', async () => {
      let createdData: any = null;
      (prisma.user as any).findUnique = async () => null;
      (bcrypt as any).hash = async (pw: string, rounds: number) => {
        assert.equal(pw, 'password123');
        assert.equal(rounds, 12);
        return '$2b$12$mockedhash';
      };
      (prisma.user as any).create = async ({ data }: any) => {
        createdData = data;
        return { id: 'u1', name: data.name, email: data.email, createdAt: new Date('2026-01-01T00:00:00Z') };
      };

      const req = createMockReq({ body: { name: '  Alice  ', email: ' Alice@Example.COM ', password: 'password123' } });
      const { res, state } = createMockRes();
      await register(req, res);

      assert.equal(state.statusCode, 201);
      assert.equal(createdData.name, 'Alice');
      assert.equal(createdData.email, 'alice@example.com');
      assert.equal(createdData.password, '$2b$12$mockedhash');
      assert.equal(state.body.user.id, 'u1');
    });
  });

  describe('auth.controller - login', () => {
    test('UT-AUTH-006: rejects login with empty email or password', async () => {
      const req = createMockReq({ body: { email: ' ', password: '' } });
      const { res, state } = createMockRes();
      await login(req, res);
      assert.equal(state.statusCode, 400);
    });

    test('UT-AUTH-007: rejects login with 401 when user does not exist', async () => {
      (prisma.user as any).findUnique = async () => null;
      const req = createMockReq({ body: { email: 'nobody@example.com', password: 'password123' } });
      const { res, state } = createMockRes();
      await login(req, res);
      assert.equal(state.statusCode, 401);
      assert.equal(state.body.error, 'Invalid email or password.');
    });

    test('UT-AUTH-008: rejects login with 401 when password comparison returns false', async () => {
      (prisma.user as any).findUnique = async () => ({
        id: 'u1',
        name: 'Alice',
        email: 'alice@example.com',
        password: 'hashed_password',
      });
      (bcrypt as any).compare = async () => false;

      const req = createMockReq({ body: { email: 'alice@example.com', password: 'wrongpassword' } });
      const { res, state } = createMockRes();
      await login(req, res);
      assert.equal(state.statusCode, 401);
    });

    test('UT-AUTH-009: issues signed JWT token and user payload on valid login', async () => {
      (prisma.user as any).findUnique = async () => ({
        id: 'u-42',
        name: 'Alice',
        email: 'alice@example.com',
        password: 'hashed_password',
      });
      (bcrypt as any).compare = async (pw: string, hash: string) => pw === 'Secret@123' && hash === 'hashed_password';

      const req = createMockReq({ body: { email: 'ALICE@example.com', password: 'Secret@123' } });
      const { res, state } = createMockRes();
      await login(req, res);

      assert.equal(state.statusCode, 200);
      assert.ok(state.body.token);
      const decoded = jwt.verify(state.body.token, process.env.JWT_SECRET!) as any;
      assert.equal(decoded.userId, 'u-42');
      assert.deepEqual(state.body.user, { id: 'u-42', name: 'Alice', email: 'alice@example.com' });
    });

    test('UT-AUTH-010: returns 500 if JWT_SECRET is not configured during login', async () => {
      delete process.env.JWT_SECRET;
      (prisma.user as any).findUnique = async () => ({
        id: 'u-42',
        name: 'Alice',
        email: 'alice@example.com',
        password: 'hashed_password',
      });
      (bcrypt as any).compare = async () => true;

      const req = createMockReq({ body: { email: 'alice@example.com', password: 'Secret@123' } });
      const { res, state } = createMockRes();
      await login(req, res);

      assert.equal(state.statusCode, 500);
    });
  });

  describe('auth.controller - profile, password, deleteAccount & getMe', () => {
    test('UT-AUTH-011: getMe returns 401 when unauthenticated, 404 when missing, 200 when found', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await getMe(createMockReq(), r1);
      assert.equal(s1.statusCode, 401);

      (prisma.user as any).findUnique = async () => null;
      const { res: r2, state: s2 } = createMockRes();
      await getMe(createMockReq({ user: { id: 'u1' } }), r2);
      assert.equal(s2.statusCode, 404);

      (prisma.user as any).findUnique = async () => ({ id: 'u1', name: 'Alice', email: 'a@b.com' });
      const { res: r3, state: s3 } = createMockRes();
      await getMe(createMockReq({ user: { id: 'u1' } }), r3);
      assert.equal(s3.statusCode, 200);
      assert.equal(s3.body.user.id, 'u1');
    });

    test('UT-AUTH-012: updateProfile validates name, email format, uniqueness and updates cleanly', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await updateProfile(createMockReq({ user: { id: 'u1' }, body: { name: '  ' } }), r1);
      assert.equal(s1.statusCode, 400);

      const { res: r2, state: s2 } = createMockRes();
      await updateProfile(createMockReq({ user: { id: 'u1' }, body: { name: 'Alice', email: 'bad-email' } }), r2);
      assert.equal(s2.statusCode, 400);
      assert.match(s2.body.error, /valid email/);

      (prisma.user as any).findUnique = async () => ({ id: 'u2', email: 'taken@example.com' });
      const { res: r3, state: s3 } = createMockRes();
      await updateProfile(createMockReq({ user: { id: 'u1' }, body: { name: 'Alice', email: 'taken@example.com' } }), r3);
      assert.equal(s3.statusCode, 409);

      (prisma.user as any).findUnique = async () => null;
      (prisma.user as any).update = async ({ data }: any) => ({ id: 'u1', ...data });
      const { res: r4, state: s4 } = createMockRes();
      await updateProfile(createMockReq({ user: { id: 'u1' }, body: { name: ' Alice ', email: 'NEW@Example.com' } }), r4);
      assert.equal(s4.statusCode, 200);
      assert.equal(s4.body.user.email, 'new@example.com');
    });

    test('UT-AUTH-013: changePassword validates length, difference, current password, and updates hash', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await changePassword(createMockReq({ user: { id: 'u1' }, body: { currentPassword: 'old', newPassword: '123' } }), r1);
      assert.equal(s1.statusCode, 400);

      const { res: r2, state: s2 } = createMockRes();
      await changePassword(createMockReq({ user: { id: 'u1' }, body: { currentPassword: 'samepassword', newPassword: 'samepassword' } }), r2);
      assert.equal(s2.statusCode, 400);

      (prisma.user as any).findUnique = async () => ({ password: 'stored_hash' });
      (bcrypt as any).compare = async () => false;
      const { res: r3, state: s3 } = createMockRes();
      await changePassword(createMockReq({ user: { id: 'u1' }, body: { currentPassword: 'wrong123', newPassword: 'newpassword1' } }), r3);
      assert.equal(s3.statusCode, 400);

      let updatedPw = '';
      (bcrypt as any).compare = async () => true;
      (bcrypt as any).hash = async () => 'new_hashed_pw';
      (prisma.user as any).update = async ({ data }: any) => {
        updatedPw = data.password;
        return {};
      };
      const { res: r4, state: s4 } = createMockRes();
      await changePassword(createMockReq({ user: { id: 'u1' }, body: { currentPassword: 'oldpassword', newPassword: 'newpassword1' } }), r4);
      assert.equal(s4.statusCode, 200);
      assert.equal(updatedPw, 'new_hashed_pw');
    });

    test('UT-AUTH-014: deleteAccount requires password confirmation and deletes user on match', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await deleteAccount(createMockReq({ user: { id: 'u1' }, body: {} }), r1);
      assert.equal(s1.statusCode, 400);

      (prisma.user as any).findUnique = async () => ({ password: 'stored_hash' });
      (bcrypt as any).compare = async () => false;
      const { res: r2, state: s2 } = createMockRes();
      await deleteAccount(createMockReq({ user: { id: 'u1' }, body: { password: 'wrong' } }), r2);
      assert.equal(s2.statusCode, 400);

      let deletedId = '';
      (bcrypt as any).compare = async () => true;
      (prisma.user as any).delete = async ({ where }: any) => {
        deletedId = where.id;
        return {};
      };
      const { res: r3, state: s3 } = createMockRes();
      await deleteAccount(createMockReq({ user: { id: 'u1' }, body: { password: 'correct' } }), r3);
      assert.equal(s3.statusCode, 200);
      assert.equal(deletedId, 'u1');
    });
  });

  describe('authMiddleware', () => {
    test('UT-AUTH-015: rejects missing or malformed Authorization header with 401', () => {
      const { res, state } = createMockRes();
      let nextCalled = false;
      authMiddleware(createMockReq({ headers: { authorization: 'Basic abc' } }), res, () => {
        nextCalled = true;
      });
      assert.equal(state.statusCode, 401);
      assert.equal(nextCalled, false);
    });

    test('UT-AUTH-016: rejects invalid or tampered JWT token with 401', () => {
      const { res, state } = createMockRes();
      let nextCalled = false;
      authMiddleware(createMockReq({ headers: { authorization: 'Bearer invalid.jwt.token' } }), res, () => {
        nextCalled = true;
      });
      assert.equal(state.statusCode, 401);
      assert.equal(nextCalled, false);
    });

    test('UT-AUTH-017: rejects JWT token missing userId claim with 401', () => {
      const token = jwt.sign({ role: 'admin' }, process.env.JWT_SECRET!);
      const { res, state } = createMockRes();
      let nextCalled = false;
      authMiddleware(createMockReq({ headers: { authorization: `Bearer ${token}` } }), res, () => {
        nextCalled = true;
      });
      assert.equal(state.statusCode, 401);
      assert.equal(nextCalled, false);
    });

    test('UT-AUTH-018: populates req.user and calls next() for valid JWT token', () => {
      const token = jwt.sign({ userId: 'user-99' }, process.env.JWT_SECRET!);
      const req = createMockReq({ headers: { authorization: `Bearer ${token}` } });
      const { res } = createMockRes();
      let nextCalled = false;
      authMiddleware(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
      assert.equal(req.user?.id, 'user-99');
    });
  });

  describe('user.controller, rateLimiter, and health.controller', () => {
    test('UT-AUTH-019: getUserById enforces ownership (403) and returns user on match (200)', async () => {
      const { res: r1, state: s1 } = createMockRes();
      await getUserById(createMockReq({ params: { id: 'u2' }, user: { id: 'u1' } }), r1);
      assert.equal(s1.statusCode, 403);

      (prisma.user as any).findUnique = async () => ({ id: 'u1', name: 'Alice', email: 'a@b.com' });
      const { res: r2, state: s2 } = createMockRes();
      await getUserById(createMockReq({ params: { id: 'u1' }, user: { id: 'u1' } }), r2);
      assert.equal(s2.statusCode, 200);
      assert.equal(s2.body.name, 'Alice');
    });

    test('UT-AUTH-020: updateUserById enforces ownership and trims/lowercases fields', async () => {
      (prisma.user as any).update = async ({ data }: any) => ({ id: 'u1', ...data });
      const { res, state } = createMockRes();
      await updateUserById(
        createMockReq({ params: { id: 'u1' }, user: { id: 'u1' }, body: { name: ' Bob ', email: 'BOB@Test.com' } }),
        res
      );
      assert.equal(state.statusCode, 200);
      assert.equal(state.body.name, 'Bob');
      assert.equal(state.body.email, 'bob@test.com');
    });

    test('UT-AUTH-021: rateLimiter blocks requests exceeding max and clears on reset', () => {
      const limiter = createRateLimiter({ windowMs: 60000, max: 2, message: 'Too many' });
      let nextCount = 0;
      const next = () => {
        nextCount++;
      };

      limiter(createMockReq({ ip: '10.0.0.1' }), createMockRes().res, next);
      limiter(createMockReq({ ip: '10.0.0.1' }), createMockRes().res, next);
      const { res: blockedRes, state: blockedState } = createMockRes();
      limiter(createMockReq({ ip: '10.0.0.1' }), blockedRes, next);

      assert.equal(nextCount, 2);
      assert.equal(blockedState.statusCode, 429);
      assert.ok(Number(blockedState.headers['retry-after']) >= 1);

      limiter.reset();
      limiter(createMockReq({ ip: '10.0.0.1' }), createMockRes().res, next);
      assert.equal(nextCount, 3);
    });

    test('UT-AUTH-022: health controller returns 200 healthy on DB ok and 503 unhealthy on DB error', async () => {
      (prisma as any).$queryRaw = async () => [{ '?column?': 1 }];
      const { res: r1, state: s1 } = createMockRes();
      await getHealth(createMockReq(), r1);
      assert.equal(s1.statusCode, 200);
      assert.equal(s1.body.status, 'healthy');
      assert.equal(s1.body.database, 'connected');

      (prisma as any).$queryRaw = async () => {
        throw new Error('ECONNREFUSED postgres://secret');
      };
      const { res: r2, state: s2 } = createMockRes();
      await getHealth(createMockReq(), r2);
      assert.equal(s2.statusCode, 503);
      assert.equal(s2.body.status, 'unhealthy');
      assert.equal(s2.body.database, 'disconnected');
      assert.equal(JSON.stringify(s2.body).includes('secret'), false);
    });
  });
});


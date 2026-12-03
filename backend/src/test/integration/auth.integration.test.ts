import test, { describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { loginRateLimiter, registerRateLimiter } from '../../middleware/rateLimiter';
import {
  assertSafeTestDatabase,
  resetTestDatabase,
  startTestServer,
  apiRequest,
} from './integrationHelper';

describe('IT-AUTH: Authentication and Authorization Integration', () => {
  let srv: Awaited<ReturnType<typeof startTestServer>>;

  before(async () => {
    assertSafeTestDatabase();
    srv = await startTestServer();
  });

  after(async () => {
    await srv.close();
  });

  beforeEach(async () => {
    loginRateLimiter.reset();
    registerRateLimiter.reset();
    await resetTestDatabase();
  });

  test('IT-AUTH-001: Register persists bcrypt-hashed password in PostgreSQL and normalizes email', async () => {
    const res = await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: '  Alice Johnson ', email: '  ALICE@Example.COM ', password: 'StrongPassword123' },
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.email, 'alice@example.com');
    assert.equal(res.body.user.password, undefined);

    const dbUser = await prisma.user.findUnique({ where: { email: 'alice@example.com' } });
    assert.ok(dbUser);
    assert.notEqual(dbUser?.password, 'StrongPassword123');
    assert.ok(dbUser?.password.startsWith('$2'));
  });

  test('IT-AUTH-002: Duplicate email registration returns 409 Conflict regardless of casing', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Alice', email: 'alice@example.com', password: 'StrongPassword123' },
    });
    const dup = await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Alice 2', email: 'ALICE@example.com', password: 'StrongPassword123' },
    });
    assert.equal(dup.status, 409);
  });

  test('IT-AUTH-003: Login issues valid JWT and authenticates GET /api/auth/me', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Bob', email: 'bob@example.com', password: 'Password@123' },
    });
    const login = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'BOB@example.com', password: 'Password@123' },
    });
    assert.equal(login.status, 200);
    assert.ok(login.body.token);

    const me = await apiRequest(srv.baseUrl, 'GET', '/api/auth/me', { token: login.body.token });
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'bob@example.com');
  });

  test('IT-AUTH-004: Invalid credentials return 401 without issuing a token', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Bob', email: 'bob@example.com', password: 'Password@123' },
    });
    const badPw = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'bob@example.com', password: 'WrongPassword' },
    });
    assert.equal(badPw.status, 401);
    assert.equal(badPw.body.token, undefined);

    const noUser = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'missing@example.com', password: 'Password@123' },
    });
    assert.equal(noUser.status, 401);
  });

  test('IT-AUTH-005: Expired, invalid, and missing JWT tokens are rejected with 401', async () => {
    const noToken = await apiRequest(srv.baseUrl, 'GET', '/api/auth/me');
    assert.equal(noToken.status, 401);

    const badToken = await apiRequest(srv.baseUrl, 'GET', '/api/auth/me', { token: 'not.a.jwt' });
    assert.equal(badToken.status, 401);

    const expiredToken = jwt.sign({ userId: 'u1' }, process.env.JWT_SECRET!, { expiresIn: -10 });
    const expRes = await apiRequest(srv.baseUrl, 'GET', '/api/auth/me', { token: expiredToken });
    assert.equal(expRes.status, 401);
  });

  test('IT-AUTH-006: Profile update, password change, and account deletion work end-to-end in PostgreSQL', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'Carol', email: 'carol@example.com', password: 'Password@123' },
    });
    const login1 = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'carol@example.com', password: 'Password@123' },
    });
    const token = login1.body.token;

    const prof = await apiRequest(srv.baseUrl, 'PUT', '/api/auth/profile', {
      token,
      body: { name: 'Carol Updated', email: 'carol2@example.com' },
    });
    assert.equal(prof.status, 200);
    assert.equal(prof.body.user.email, 'carol2@example.com');

    const chg = await apiRequest(srv.baseUrl, 'PUT', '/api/auth/change-password', {
      token,
      body: { currentPassword: 'Password@123', newPassword: 'NewPassword@456' },
    });
    assert.equal(chg.status, 200);

    // Old password rejected, new password succeeds
    const oldLogin = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'carol2@example.com', password: 'Password@123' },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'carol2@example.com', password: 'NewPassword@456' },
    });
    assert.equal(newLogin.status, 200);

    // Delete account
    const del = await apiRequest(srv.baseUrl, 'DELETE', '/api/auth/account', {
      token: newLogin.body.token,
      body: { password: 'NewPassword@456' },
    });
    assert.equal(del.status, 200);

    const meAfter = await apiRequest(srv.baseUrl, 'GET', '/api/auth/me', { token: newLogin.body.token });
    assert.equal(meAfter.status, 404);
  });

  test('IT-AUTH-007: User A cannot view, update, or delete User B profile or transactions', async () => {
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'User A', email: 'ua@example.com', password: 'Password@123' },
    });
    await apiRequest(srv.baseUrl, 'POST', '/api/auth/register', {
      body: { name: 'User B', email: 'ub@example.com', password: 'Password@123' },
    });
    const loginA = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'ua@example.com', password: 'Password@123' },
    });
    const loginB = await apiRequest(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'ub@example.com', password: 'Password@123' },
    });

    const txB = await apiRequest(srv.baseUrl, 'POST', '/api/transactions', {
      token: loginB.body.token,
      body: { title: 'B Secret Tx', amount: 5000, type: 'EXPENSE' },
    });
    assert.equal(txB.status, 201);

    // User A tries to read/update/delete User B's transaction and profile
    assert.equal(
      (await apiRequest(srv.baseUrl, 'GET', `/api/transactions/${txB.body.id}`, { token: loginA.body.token })).status,
      404
    );
    assert.equal(
      (
        await apiRequest(srv.baseUrl, 'PUT', `/api/transactions/${txB.body.id}`, {
          token: loginA.body.token,
          body: { title: 'Hacked', amount: 1, type: 'EXPENSE' },
        })
      ).status,
      404
    );
    assert.equal(
      (await apiRequest(srv.baseUrl, 'DELETE', `/api/transactions/${txB.body.id}`, { token: loginA.body.token })).status,
      404
    );
    assert.equal(
      (await apiRequest(srv.baseUrl, 'GET', `/api/users/${loginB.body.user.id}`, { token: loginA.body.token })).status,
      403
    );
  });
});


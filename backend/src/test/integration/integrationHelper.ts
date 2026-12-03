import http from 'node:http';
import { prisma } from '../../lib/prisma';

// Hard safety guard: never allow destructive integration tests against non-local/production DB
export function assertSafeTestDatabase(): void {
  const dbUrl = process.env.DATABASE_URL || '';
  if (!dbUrl.includes('127.0.0.1:55432') || !dbUrl.includes('expense_tracker_test')) {
    throw new Error(
      `SAFETY ABORT: Integration tests require dedicated local test DB (127.0.0.1:55432/expense_tracker_test). Refusing to run against current DATABASE_URL.`
    );
  }
  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'phase16_integration_test_jwt_secret_key';
  }
}

export async function resetTestDatabase(): Promise<void> {
  assertSafeTestDatabase();
  await prisma.transaction.deleteMany({});
  await prisma.user.deleteMany({});
}

export async function startTestServer(): Promise<{
  server: http.Server;
  baseUrl: string;
  close: () => Promise<void>;
}> {
  assertSafeTestDatabase();
  // Import app dynamically after env vars are guaranteed set
  const appModule = await import('../../app');
  const app = appModule.default;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    server,
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

export async function apiRequest(
  baseUrl: string,
  method: string,
  path: string,
  opts: { token?: string; body?: any; headers?: Record<string, string> } = {}
): Promise<{ status: number; headers: Headers; body: any; rawText: string }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(opts.headers || {}),
  };
  if (opts.token) {
    headers['Authorization'] = `Bearer ${opts.token}`;
  }
  if (opts.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const rawText = await res.text();
  let body: any = rawText;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json') && rawText) {
    try {
      body = JSON.parse(rawText);
    } catch {}
  }

  return { status: res.status, headers: res.headers, body, rawText };
}


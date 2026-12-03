/**
 * Phase 18 Test Orchestrator:
 * - Runs Phase 18 Frontend & Backend unit suites (with V8 coverage + JSON + JUnit XML)
 * - Boots isolated PostgreSQL 18 (127.0.0.1:55432/expense_tracker_test) + live Express backend
 * - Runs Phase 18 Frontend-Backend Integration suite
 * - Emits artifacts in phase18-test-results/ and shuts down PG cleanly
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const RESULTS_DIR = path.join(ROOT, 'phase18-test-results');
fs.mkdirSync(RESULTS_DIR, { recursive: true });

const PG_BIN = '/usr/lib/postgresql/18/bin';
const PG_BASE = '/tmp/pg_integration_test';
const PG_DATA = path.join(PG_BASE, 'data');
const PG_RUN = path.join(PG_BASE, 'run');
const PG_LOG = path.join(PG_BASE, 'pg.log');
const TEST_DB_URL = 'postgresql://postgres@127.0.0.1:55432/expense_tracker_test';
const TEST_JWT_SECRET = 'phase18_bugfix_test_jwt_secret_key';

function redactSecrets(text) {
  return String(text || '')
    .replace(/postgresql:\/\/[^\s'"]+/gi, 'postgresql://[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED]')
    .replace(/sk-[A-Za-z0-9\-_]+/gi, 'sk-[REDACTED]');
}

function runAsync(cmd, args, opts) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('close', (code) => resolve({ status: code ?? 1, stdout, stderr }));
  });
}

function startIsolatedPostgres() {
  fs.mkdirSync(PG_RUN, { recursive: true });
  if (!fs.existsSync(path.join(PG_DATA, 'PG_VERSION'))) {
    const init = spawnSync(
      path.join(PG_BIN, 'initdb'),
      ['-D', PG_DATA, '-U', 'postgres', '--auth=trust'],
      { encoding: 'utf8' }
    );
    if (init.status !== 0) {
      throw new Error(`initdb failed: ${init.stderr || init.stdout}`);
    }
  }

  const pidFile = path.join(PG_DATA, 'postmaster.pid');
  if (fs.existsSync(pidFile)) {
    fs.rmSync(pidFile, { force: true });
  }

  const start = spawnSync(
    path.join(PG_BIN, 'pg_ctl'),
    ['-D', PG_DATA, '-l', PG_LOG, '-o', `-p 55432 -k ${PG_RUN}`, 'start'],
    { encoding: 'utf8' }
  );
  if (start.status !== 0) {
    throw new Error(`pg_ctl start failed: ${start.stderr || start.stdout}`);
  }

  spawnSync(
    path.join(PG_BIN, 'createdb'),
    ['-h', '127.0.0.1', '-p', '55432', '-U', 'postgres', 'expense_tracker_test'],
    { encoding: 'utf8' }
  );
}

function stopIsolatedPostgres() {
  spawnSync(path.join(PG_BIN, 'pg_ctl'), ['-D', PG_DATA, 'stop', '-m', 'fast'], {
    encoding: 'utf8',
  });
}

async function run() {
  const logChunks = [];
  const log = (msg) => {
    const clean = redactSecrets(msg);
    logChunks.push(clean);
    console.log(clean);
  };

  const tsxLoader = path.join(
    process.env.HOME || '/home/jaiathiyaa',
    '.npm/_npx/fd45a72a545557e9/node_modules/tsx/dist/loader.mjs'
  );

  log('=== Phase 18 Bug Fix Test Orchestrator ===');
  log(`Timestamp: ${new Date().toISOString()}`);

  // 1. Run Phase 18 Frontend Unit Tests
  log('\n--- Running Phase 18 Frontend Unit Tests (BUG-001, BUG-002, BUG-003) ---');
  const feUnitProc = await runAsync(
    'node',
    [
      '--import',
      './tests/setupMocks.mjs',
      '--import',
      tsxLoader,
      '--test',
      '--test-concurrency=1',
      '--test-force-exit',
      '--experimental-test-coverage',
      '--test-coverage-include=src/**/*.ts',
      '--test-coverage-exclude=tests/**',
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=junit',
      `--test-reporter-destination=${path.join(RESULTS_DIR, 'bugfix-fe-unit-junit.xml')}`,
      `--test-reporter=${path.join(ROOT, 'scripts', 'test-json-reporter.mjs')}`,
      `--test-reporter-destination=${path.join(RESULTS_DIR, 'bugfix-fe-unit-results.json')}`,
      'tests/unit/phase18BugFixes.test.ts',
    ],
    { cwd: path.join(ROOT, 'frontend'), env: process.env }
  );
  log(feUnitProc.stdout || '');
  if (feUnitProc.stderr) log(feUnitProc.stderr);

  // 2. Run Phase 18 Backend Unit Tests
  log('\n--- Running Phase 18 Backend Unit Tests ---');
  const backendUnitEnv = {
    ...process.env,
    DATABASE_URL: TEST_DB_URL,
    DIRECT_URL: TEST_DB_URL,
    JWT_SECRET: TEST_JWT_SECRET,
    TS_NODE_FILES: 'true',
  };
  const beUnitProc = await runAsync(
    'node',
    [
      '-r',
      'ts-node/register',
      '--test',
      '--test-concurrency=1',
      '--test-force-exit',
      '--experimental-test-coverage',
      '--test-coverage-include=src/**/*.ts',
      '--test-coverage-exclude=src/test/**',
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      '--test-reporter=junit',
      `--test-reporter-destination=${path.join(RESULTS_DIR, 'bugfix-be-unit-junit.xml')}`,
      `--test-reporter=${path.join(ROOT, 'scripts', 'test-json-reporter.mjs')}`,
      `--test-reporter-destination=${path.join(RESULTS_DIR, 'bugfix-be-unit-results.json')}`,
      'src/test/unit/phase18BugFixes.test.ts',
    ],
    { cwd: path.join(ROOT, 'backend'), env: backendUnitEnv }
  );
  log(beUnitProc.stdout || '');
  if (beUnitProc.stderr) log(beUnitProc.stderr);

  // 3. Start isolated PostgreSQL + live Express server for Phase 18 Integration Tests
  log('\n--- Starting Isolated PostgreSQL 18 + Express for Phase 18 Integration Tests ---');
  startIsolatedPostgres();
  let intProc = { status: 1, stdout: '', stderr: '' };

  try {
    const migrate = spawnSync('npx', ['prisma', 'migrate', 'deploy'], {
      cwd: path.join(ROOT, 'backend'),
      env: backendUnitEnv,
      encoding: 'utf8',
    });
    if (migrate.status !== 0) {
      throw new Error(`Prisma migrate deploy failed: ${migrate.stderr || migrate.stdout}`);
    }

    process.env.DATABASE_URL = TEST_DB_URL;
    process.env.DIRECT_URL = TEST_DB_URL;
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.OPENAI_API_KEY = '';

    const require = createRequire(path.join(ROOT, 'backend', 'package.json'));
    require('ts-node').register({
      files: true,
      project: path.join(ROOT, 'backend', 'tsconfig.json'),
    });

    const app = require(path.join(ROOT, 'backend', 'src', 'app.ts')).default;
    const { prisma } = require(path.join(ROOT, 'backend', 'src', 'lib', 'prisma.ts'));
    const { loginRateLimiter, registerRateLimiter } = require(
      path.join(ROOT, 'backend', 'src', 'middleware', 'rateLimiter.ts')
    );

    const server = http.createServer(async (req, res) => {
      if (req.url === '/api/__test_reset' && req.method === 'POST') {
        loginRateLimiter.reset();
        registerRateLimiter.reset();
        await prisma.transaction.deleteMany({});
        await prisma.user.deleteMany({});
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reset: true }));
        return;
      }
      return app(req, res);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const apiUrl = `http://127.0.0.1:${port}/api`;
    log(`Live Express test server listening on ${apiUrl}`);

    try {
      intProc = await runAsync(
        'node',
        [
          '--import',
          './tests/setupMocks.mjs',
          '--import',
          tsxLoader,
          '--test',
          '--test-concurrency=1',
          '--test-force-exit',
          '--experimental-test-coverage',
          '--test-coverage-include=src/**/*.ts',
          '--test-coverage-exclude=tests/**',
          '--test-reporter=spec',
          '--test-reporter-destination=stdout',
          '--test-reporter=junit',
          `--test-reporter-destination=${path.join(RESULTS_DIR, 'bugfix-integration-junit.xml')}`,
          `--test-reporter=${path.join(ROOT, 'scripts', 'test-json-reporter.mjs')}`,
          `--test-reporter-destination=${path.join(RESULTS_DIR, 'bugfix-integration-results.json')}`,
          'tests/integration/phase18BugFixes.integration.test.ts',
        ],
        {
          cwd: path.join(ROOT, 'frontend'),
          env: { ...process.env, EXPO_PUBLIC_API_URL: apiUrl },
        }
      );
      log(intProc.stdout || '');
      if (intProc.stderr) log(intProc.stderr);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await prisma.$disconnect();
    }
  } finally {
    stopIsolatedPostgres();
  }

  const feUnitJson = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, 'bugfix-fe-unit-results.json'), 'utf8'));
  const beUnitJson = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, 'bugfix-be-unit-results.json'), 'utf8'));
  const intJson = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, 'bugfix-integration-results.json'), 'utf8'));

  const summary = {
    generatedAt: new Date().toISOString(),
    frontendBugFixUnit: feUnitJson.summary,
    backendBugFixUnit: beUnitJson.summary,
    phase18Integration: intJson.summary,
    totalExecuted: feUnitJson.summary.tests + beUnitJson.summary.tests + intJson.summary.tests,
    totalPassed: feUnitJson.summary.passed + beUnitJson.summary.passed + intJson.summary.passed,
    totalFailed: feUnitJson.summary.failed + beUnitJson.summary.failed + intJson.summary.failed,
  };

  const coverageSummary = {
    generatedAt: new Date().toISOString(),
    frontendBugFixUnitCoverage: feUnitJson.coverage?.totals || null,
    backendBugFixUnitCoverage: beUnitJson.coverage?.totals || null,
    phase18IntegrationCoverage: intJson.coverage?.totals || null,
  };

  fs.writeFileSync(path.join(RESULTS_DIR, 'phase18-summary.json'), JSON.stringify(summary, null, 2) + '\n');
  fs.writeFileSync(path.join(RESULTS_DIR, 'coverage-summary.json'), JSON.stringify(coverageSummary, null, 2) + '\n');
  fs.writeFileSync(path.join(RESULTS_DIR, 'phase18.log'), logChunks.join('\n') + '\n');

  log(`\n=== Phase 18 Suite Summary: ${summary.totalPassed}/${summary.totalExecuted} passed, ${summary.totalFailed} failed ===`);

  if (feUnitProc.status !== 0 || beUnitProc.status !== 0 || intProc.status !== 0) {
    process.exitCode = 1;
  }
}

run().catch((err) => {
  console.error(redactSecrets(err?.stack || err));
  stopIsolatedPostgres();
  process.exit(1);
});


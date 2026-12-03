/**
 * Phase 16 Integration Test Orchestrator:
 * - Starts isolated PostgreSQL 18 test instance in /tmp/pg_integration_test on 127.0.0.1:55432
 * - Ensures Prisma migrations are deployed to expense_tracker_test
 * - Runs backend PostgreSQL + Express HTTP integration tests sequentially (node:test + V8 coverage)
 * - Boots an isolated Express test server with a test-only DB reset endpoint
 *   and runs frontend services <-> live backend integration tests via async spawn
 * - Emits JSON, JUnit XML, coverage summary, API summary, DB summary, and redacted logs
 * - Stops the test PostgreSQL instance cleanly on exit
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
const RESULTS_DIR = path.join(ROOT, 'integration-test-results');
fs.mkdirSync(RESULTS_DIR, { recursive: true });

const PG_BIN = '/usr/lib/postgresql/18/bin';
const PG_BASE = '/tmp/pg_integration_test';
const PG_DATA = path.join(PG_BASE, 'data');
const PG_RUN = path.join(PG_BASE, 'run');
const PG_LOG = path.join(PG_BASE, 'pg.log');
const TEST_DB_URL = 'postgresql://postgres@127.0.0.1:55432/expense_tracker_test';
const TEST_JWT_SECRET = 'phase16_integration_test_jwt_secret_key';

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

  // Clean stale pid file if a previous sandbox exited abruptly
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

  log('=== Phase 16 Integration Testing Orchestrator ===');
  log(`Timestamp: ${new Date().toISOString()}`);
  log('Target DB: 127.0.0.1:55432/expense_tracker_test (isolated test cluster)');

  startIsolatedPostgres();
  log('Isolated PostgreSQL 18 test instance started on 127.0.0.1:55432.');

  try {
    const backendEnv = {
      ...process.env,
      DATABASE_URL: TEST_DB_URL,
      DIRECT_URL: TEST_DB_URL,
      JWT_SECRET: TEST_JWT_SECRET,
      OPENAI_API_KEY: '',
      TS_NODE_FILES: 'true',
    };

    const migrate = spawnSync('npx', ['prisma', 'migrate', 'deploy'], {
      cwd: path.join(ROOT, 'backend'),
      env: backendEnv,
      encoding: 'utf8',
    });
    if (migrate.status !== 0) {
      throw new Error(`Prisma migrate deploy failed: ${migrate.stderr || migrate.stdout}`);
    }
    log('Prisma migrations verified/applied on expense_tracker_test.');

    // 1. Run Backend Integration Tests sequentially
    log('\n--- Running Backend Integration Tests ---');
    const backendProc = await runAsync(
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
        `--test-reporter-destination=${path.join(RESULTS_DIR, 'backend-integration-junit.xml')}`,
        `--test-reporter=${path.join(ROOT, 'scripts', 'test-json-reporter.mjs')}`,
        `--test-reporter-destination=${path.join(RESULTS_DIR, 'backend-integration-results.json')}`,
        'src/test/integration/dbAndEnv.integration.test.ts',
        'src/test/integration/auth.integration.test.ts',
        'src/test/integration/transactions.integration.test.ts',
        'src/test/integration/dashboard.integration.test.ts',
        'src/test/integration/assistant.integration.test.ts',
        'src/test/integration/exportAndSecurity.integration.test.ts',
      ],
      { cwd: path.join(ROOT, 'backend'), env: backendEnv }
    );

    log(backendProc.stdout || '');
    if (backendProc.stderr) log(backendProc.stderr);

    // 2. Start isolated Express test server for Frontend <-> Backend integration tests
    log('\n--- Starting Live Express Test Server for Frontend Integration Suite ---');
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
    log(`Test server listening on ${apiUrl}`);

    let frontendProc;
    try {
      const tsxLoader = path.join(
        process.env.HOME || '/home/jaiathiyaa',
        '.npm/_npx/fd45a72a545557e9/node_modules/tsx/dist/loader.mjs'
      );

      frontendProc = await runAsync(
        'node',
        [
          '--import',
          './tests/setupMocks.mjs',
          '--import',
          tsxLoader,
          '--test',
          '--test-force-exit',
          '--experimental-test-coverage',
          '--test-coverage-include=src/**/*.ts',
          '--test-coverage-exclude=tests/**',
          '--test-reporter=spec',
          '--test-reporter-destination=stdout',
          '--test-reporter=junit',
          `--test-reporter-destination=${path.join(RESULTS_DIR, 'frontend-integration-junit.xml')}`,
          `--test-reporter=${path.join(ROOT, 'scripts', 'test-json-reporter.mjs')}`,
          `--test-reporter-destination=${path.join(RESULTS_DIR, 'frontend-integration-results.json')}`,
          'tests/integration/frontendBackendFlow.integration.test.ts',
        ],
        {
          cwd: path.join(ROOT, 'frontend'),
          env: { ...process.env, EXPO_PUBLIC_API_URL: apiUrl },
        }
      );

      log(frontendProc.stdout || '');
      if (frontendProc.stderr) log(frontendProc.stderr);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await prisma.$disconnect();
    }

    // 3. Generate integration summaries
    const bJson = JSON.parse(
      fs.readFileSync(path.join(RESULTS_DIR, 'backend-integration-results.json'), 'utf8')
    );
    const fJson = JSON.parse(
      fs.readFileSync(path.join(RESULTS_DIR, 'frontend-integration-results.json'), 'utf8')
    );

    const bCov = bJson.coverage.totals;
    const fCov = fJson.coverage.totals;
    const totalLines = bCov.totalLineCount + fCov.totalLineCount;
    const covLines = bCov.coveredLineCount + fCov.coveredLineCount;
    const totalBranches = bCov.totalBranchCount + fCov.totalBranchCount;
    const covBranches = bCov.coveredBranchCount + fCov.coveredBranchCount;
    const totalFuncs = bCov.totalFunctionCount + fCov.totalFunctionCount;
    const covFuncs = bCov.coveredFunctionCount + fCov.coveredFunctionCount;

    const coverageSummary = {
      generatedAt: new Date().toISOString(),
      combined: {
        totalLineCount: totalLines,
        coveredLineCount: covLines,
        coveredLinePercent: Number(((covLines / totalLines) * 100).toFixed(2)),
        totalBranchCount: totalBranches,
        coveredBranchCount: covBranches,
        coveredBranchPercent: Number(((covBranches / totalBranches) * 100).toFixed(2)),
        totalFunctionCount: totalFuncs,
        coveredFunctionCount: covFuncs,
        coveredFunctionPercent: Number(((covFuncs / totalFuncs) * 100).toFixed(2)),
      },
      backend: bJson.coverage,
      frontend: fJson.coverage,
    };
    fs.writeFileSync(
      path.join(RESULTS_DIR, 'coverage-summary.json'),
      JSON.stringify(coverageSummary, null, 2) + '\n'
    );

    const dbSummary = {
      engine: 'PostgreSQL 18 (isolated test instance on 127.0.0.1:55432)',
      database: 'expense_tracker_test',
      migrationsApplied: [
        '20260920070752_init',
        '20260920084936_update_schema',
        '20260926041930_add_user_to_transaction',
        '20261024164500_add_client_tx_id',
      ],
      testsExecuted: bJson.tests.filter((t) => t.file.includes('dbAndEnv')).length,
      passed: bJson.tests.filter((t) => t.file.includes('dbAndEnv') && t.status === 'passed').length,
      constraintsVerified: [
        'User.email UNIQUE',
        'Transaction.(userId, clientTxId) UNIQUE',
        'Transaction.userId -> User.id FOREIGN KEY ON DELETE CASCADE',
        'Server restart persistence verified',
        'Graceful 503 degradation on DB failure',
      ],
    };
    fs.writeFileSync(
      path.join(RESULTS_DIR, 'database-summary.json'),
      JSON.stringify(dbSummary, null, 2) + '\n'
    );

    const apiSummary = {
      generatedAt: new Date().toISOString(),
      totalExecuted: bJson.summary.tests + fJson.summary.tests,
      passed: bJson.summary.passed + fJson.summary.passed,
      failed: bJson.summary.failed + fJson.summary.failed,
      skipped: bJson.summary.skipped + fJson.summary.skipped,
      backendTests: bJson.summary,
      frontendFlowTests: fJson.summary,
    };
    fs.writeFileSync(
      path.join(RESULTS_DIR, 'api-summary.json'),
      JSON.stringify(apiSummary, null, 2) + '\n'
    );

    fs.writeFileSync(
      path.join(RESULTS_DIR, 'integration-test.log'),
      logChunks.join('\n') + '\n'
    );

    log(
      `\n=== Summary: ${apiSummary.passed}/${apiSummary.totalExecuted} integration tests passed, ${apiSummary.failed} failed ===`
    );

    if (backendProc.status !== 0 || frontendProc?.status !== 0) {
      process.exitCode = 1;
    }
  } finally {
    stopIsolatedPostgres();
  }
}

run().catch((err) => {
  console.error(redactSecrets(err?.stack || err));
  stopIsolatedPostgres();
  process.exit(1);
});

/**
 * Custom Node 24 test reporter that emits structured JSON test results
 * (including individual test cases, counts, and V8 coverage summary)
 * for consumption by UNIT_TESTING_REPORT.md and CI tooling.
 */
export default async function* jsonReporter(source) {
  const tests = [];
  let coverageSummary = null;
  let suiteTotals = {
    tests: 0,
    suites: 0,
    pass: 0,
    fail: 0,
    cancelled: 0,
    skipped: 0,
    todo: 0,
    duration_ms: 0,
  };

  for await (const event of source) {
    if (event.type === 'test:pass') {
      if (event.data.details?.type !== 'suite') {
        tests.push({
          name: event.data.name,
          file: event.data.file || null,
          line: event.data.line || null,
          status: event.data.skip ? 'skipped' : event.data.todo ? 'todo' : 'passed',
          duration_ms: event.data.details?.duration_ms ?? 0,
          nesting: event.data.nesting ?? 0,
        });
      }
    } else if (event.type === 'test:fail') {
      if (event.data.details?.type !== 'suite') {
        tests.push({
          name: event.data.name,
          file: event.data.file || null,
          line: event.data.line || null,
          status: 'failed',
          duration_ms: event.data.details?.duration_ms ?? 0,
          nesting: event.data.nesting ?? 0,
          error: event.data.details?.error
            ? {
                message: event.data.details.error.message || String(event.data.details.error),
                code: event.data.details.error.code || null,
              }
            : null,
        });
      }
    } else if (event.type === 'test:summary' && event.data.file === undefined) {
      suiteTotals = event.data.counts;
      suiteTotals.duration_ms = event.data.duration_ms ?? 0;
    } else if (event.type === 'test:coverage') {
      coverageSummary = {
        totals: event.data.summary.totals,
        files: (event.data.summary.files || []).map((f) => ({
          path: f.path,
          totalLineCount: f.totalLineCount,
          coveredLineCount: f.coveredLineCount,
          coveredLinePercent: f.coveredLinePercent,
          totalBranchCount: f.totalBranchCount,
          coveredBranchCount: f.coveredBranchCount,
          coveredBranchPercent: f.coveredBranchPercent,
          totalFunctionCount: f.totalFunctionCount,
          coveredFunctionCount: f.coveredFunctionCount,
          coveredFunctionPercent: f.coveredFunctionPercent,
        })),
      };
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    summary: suiteTotals,
    coverage: coverageSummary,
    tests,
  };

  yield JSON.stringify(output, null, 2) + '\n';
}


import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

interface BuildTestReportModule {
  generateReportSite: (options: {
    repoRoot: string;
    vitestJsonPath: string;
    outDir: string;
    title: string;
    subtitle: string;
    scopeNote: string;
    pagesUrl: string;
    fetchHistory: boolean;
    generatedAt: string;
    stepOutcomes: Record<string, string>;
    githubContext: Record<string, string>;
    stepSummaryPath?: string;
  }) => Promise<{
    summary: {
      status: string;
      failedStage: string | null;
      reason: string;
      counts: {
        filesTotal: number;
        filesPassed: number;
        filesFailed: number;
        testsTotal: number;
        testsPassed: number;
        testsFailed: number;
      };
      failures: Array<{ file: string; test: string; messages: string[] }>;
    };
    history: Array<{ id: string; status: string }>;
  }>;
  mergeRunHistory: (
    existingHistory: Array<{ id: string; status: string }>,
    currentSummary: {
      id: string;
      status: string;
      failedStage: string | null;
      reason: string;
      generatedAt: string;
      github: Record<string, string>;
      counts: Record<string, number>;
    },
    maxEntries?: number,
  ) => Array<{ id: string; status: string }>;
}

const reportMod =
  require('../scripts/build-test-report.cjs') as BuildTestReportModule;

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'bb-backend-report-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('build-test-report script', () => {
  it('generates PASSED HTML, JSON summary, and Markdown step summary from Vitest JSON', async () => {
    const dir = makeTempDir();
    const vitestJsonPath = path.join(dir, 'vitest.json');
    const outDir = path.join(dir, 'site');
    const stepSummaryPath = path.join(dir, 'step-summary.md');

    writeFileSync(
      vitestJsonPath,
      JSON.stringify({
        success: true,
        numTotalTests: 2,
        numPassedTests: 2,
        numFailedTests: 0,
        numPendingTests: 0,
        numTodoTests: 0,
        testResults: [
          {
            name: path.join(dir, 'test', 'sample.spec.ts'),
            status: 'passed',
            startTime: 1000,
            endTime: 1250,
            assertionResults: [
              {
                title: 'passes health check',
                fullName: 'sample > passes health check',
                status: 'passed',
                duration: 20,
                failureMessages: [],
              },
              {
                title: 'guards tenant boundary',
                fullName: 'sample > guards tenant boundary',
                status: 'passed',
                duration: 30,
                failureMessages: [],
              },
            ],
          },
        ],
      }),
      'utf8',
    );

    const { summary } = await reportMod.generateReportSite({
      repoRoot: dir,
      vitestJsonPath,
      outDir,
      title: 'Tumbass Backend Tests',
      subtitle: 'NestJS API',
      scopeNote: 'Backend Vitest only',
      pagesUrl: 'https://d-arsya.github.io/dicoding-capstone-backend/',
      fetchHistory: false,
      generatedAt: '2026-12-17T06:00:00.000Z',
      stepOutcomes: {
        lint: 'success',
        format: 'success',
        typecheck: 'success',
        build: 'success',
        test: 'success',
      },
      githubContext: {
        repository: 'd-arsya/dicoding-capstone-backend',
        sha: 'abcdef1234567890',
        refName: 'main',
        eventName: 'push',
        runId: '101',
        runNumber: '12',
        runAttempt: '1',
        actor: 'd-arsya',
        commitUrl:
          'https://github.com/d-arsya/dicoding-capstone-backend/commit/abcdef1234567890',
        runUrl:
          'https://github.com/d-arsya/dicoding-capstone-backend/actions/runs/101',
      },
      stepSummaryPath,
    });

    expect(summary.status).toBe('PASSED');
    expect(summary.counts.filesTotal).toBe(1);
    expect(summary.counts.testsPassed).toBe(2);

    const html = readFileSync(path.join(outDir, 'index.html'), 'utf8');
    expect(html).toContain('Tumbass Backend Tests');
    expect(html).toContain('test/sample.spec.ts');
    expect(html).toContain('PASSED');

    const md = readFileSync(stepSummaryPath, 'utf8');
    expect(md).toContain('Tumbass Backend Tests');
    expect(md).toContain('2 passed, 0 failed');
  });

  it('records FAILED status and redacts secrets in failure messages', async () => {
    const dir = makeTempDir();
    const vitestJsonPath = path.join(dir, 'vitest.json');
    const outDir = path.join(dir, 'site');

    writeFileSync(
      vitestJsonPath,
      JSON.stringify({
        success: false,
        numTotalTests: 1,
        numPassedTests: 0,
        numFailedTests: 1,
        numPendingTests: 0,
        numTodoTests: 0,
        testResults: [
          {
            name: path.join(dir, 'test', 'auth.spec.ts'),
            status: 'failed',
            startTime: 1000,
            endTime: 1100,
            assertionResults: [
              {
                title: 'rejects invalid user',
                fullName: 'auth <script> > rejects invalid user',
                status: 'failed',
                duration: 15,
                failureMessages: [
                  'Connection failed: postgresql://secret_user:secret_pass@db.local:5432/app Bearer my_secret_token',
                ],
              },
            ],
          },
        ],
      }),
      'utf8',
    );

    const { summary } = await reportMod.generateReportSite({
      repoRoot: dir,
      vitestJsonPath,
      outDir,
      title: 'Tumbass Backend Tests',
      subtitle: 'NestJS API',
      scopeNote: 'Backend Vitest only',
      pagesUrl: '',
      fetchHistory: false,
      generatedAt: '2026-12-17T06:00:00.000Z',
      stepOutcomes: {
        lint: 'success',
        format: 'success',
        typecheck: 'success',
        build: 'success',
        test: 'failure',
      },
      githubContext: {
        repository: 'd-arsya/dicoding-capstone-backend',
        sha: '1234567',
        refName: 'main',
        eventName: 'push',
        runId: '102',
        runNumber: '13',
        runAttempt: '1',
        actor: 'd-arsya',
        commitUrl: '',
        runUrl: '',
      },
    });

    expect(summary.status).toBe('FAILED');
    expect(summary.failures).toHaveLength(1);
    expect(summary.failures[0]?.messages[0]).not.toContain('secret_pass');
    expect(summary.failures[0]?.messages[0]).not.toContain('my_secret_token');
    expect(summary.failures[0]?.messages[0]).toContain(
      'postgresql://[REDACTED]',
    );

    const html = readFileSync(path.join(outDir, 'index.html'), 'utf8');
    expect(html).not.toContain('auth <script>');
    expect(html).toContain('auth &lt;script&gt;');
  });

  it('guards against missing Vitest JSON or earlier gate failure (no false-green)', async () => {
    const dir = makeTempDir();
    const outDir = path.join(dir, 'site');

    const { summary } = await reportMod.generateReportSite({
      repoRoot: dir,
      vitestJsonPath: path.join(dir, 'missing.json'),
      outDir,
      title: 'Tumbass Backend Tests',
      subtitle: 'NestJS API',
      scopeNote: 'Backend Vitest only',
      pagesUrl: '',
      fetchHistory: false,
      generatedAt: '2026-12-17T06:00:00.000Z',
      stepOutcomes: {
        lint: 'success',
        format: 'success',
        typecheck: 'failure',
        build: 'skipped',
        test: 'skipped',
      },
      githubContext: {
        repository: 'd-arsya/dicoding-capstone-backend',
        sha: '1234567',
        refName: 'main',
        eventName: 'push',
        runId: '103',
        runNumber: '14',
        runAttempt: '1',
        actor: 'd-arsya',
        commitUrl: '',
        runUrl: '',
      },
    });

    expect(summary.status).toBe('FAILED');
    expect(summary.failedStage).toBe('typecheck');
    expect(summary.reason).toContain('Typecheck');
  });

  it('deduplicates run history by id and caps length', () => {
    const merged = reportMod.mergeRunHistory(
      [
        { id: '100-1', status: 'FAILED' },
        { id: '99-1', status: 'PASSED' },
      ],
      {
        id: '100-1',
        status: 'PASSED',
        failedStage: null,
        reason: 'All quality gates and tests passed',
        generatedAt: '2026-12-17T06:05:00.000Z',
        github: {
          runId: '100',
          runNumber: '10',
          runAttempt: '1',
          runUrl: '',
          sha: 'abc',
          commitUrl: '',
          refName: 'main',
          eventName: 'push',
        },
        counts: {
          filesTotal: 1,
          filesPassed: 1,
          filesFailed: 0,
          testsTotal: 5,
          testsPassed: 5,
          testsFailed: 0,
          testsSkipped: 0,
          testsTodo: 0,
          durationMs: 100,
        },
      },
      2,
    );

    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ id: '100-1', status: 'PASSED' });
    expect(merged[1]).toMatchObject({ id: '99-1', status: 'PASSED' });
  });
});

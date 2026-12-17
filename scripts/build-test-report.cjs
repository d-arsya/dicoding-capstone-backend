'use strict';

const fs = require('node:fs');
const path = require('node:path');

const MAX_FAILURE_MESSAGE_LEN = 1200;
const MAX_HISTORY_ENTRIES = 30;
const HISTORY_FETCH_TIMEOUT_MS = 5000;

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function redactSensitiveText(text) {
  const redacted = String(text ?? '')
    .replaceAll(/(postgres(?:ql)?:\/\/)[^\s'"]+/gi, '$1[REDACTED]')
    .replaceAll(
      /(https?:\/\/)([^:@\s]+):([^@\s]+)@/gi,
      '$1[REDACTED]:[REDACTED]@',
    )
    .replaceAll(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replaceAll(/\b(gh[pousr]_[A-Za-z0-9_]+)\b/g, '[REDACTED]');

  if (redacted.length <= MAX_FAILURE_MESSAGE_LEN) {
    return redacted;
  }
  return `${redacted.slice(0, MAX_FAILURE_MESSAGE_LEN)}... [truncated]`;
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`;
  const mins = Math.floor(ms / 60_000);
  const secs = ((ms % 60_000) / 1000).toFixed(1);
  return `${mins}m ${secs}s`;
}

function formatWibTimestamp(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return `${wib.toISOString().slice(0, 19).replace('T', ' ')} WIB`;
}

function toRelativeFilePath(repoRoot, rawName) {
  if (!rawName) return 'unknown';
  const rel = path.relative(repoRoot, rawName);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return path.basename(rawName);
  }
  return rel.split(path.sep).join('/');
}

function normalizeStageOutcome(value) {
  const normalized = String(value ?? '')
    .trim()
    .toLowerCase();
  if (
    normalized === 'success' ||
    normalized === 'failure' ||
    normalized === 'cancelled' ||
    normalized === 'skipped'
  ) {
    return normalized;
  }
  return 'not_run';
}

function normalizeStages(stepOutcomes) {
  const input = stepOutcomes || {};
  return [
    { key: 'lint', label: 'Lint', outcome: normalizeStageOutcome(input.lint) },
    {
      key: 'format',
      label: 'Format',
      outcome: normalizeStageOutcome(input.format),
    },
    {
      key: 'typecheck',
      label: 'Typecheck',
      outcome: normalizeStageOutcome(input.typecheck),
    },
    {
      key: 'build',
      label: 'Build',
      outcome: normalizeStageOutcome(input.build),
    },
    { key: 'test', label: 'Tests', outcome: normalizeStageOutcome(input.test) },
  ];
}

function parseVitestReport(rawJson, repoRoot) {
  if (!rawJson || typeof rawJson !== 'object') {
    return null;
  }

  const rawFiles = Array.isArray(rawJson.testResults)
    ? rawJson.testResults
    : [];
  let minStart = Number.POSITIVE_INFINITY;
  let maxEnd = 0;
  let filesPassed = 0;
  let filesFailed = 0;
  let filesOther = 0;
  const failures = [];

  const files = rawFiles.map((file) => {
    const relPath = toRelativeFilePath(repoRoot, file.name);
    const startTime = Number(file.startTime || 0);
    const endTime = Number(file.endTime || 0);
    if (startTime > 0 && startTime < minStart) minStart = startTime;
    if (endTime > maxEnd) maxEnd = endTime;

    const assertions = Array.isArray(file.assertionResults)
      ? file.assertionResults
      : [];

    let passed = 0;
    let failed = 0;
    let skipped = 0;
    let todo = 0;

    const tests = assertions.map((test) => {
      const status = String(test.status || 'unknown');
      if (status === 'passed') passed += 1;
      else if (status === 'failed') failed += 1;
      else if (status === 'todo') todo += 1;
      else skipped += 1;

      const messages = Array.isArray(test.failureMessages)
        ? test.failureMessages.map((msg) => redactSensitiveText(msg))
        : [];

      const fullName = String(test.fullName || test.title || 'Unnamed test');
      if (status === 'failed') {
        failures.push({
          file: relPath,
          test: fullName,
          messages: messages.length ? messages : ['Assertion failed'],
        });
      }

      return {
        title: String(test.title || fullName),
        fullName,
        status,
        durationMs: Number(test.duration || 0),
        failureMessages: messages,
      };
    });

    const fileFailed = file.status === 'failed' || failed > 0;
    const filePassed = !fileFailed && file.status === 'passed';
    if (fileFailed) {
      filesFailed += 1;
      if (failed === 0 && file.message) {
        failures.push({
          file: relPath,
          test: '(suite execution error)',
          messages: [redactSensitiveText(file.message)],
        });
      }
    } else if (filePassed) {
      filesPassed += 1;
    } else {
      filesOther += 1;
    }

    return {
      path: relPath,
      status: fileFailed
        ? 'failed'
        : filePassed
          ? 'passed'
          : String(file.status || 'skipped'),
      durationMs:
        startTime > 0 && endTime >= startTime ? endTime - startTime : 0,
      passed,
      failed,
      skipped,
      todo,
      tests,
    };
  });

  files.sort((a, b) => {
    if (a.status === 'failed' && b.status !== 'failed') return -1;
    if (a.status !== 'failed' && b.status === 'failed') return 1;
    return a.path.localeCompare(b.path);
  });

  const durationMs =
    Number.isFinite(minStart) && maxEnd >= minStart ? maxEnd - minStart : 0;

  return {
    success: Boolean(rawJson.success),
    filesTotal: files.length,
    filesPassed,
    filesFailed,
    filesOther,
    testsTotal: Number(rawJson.numTotalTests || 0),
    testsPassed: Number(rawJson.numPassedTests || 0),
    testsFailed: Number(rawJson.numFailedTests || 0),
    testsSkipped: Number(rawJson.numPendingTests || 0),
    testsTodo: Number(rawJson.numTodoTests || 0),
    durationMs,
    files,
    failures,
  };
}

function resolveOverallStatus(stages, parsedVitest) {
  const failedStage = stages.find((stage) => stage.outcome === 'failure');
  if (failedStage) {
    return {
      status: 'FAILED',
      failedStage: failedStage.key,
      reason: `Pipeline failed at ${failedStage.label}`,
    };
  }

  const cancelledStage = stages.find((stage) => stage.outcome === 'cancelled');
  if (cancelledStage) {
    return {
      status: 'CANCELLED',
      failedStage: cancelledStage.key,
      reason: `Pipeline cancelled at ${cancelledStage.label}`,
    };
  }

  if (!parsedVitest) {
    return {
      status: 'FAILED',
      failedStage: 'test',
      reason: 'Vitest JSON report was not produced',
    };
  }

  if (parsedVitest.testsTotal === 0) {
    return {
      status: 'FAILED',
      failedStage: 'test',
      reason: 'Zero tests executed (guarded against false-green)',
    };
  }

  if (
    !parsedVitest.success ||
    parsedVitest.testsFailed > 0 ||
    parsedVitest.filesFailed > 0
  ) {
    return {
      status: 'FAILED',
      failedStage: 'test',
      reason: `${parsedVitest.testsFailed} test(s) failed`,
    };
  }

  return {
    status: 'PASSED',
    failedStage: null,
    reason: 'All quality gates and tests passed',
  };
}

function toCompactHistoryEntry(summary) {
  return {
    id: summary.id,
    runId: summary.github.runId,
    runNumber: summary.github.runNumber,
    runAttempt: summary.github.runAttempt,
    runUrl: summary.github.runUrl,
    commitSha: summary.github.sha,
    commitUrl: summary.github.commitUrl,
    branch: summary.github.refName,
    eventName: summary.github.eventName,
    status: summary.status,
    failedStage: summary.failedStage,
    reason: summary.reason,
    generatedAt: summary.generatedAt,
    filesTotal: summary.counts.filesTotal,
    filesPassed: summary.counts.filesPassed,
    filesFailed: summary.counts.filesFailed,
    testsTotal: summary.counts.testsTotal,
    testsPassed: summary.counts.testsPassed,
    testsFailed: summary.counts.testsFailed,
    testsSkipped: summary.counts.testsSkipped,
    testsTodo: summary.counts.testsTodo,
    durationMs: summary.counts.durationMs,
  };
}

function mergeRunHistory(
  existingHistory,
  currentSummary,
  maxEntries = MAX_HISTORY_ENTRIES,
) {
  const safeExisting = Array.isArray(existingHistory) ? existingHistory : [];
  const nextEntry = toCompactHistoryEntry(currentSummary);
  const deduped = safeExisting.filter(
    (item) => item && typeof item === 'object' && item.id !== nextEntry.id,
  );
  return [nextEntry, ...deduped].slice(0, maxEntries);
}

async function fetchExistingHistory(historyUrl) {
  if (!historyUrl) return [];
  try {
    const response = await fetch(historyUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(HISTORY_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function badgeClassForStatus(status) {
  if (status === 'PASSED' || status === 'success' || status === 'passed') {
    return 'badge-pass';
  }
  if (status === 'FAILED' || status === 'failure' || status === 'failed') {
    return 'badge-fail';
  }
  if (status === 'CANCELLED' || status === 'cancelled') {
    return 'badge-warn';
  }
  return 'badge-muted';
}

function renderStagesHtml(stages) {
  return stages
    .map(
      (stage) => `
        <div class="gate ${badgeClassForStatus(stage.outcome)}">
          <span class="gate-name">${escapeHtml(stage.label)}</span>
          <span class="gate-state">${escapeHtml(stage.outcome.replace('_', ' '))}</span>
        </div>`,
    )
    .join('');
}

function renderFailuresHtml(summary) {
  if (!summary.failures.length && summary.status === 'PASSED') {
    return '';
  }
  if (!summary.failures.length) {
    return `
      <section class="panel panel-fail">
        <h2>Failure Summary</h2>
        <p class="reason-text">${escapeHtml(summary.reason)}</p>
      </section>`;
  }

  const items = summary.failures
    .map(
      (failure) => `
        <article class="failure-card">
          <div class="failure-meta">
            <span class="mono">${escapeHtml(failure.file)}</span>
          </div>
          <h3>${escapeHtml(failure.test)}</h3>
          <pre>${escapeHtml(failure.messages.join('\n\n'))}</pre>
        </article>`,
    )
    .join('');

  return `
    <section class="panel panel-fail">
      <h2>Failed Tests (${summary.failures.length})</h2>
      ${items}
    </section>`;
}

function renderFilesHtml(files) {
  if (!files.length) {
    return `
      <section class="panel">
        <h2>Test Files</h2>
        <p class="muted">No Vitest test file results were produced in this run.</p>
      </section>`;
  }

  const rows = files
    .map((file) => {
      const testItems = file.tests
        .map(
          (test) => `
            <li class="test-row" data-status="${escapeHtml(test.status)}">
              <span class="pill ${badgeClassForStatus(test.status)}">${escapeHtml(test.status)}</span>
              <span class="test-name">${escapeHtml(test.fullName)}</span>
              <span class="mono muted">${escapeHtml(formatDuration(test.durationMs))}</span>
            </li>`,
        )
        .join('');

      return `
        <details class="file-card" data-file-status="${escapeHtml(file.status)}" data-search="${escapeHtml(file.path.toLowerCase())}">
          <summary>
            <div class="file-title">
              <span class="pill ${badgeClassForStatus(file.status)}">${escapeHtml(file.status)}</span>
              <span class="mono">${escapeHtml(file.path)}</span>
            </div>
            <div class="file-stats">
              <span>${file.passed} passed</span>
              ${file.failed ? `<span class="text-fail">${file.failed} failed</span>` : ''}
              ${file.skipped + file.todo ? `<span>${file.skipped + file.todo} skipped/todo</span>` : ''}
              <span class="mono muted">${escapeHtml(formatDuration(file.durationMs))}</span>
            </div>
          </summary>
          <ul class="test-list">${testItems}</ul>
        </details>`;
    })
    .join('');

  return `
    <section class="panel">
      <div class="panel-head">
        <h2>Test Files (${files.length})</h2>
        <div class="controls">
          <input id="file-filter-input" type="search" placeholder="Filter file path..." aria-label="Filter file path" />
          <button type="button" class="filter-btn active" data-filter="all">All</button>
          <button type="button" class="filter-btn" data-filter="failed">Failed</button>
          <button type="button" class="filter-btn" data-filter="passed">Passed</button>
        </div>
      </div>
      <div id="files-container">${rows}</div>
    </section>`;
}

function renderHistoryHtml(history) {
  if (!history.length) {
    return '';
  }

  const rows = history
    .map((entry) => {
      const shortSha = entry.commitSha ? entry.commitSha.slice(0, 7) : 'local';
      const commitCell = entry.commitUrl
        ? `<a href="${escapeHtml(entry.commitUrl)}" target="_blank" rel="noreferrer" class="mono">${escapeHtml(shortSha)}</a>`
        : `<span class="mono">${escapeHtml(shortSha)}</span>`;
      const runCell = entry.runUrl
        ? `<a href="${escapeHtml(entry.runUrl)}" target="_blank" rel="noreferrer" class="mono">#${escapeHtml(entry.runNumber || entry.runId)}</a>`
        : `<span class="mono">#${escapeHtml(entry.runNumber || 'local')}</span>`;

      return `
        <tr>
          <td>${runCell}</td>
          <td><span class="pill ${badgeClassForStatus(entry.status)}">${escapeHtml(entry.status)}</span></td>
          <td class="mono">${escapeHtml(entry.branch || '-')}</td>
          <td>${commitCell}</td>
          <td>${entry.filesPassed}/${entry.filesTotal}</td>
          <td>${entry.testsPassed}/${entry.testsTotal}${entry.testsFailed ? ` (${entry.testsFailed} failed)` : ''}</td>
          <td class="mono">${escapeHtml(formatDuration(entry.durationMs))}</td>
          <td>${escapeHtml(formatWibTimestamp(entry.generatedAt))}</td>
        </tr>`;
    })
    .join('');

  return `
    <section class="panel">
      <h2>Recent Runs (${history.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Run</th>
              <th>Status</th>
              <th>Branch</th>
              <th>Commit</th>
              <th>Files</th>
              <th>Tests</th>
              <th>Duration</th>
              <th>Updated (WIB)</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
}

function renderHtml(summary, history) {
  const shortSha = summary.github.sha
    ? summary.github.sha.slice(0, 7)
    : 'local';
  const commitLink = summary.github.commitUrl
    ? `<a href="${escapeHtml(summary.github.commitUrl)}" target="_blank" rel="noreferrer" class="mono">${escapeHtml(shortSha)}</a>`
    : `<span class="mono">${escapeHtml(shortSha)}</span>`;
  const runLink = summary.github.runUrl
    ? `<a href="${escapeHtml(summary.github.runUrl)}" target="_blank" rel="noreferrer" class="mono">CI Run #${escapeHtml(summary.github.runNumber || summary.github.runId)}</a>`
    : '<span class="mono">Local execution</span>';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(summary.title)} — Public Test Report</title>
    <style>
      :root {
        --bg: #f8fafc;
        --surface: #ffffff;
        --border: #e2e8f0;
        --text: #0f172a;
        --muted: #475569;
        --pass-bg: #dcfce7;
        --pass-fg: #166534;
        --fail-bg: #fee2e2;
        --fail-fg: #991b1b;
        --warn-bg: #fef3c7;
        --warn-fg: #92400e;
        --muted-bg: #f1f5f9;
        --muted-fg: #475569;
        --accent: #0f766e;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: var(--bg);
        color: var(--text);
        line-height: 1.5;
      }
      a { color: var(--accent); text-decoration: none; }
      a:hover { text-decoration: underline; }
      .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.9em; }
      .muted { color: var(--muted); }
      .text-fail { color: var(--fail-fg); font-weight: 600; }
      main { max-width: 1120px; margin: 0 auto; padding: 24px 16px 48px; display: grid; gap: 18px; }
      .hero, .panel {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 12px;
        padding: 20px;
      }
      .hero-top { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; }
      h1 { margin: 0; font-size: 1.5rem; }
      h2 { margin: 0 0 12px; font-size: 1.1rem; }
      .subtitle { margin: 4px 0 0; color: var(--muted); font-size: 0.95rem; }
      .meta-row { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-top: 14px; font-size: 0.9rem; color: var(--muted); }
      .scope-note {
        margin-top: 14px;
        padding: 10px 12px;
        background: #f0fdfa;
        border: 1px solid #ccfbf1;
        border-radius: 8px;
        font-size: 0.88rem;
        color: #115e59;
      }
      .pill {
        display: inline-flex;
        align-items: center;
        padding: 2px 10px;
        border-radius: 999px;
        font-size: 0.78rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }
      .status-lg { font-size: 0.95rem; padding: 6px 14px; }
      .badge-pass { background: var(--pass-bg); color: var(--pass-fg); }
      .badge-fail { background: var(--fail-bg); color: var(--fail-fg); }
      .badge-warn { background: var(--warn-bg); color: var(--warn-fg); }
      .badge-muted { background: var(--muted-bg); color: var(--muted-fg); }
      .gates { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; }
      .gate { border-radius: 8px; padding: 10px 12px; display: flex; justify-content: space-between; align-items: center; font-size: 0.88rem; font-weight: 600; }
      .gate-state { text-transform: uppercase; font-size: 0.75rem; }
      .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
      .kpi { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
      .kpi-label { font-size: 0.82rem; color: var(--muted); }
      .kpi-val { margin-top: 4px; font-size: 1.5rem; font-weight: 700; }
      .panel-fail { border-color: #fecaca; background: #fffafa; }
      .failure-card { border: 1px solid #fecaca; background: #ffffff; border-radius: 8px; padding: 12px; margin-top: 10px; }
      .failure-card h3 { margin: 4px 0 8px; font-size: 0.95rem; color: var(--fail-fg); }
      .failure-card pre { margin: 0; padding: 10px; background: #0f172a; color: #f8fafc; border-radius: 6px; overflow-x: auto; font-size: 0.8rem; }
      .panel-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; }
      .panel-head h2 { margin: 0; }
      .controls { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      input[type="search"] { border: 1px solid var(--border); border-radius: 8px; padding: 6px 10px; font-size: 0.88rem; min-width: 200px; }
      .filter-btn { border: 1px solid var(--border); background: var(--surface); color: var(--text); border-radius: 8px; padding: 6px 10px; font-size: 0.84rem; cursor: pointer; }
      .filter-btn.active { background: var(--text); color: #ffffff; border-color: var(--text); }
      .file-card { border: 1px solid var(--border); border-radius: 8px; margin-top: 8px; }
      .file-card summary {
        list-style: none;
        cursor: pointer;
        padding: 10px 12px;
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .file-card summary::-webkit-details-marker { display: none; }
      .file-title, .file-stats { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 0.88rem; }
      .test-list { list-style: none; margin: 0; padding: 0 12px 10px; border-top: 1px solid var(--border); }
      .test-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 7px 0; border-bottom: 1px dashed var(--border); font-size: 0.85rem; }
      .test-row:last-child { border-bottom: none; }
      .test-name { flex: 1; min-width: 220px; }
      .table-wrap { overflow-x: auto; }
      table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
      th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
      th { color: var(--muted); font-weight: 600; }
      footer { text-align: center; font-size: 0.84rem; color: var(--muted); }
      @media (max-width: 640px) {
        main { padding: 14px 10px 36px; }
        .hero, .panel { padding: 14px; }
        input[type="search"] { width: 100%; }
      }
    </style>
  </head>
  <body>
    <main>
      <header class="hero">
        <div class="hero-top">
          <div>
            <h1>${escapeHtml(summary.title)}</h1>
            <p class="subtitle">${escapeHtml(summary.subtitle)}</p>
          </div>
          <span class="pill status-lg ${badgeClassForStatus(summary.status)}">${escapeHtml(summary.status)}</span>
        </div>
        <div class="meta-row">
          <span><strong>Updated:</strong> <span title="${escapeHtml(summary.generatedAt)}">${escapeHtml(formatWibTimestamp(summary.generatedAt))}</span></span>
          <span><strong>Branch:</strong> <span class="mono">${escapeHtml(summary.github.refName || 'local')}</span></span>
          <span><strong>Commit:</strong> ${commitLink}</span>
          <span><strong>Trigger:</strong> ${escapeHtml(summary.github.eventName || 'local')}</span>
          <span>${runLink}</span>
        </div>
        <p class="scope-note">${escapeHtml(summary.scopeNote)}</p>
      </header>

      <section class="panel">
        <h2>Quality Gates</h2>
        <div class="gates">${renderStagesHtml(summary.stages)}</div>
      </section>

      <section class="kpis" aria-label="Test metrics">
        <div class="kpi">
          <div class="kpi-label">Test Files</div>
          <div class="kpi-val">${summary.counts.filesPassed} / ${summary.counts.filesTotal}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Passed Tests</div>
          <div class="kpi-val">${summary.counts.testsPassed}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Failed Tests</div>
          <div class="kpi-val">${summary.counts.testsFailed}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Skipped / Todo</div>
          <div class="kpi-val">${summary.counts.testsSkipped + summary.counts.testsTodo}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">Test Duration</div>
          <div class="kpi-val">${escapeHtml(formatDuration(summary.counts.durationMs))}</div>
        </div>
      </section>

      ${renderFailuresHtml(summary)}
      ${renderFilesHtml(summary.files)}
      ${renderHistoryHtml(history)}

      <footer>
        Machine-readable endpoints:
        <a href="./summary.json">summary.json</a> ·
        <a href="./history.json">history.json</a>
      </footer>
    </main>
    <script>
      (() => {
        const input = document.getElementById('file-filter-input');
        const buttons = Array.from(document.querySelectorAll('.filter-btn'));
        const cards = Array.from(document.querySelectorAll('.file-card'));
        if (!cards.length) return;
        let activeFilter = 'all';
        function applyFilter() {
          const query = (input && input.value ? input.value : '').trim().toLowerCase();
          for (const card of cards) {
            const status = card.getAttribute('data-file-status') || '';
            const text = card.getAttribute('data-search') || '';
            const matchesStatus = activeFilter === 'all' || status === activeFilter;
            const matchesText = !query || text.includes(query);
            card.style.display = matchesStatus && matchesText ? '' : 'none';
          }
        }
        if (input) input.addEventListener('input', applyFilter);
        for (const btn of buttons) {
          btn.addEventListener('click', () => {
            activeFilter = btn.getAttribute('data-filter') || 'all';
            for (const b of buttons) b.classList.toggle('active', b === btn);
            applyFilter();
          });
        }
      })();
    </script>
  </body>
</html>
`;
}

function renderMarkdownSummary(summary) {
  const lines = [
    `## ${summary.title} — **${summary.status}**`,
    '',
    `- **Reason:** ${summary.reason}`,
    `- **Branch / Commit:** \`${summary.github.refName || 'local'}\` (\`${(summary.github.sha || 'local').slice(0, 7)}\`)`,
    `- **Test Files:** ${summary.counts.filesPassed} passed / ${summary.counts.filesTotal} total (${summary.counts.filesFailed} failed)`,
    `- **Tests:** ${summary.counts.testsPassed} passed, ${summary.counts.testsFailed} failed, ${summary.counts.testsSkipped} skipped, ${summary.counts.testsTodo} todo`,
    `- **Duration:** ${formatDuration(summary.counts.durationMs)}`,
    '',
    '| Gate | Outcome |',
    '| --- | --- |',
    ...summary.stages.map((s) => `| ${s.label} | \`${s.outcome}\` |`),
  ];

  if (summary.pagesUrl && summary.github.refName === 'main') {
    lines.push('', `Public report page: ${summary.pagesUrl}`);
  }
  return `${lines.join('\n')}\n`;
}

function buildGithubContext(env) {
  const serverUrl = env.GITHUB_SERVER_URL || 'https://github.com';
  const repository = env.GITHUB_REPOSITORY || '';
  const sha = env.GITHUB_SHA || '';
  const runId = env.GITHUB_RUN_ID || '';
  const runNumber = env.GITHUB_RUN_NUMBER || '';
  const runAttempt = env.GITHUB_RUN_ATTEMPT || '1';

  return {
    repository,
    sha,
    refName: env.GITHUB_REF_NAME || '',
    eventName: env.GITHUB_EVENT_NAME || 'local',
    runId,
    runNumber,
    runAttempt,
    actor: env.GITHUB_ACTOR || '',
    commitUrl:
      repository && sha ? `${serverUrl}/${repository}/commit/${sha}` : '',
    runUrl:
      repository && runId
        ? `${serverUrl}/${repository}/actions/runs/${runId}`
        : '',
  };
}

async function generateReportSite(options) {
  const repoRoot = options.repoRoot || process.cwd();
  const outDir = options.outDir;
  const stages = normalizeStages(options.stepOutcomes);

  let rawVitest = null;
  if (options.vitestJsonPath && fs.existsSync(options.vitestJsonPath)) {
    rawVitest = JSON.parse(fs.readFileSync(options.vitestJsonPath, 'utf8'));
  }

  const parsed = parseVitestReport(rawVitest, repoRoot);
  const verdict = resolveOverallStatus(stages, parsed);
  const generatedAt = options.generatedAt || new Date().toISOString();
  const github = options.githubContext || buildGithubContext({});

  const summary = {
    id: github.runId
      ? `${github.runId}-${github.runAttempt}`
      : `local-${generatedAt}`,
    title: options.title,
    subtitle: options.subtitle,
    scopeNote: options.scopeNote,
    pagesUrl: options.pagesUrl || '',
    generatedAt,
    status: verdict.status,
    failedStage: verdict.failedStage,
    reason: verdict.reason,
    github,
    stages,
    counts: parsed
      ? {
          filesTotal: parsed.filesTotal,
          filesPassed: parsed.filesPassed,
          filesFailed: parsed.filesFailed,
          filesOther: parsed.filesOther,
          testsTotal: parsed.testsTotal,
          testsPassed: parsed.testsPassed,
          testsFailed: parsed.testsFailed,
          testsSkipped: parsed.testsSkipped,
          testsTodo: parsed.testsTodo,
          durationMs: parsed.durationMs,
        }
      : {
          filesTotal: 0,
          filesPassed: 0,
          filesFailed: 0,
          filesOther: 0,
          testsTotal: 0,
          testsPassed: 0,
          testsFailed: 0,
          testsSkipped: 0,
          testsTodo: 0,
          durationMs: 0,
        },
    failures: parsed ? parsed.failures : [],
    files: parsed ? parsed.files : [],
  };

  const existingHistory = options.fetchHistory
    ? await fetchExistingHistory(
        options.pagesUrl
          ? `${options.pagesUrl.replace(/\/$/, '')}/history.json`
          : '',
      )
    : [];
  const history = mergeRunHistory(existingHistory, summary);

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, 'index.html'),
    renderHtml(summary, history),
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
  fs.writeFileSync(
    path.join(outDir, 'history.json'),
    `${JSON.stringify(history, null, 2)}\n`,
    'utf8',
  );
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

  if (options.stepSummaryPath) {
    fs.appendFileSync(
      options.stepSummaryPath,
      renderMarkdownSummary(summary),
      'utf8',
    );
  }

  return { summary, history };
}

async function main() {
  const env = process.env;
  const repoRoot = env.REPO_ROOT || process.cwd();
  const vitestJsonPath = path.resolve(
    repoRoot,
    env.VITEST_JSON_PATH || '.test-report/vitest-results.json',
  );
  const outDir = path.resolve(repoRoot, env.OUT_DIR || '.test-report/site');

  const { summary } = await generateReportSite({
    repoRoot,
    vitestJsonPath,
    outDir,
    title: env.REPORT_TITLE || 'Vitest Report',
    subtitle: env.REPORT_SUBTITLE || 'Automated Test Suite Results',
    scopeNote:
      env.REPORT_SCOPE_NOTE ||
      'Covers automated Vitest runs for this repository; standalone browser E2E runs separately.',
    pagesUrl: env.PAGES_URL || '',
    fetchHistory: env.FETCH_HISTORY === 'true',
    stepOutcomes: {
      lint: env.STEP_LINT,
      format: env.STEP_FORMAT,
      typecheck: env.STEP_TYPECHECK,
      build: env.STEP_BUILD,
      test: env.STEP_TEST,
    },
    githubContext: buildGithubContext(env),
    stepSummaryPath: env.GITHUB_STEP_SUMMARY || '',
  });

  console.log(
    `Generated report (${summary.status}): ${summary.counts.testsPassed}/${summary.counts.testsTotal} passed across ${summary.counts.filesTotal} files -> ${outDir}`,
  );
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Failed to build test report:', err);
    process.exit(1);
  });
}

module.exports = {
  buildGithubContext,
  escapeHtml,
  formatDuration,
  formatWibTimestamp,
  generateReportSite,
  mergeRunHistory,
  parseVitestReport,
  redactSensitiveText,
  renderHtml,
  renderMarkdownSummary,
  resolveOverallStatus,
};

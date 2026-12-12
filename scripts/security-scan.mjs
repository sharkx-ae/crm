#!/usr/bin/env node
// F15e security scan wrapper (zero dependencies; Node built-ins only).
// Runs available dependency, secret, SAST, config, and lint-level security checks,
// writes docs/security/scan-summary.md, and exits non-zero on any blocking finding.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DOCS_SEC = join(ROOT, 'docs', 'security');
const RAW_DIR = join(DOCS_SEC, 'raw');
const SUMMARY_PATH = join(DOCS_SEC, 'scan-summary.md');

mkdirSync(DOCS_SEC, { recursive: true });
mkdirSync(RAW_DIR, { recursive: true });

const isWin = process.platform === 'win32';
const PNPM = isWin ? 'pnpm.cmd' : 'pnpm';

function run(cmd, args, opts = {}) {
  const useCmdShim = isWin && (cmd.endsWith('.cmd') || cmd === 'pnpm');
  const res = spawnSync(useCmdShim ? 'cmd.exe' : cmd, useCmdShim ? ['/d', '/s', '/c', cmd, ...args] : args, {
    cwd: opts.cwd ?? ROOT,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  return {
    status: res.status ?? (res.error ? 1 : 0),
    stdout: res.stdout ?? '',
    stderr: res.stderr ?? '',
    error: res.error,
  };
}

function hasCmd(name) {
  const probe = run(isWin ? 'where' : 'which', [name]);
  return probe.status === 0 && probe.stdout.trim().length > 0;
}

function dockerAvailable() {
  if (!hasCmd('docker')) return false;
  return run('docker', ['info', '--format', '{{.ServerVersion}}']).status === 0;
}

const HAS_DOCKER = dockerAvailable();
const results = [];
let blockingFailures = 0;

function record(name, status, blocking, details) {
  results.push({ name, status, blocking, details });
  if (blocking && status === 'FAIL') blockingFailures += 1;
}

// 1. pnpm audit --prod (api and web)
for (const app of ['api', 'web']) {
  const res = run(PNPM, ['audit', '--prod', '--json'], { cwd: join(ROOT, app) });
  let counts = { critical: 0, high: 0, moderate: 0, low: 0, info: 0 };
  try {
    const parsed = JSON.parse(res.stdout || '{}');
    if (parsed.metadata?.vulnerabilities) {
      counts = parsed.metadata.vulnerabilities;
    }
  } catch {
    // non-json fallback
  }
  const bad = (counts.critical ?? 0) + (counts.high ?? 0);
  const detail =
    bad > 0
      ? `critical=${counts.critical}, high=${counts.high}, moderate=${counts.moderate}, low=${counts.low}`
      : `0 critical/high (moderate=${counts.moderate ?? 0}, low=${counts.low ?? 0})`;
  record(`pnpm audit --prod (${app})`, bad > 0 ? 'FAIL' : 'PASS', true, detail);
}

// 2. pnpm outdated (info only)
for (const app of ['api', 'web']) {
  const res = run(PNPM, ['outdated', '--format', 'json'], { cwd: join(ROOT, app) });
  let count = 0;
  try {
    const parsed = JSON.parse(res.stdout || '{}');
    count = Object.keys(parsed).length;
  } catch {
    count = 0;
  }
  record(`pnpm outdated (${app})`, 'INFO', false, `${count} outdated package(s)`);
}

// 3. Built-in lint-level security grep + high-confidence secret scan
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'dist',
  'coverage',
  'test-results',
  'playwright-report',
  'blob-report',
  '.dist',
]);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const rel = relative(ROOT, full).replace(/\\/g, '/');
    if (rel === 'docs/security/raw' || rel.startsWith('docs/security/raw/')) continue;
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full, out);
    } else if (st.isFile() && st.size < 2 * 1024 * 1024) {
      out.push({ full, rel });
    }
  }
  return out;
}

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const isTestFile = (rel) => /\.test\.(ts|tsx|js|mjs)$/.test(rel);
const LINT_RULES = [
  { id: 'dangerouslySetInnerHTML', re: /\bdangerouslySetInnerHTML\b/, blocking: true, allowPath: isTestFile },
  { id: 'eval', re: /\beval\s*\(/, blocking: true, allowPath: isTestFile },
  { id: 'new Function', re: /\bnew\s+Function\b/, blocking: true, allowPath: isTestFile },
  {
    id: 'child_process',
    re: /['"](node:)?child_process['"]/,
    blocking: true,
    allowPath: (rel) =>
      rel.startsWith('scripts/') || rel.startsWith('web/scripts/') || isTestFile(rel),
  },
  { id: 'rejectUnauthorized:false', re: /rejectUnauthorized\s*:\s*false/, blocking: true },
  {
    id: 'Math.random',
    re: /\bMath\.random\s*\(/,
    blocking: false,
    allowPath: isTestFile,
  },
  {
    id: 'plain-http-fetch',
    re: /fetch\s*\(\s*['"`]http:\/\//,
    blocking: true,
    allowLine: (line) =>
      /localhost|127\.0\.0\.1|\[::1\]|RAILWAY_PRIVATE_DOMAIN|\$\{/.test(line),
    allowPath: isTestFile,
  },
];

const codeFiles = [
  ...walk(join(ROOT, 'api', 'src')),
  ...walk(join(ROOT, 'web', 'src')),
  ...walk(join(ROOT, 'scripts')),
].filter((f) => CODE_EXT.test(f.rel) && f.rel !== 'scripts/security-scan.mjs');

const lintHits = [];
for (const file of codeFiles) {
  const lines = readFileSync(file.full, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of LINT_RULES) {
      if (rule.allowPath?.(file.rel)) continue;
      if (rule.re.test(line) && !rule.allowLine?.(line)) {
        lintHits.push({ rule: rule.id, blocking: rule.blocking, loc: `${file.rel}:${i + 1}` });
      }
    }
  }
}

const blockingLintHits = lintHits.filter((h) => h.blocking);
record(
  'Lint-level security grep',
  blockingLintHits.length > 0 ? 'FAIL' : 'PASS',
  true,
  lintHits.length === 0
    ? '0 hits across api/src, web/src, scripts/'
    : `${blockingLintHits.length} blocking, ${lintHits.length - blockingLintHits.length} review (${lintHits
        .slice(0, 10)
        .map((h) => `${h.rule}@${h.loc}`)
        .join(', ')})`,
);

// 4. Built-in secret pattern scan (always runs, even without gitleaks/Docker)
const SECRET_RULES = [
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'stripe-live-key', re: /\bsk_live_[0-9a-zA-Z]{16,}\b/ },
  { id: 'resend-key', re: /\bre_[A-Za-z0-9_]{24,}\b/ },
  { id: 'private-key', re: /-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/ },
  { id: 'slack-token', re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/ },
  { id: 'github-pat', re: /\bgh[ps]_[A-Za-z0-9]{36}\b/ },
];

const TEXT_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|yml|yaml|toml|md|sql|env|txt|css|html|sh|ps1)$/i;
const allFiles = walk(ROOT).filter(
  (f) =>
    TEXT_EXT.test(f.rel) &&
    f.rel !== 'scripts/security-scan.mjs' &&
    !f.rel.startsWith('api/tests/fixtures/') &&
    !f.rel.startsWith('api/tests/helpers/') &&
    !f.rel.startsWith('web/tests/e2e/'),
);

const secretHits = [];
for (const file of allFiles) {
  const lines = readFileSync(file.full, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of SECRET_RULES) {
      if (rule.re.test(line)) {
        // Never record the matched value, only rule id and file:line.
        secretHits.push(`${rule.id}@${file.rel}:${i + 1}`);
      }
    }
  }
}

record(
  'Built-in secret pattern scan',
  secretHits.length > 0 ? 'FAIL' : 'PASS',
  true,
  secretHits.length === 0 ? '0 hits' : `${secretHits.length} hit(s): ${secretHits.slice(0, 10).join(', ')}`,
);

// 5. External tools (native binary if installed, else Docker if daemon running, else SKIP)
function runExternal(name, nativeCmd, nativeArgs, dockerImage, dockerArgs, blocking = true) {
  if (hasCmd(nativeCmd)) {
    const res = run(nativeCmd, nativeArgs);
    writeFileSync(join(RAW_DIR, `${name.replace(/[^a-z0-9_-]/gi, '_')}.log`), `${res.stdout}\n${res.stderr}`);
    record(
      name,
      res.status === 0 ? 'PASS' : 'FAIL',
      blocking,
      res.status === 0 ? `ok (native ${nativeCmd})` : `exit ${res.status} (see docs/security/raw/)`,
    );
    return;
  }
  if (HAS_DOCKER) {
    const res = run('docker', ['run', '--rm', '-v', `${ROOT}:/repo`, '-w', '/repo', dockerImage, ...dockerArgs]);
    writeFileSync(join(RAW_DIR, `${name.replace(/[^a-z0-9_-]/gi, '_')}.log`), `${res.stdout}\n${res.stderr}`);
    record(
      name,
      res.status === 0 ? 'PASS' : 'FAIL',
      blocking,
      res.status === 0 ? `ok (docker ${dockerImage})` : `exit ${res.status} (see docs/security/raw/)`,
    );
    return;
  }
  record(name, 'SKIP', false, `neither ${nativeCmd} nor running Docker daemon available locally`);
}

runExternal(
  'gitleaks (git history + files)',
  'gitleaks',
  ['detect', '--source', '.', '--config', 'docs/security/.gitleaks.toml', '--no-banner'],
  'zricethezav/gitleaks:latest',
  ['detect', '--source', '/repo', '--config', '/repo/docs/security/.gitleaks.toml', '--no-banner'],
  true,
);

runExternal(
  'trivy fs (vuln, secret, license)',
  'trivy',
  ['fs', '--scanners', 'vuln,secret,license', '--severity', 'HIGH,CRITICAL', '--exit-code', '1', '.'],
  'aquasec/trivy:latest',
  ['fs', '--scanners', 'vuln,secret,license', '--severity', 'HIGH,CRITICAL', '--exit-code', '1', '/repo'],
  true,
);

runExternal(
  'trivy config (api/docker-compose.yml)',
  'trivy',
  ['config', '--severity', 'HIGH,CRITICAL', '--exit-code', '1', 'api/docker-compose.yml'],
  'aquasec/trivy:latest',
  ['config', '--severity', 'HIGH,CRITICAL', '--exit-code', '1', '/repo/api/docker-compose.yml'],
  true,
);

runExternal(
  'trivy image (postgres:18.7-alpine)',
  'trivy',
  ['image', '--severity', 'HIGH,CRITICAL', '--exit-code', '1', 'postgres:18.7-alpine'],
  'aquasec/trivy:latest',
  ['image', '--severity', 'HIGH,CRITICAL', '--exit-code', '1', 'postgres:18.7-alpine'],
  false,
);

runExternal(
  'semgrep SAST',
  'semgrep',
  [
    'scan',
    '--config',
    'p/typescript',
    '--config',
    'p/nodejs',
    '--config',
    'p/react',
    '--config',
    'p/owasp-top-ten',
    '--config',
    'p/secrets',
    '--metrics=off',
    '--severity',
    'ERROR',
    '--error',
    'api/src',
    'web/src',
    'scripts',
  ],
  'semgrep/semgrep:latest',
  [
    'semgrep',
    'scan',
    '--config',
    'p/typescript',
    '--config',
    'p/nodejs',
    '--config',
    'p/react',
    '--config',
    'p/owasp-top-ten',
    '--config',
    'p/secrets',
    '--metrics=off',
    '--severity',
    'ERROR',
    '--error',
    'api/src',
    'web/src',
    'scripts',
  ],
  true,
);

runExternal(
  'actionlint (.github/workflows)',
  'actionlint',
  ['.github/workflows/ci.yml'],
  'rhysd/actionlint:latest',
  ['/repo/.github/workflows/ci.yml'],
  true,
);

// Write markdown summary
const now = new Date().toISOString();
const rows = results
  .map((r) => `| ${r.name} | ${r.status} | ${r.blocking ? 'yes' : 'no'} | ${r.details} |`)
  .join('\n');

const summary = `# Security Scan Summary (F15e)

- **Generated:** ${now}
- **Docker daemon:** ${HAS_DOCKER ? 'available' : 'not running (external container scanners skipped)'}
- **Blocking failures:** ${blockingFailures}

| Check | Status | Blocking | Details |
|---|---|---|---|
${rows}
`;

writeFileSync(SUMMARY_PATH, summary, 'utf8');
console.log(summary);

if (blockingFailures > 0) {
  console.error(`security-scan: ${blockingFailures} blocking failure(s).`);
  process.exit(1);
}

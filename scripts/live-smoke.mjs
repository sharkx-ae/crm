// M21 S3: checks the live system after a release. It only reads, needs no login and holds no secret.
//   node scripts/live-smoke.mjs
const API = 'https://api.tech.sharkx.ae';
const WEB = 'https://tech.sharkx.ae';

const checks = [
  {
    name: 'api is healthy (database and queue)',
    url: `${API}/health`,
    ok: async (res) => {
      const body = await res.json();
      return (
        res.status === 200 &&
        body.status === 'ok' &&
        body.checks?.db === 'ok' &&
        body.checks?.queue === 'ok'
      );
    },
  },
  {
    name: 'phone routes are live (401 without a session)',
    url: `${API}/m/v1/me`,
    ok: (res) => res.status === 401,
  },
  {
    name: 'no development sign-in (404)',
    url: `${API}/m/v1/auth/dev-login`,
    method: 'POST',
    ok: (res) => res.status === 404,
  },
  {
    name: 'a normal api route stays closed to the internet',
    url: `${API}/leads`,
    ok: (res) => res.status >= 400 && res.status < 500,
  },
  ...['/', '/privacy', '/reset'].map((path) => ({
    name: `web ${path} answers`,
    url: `${WEB}${path}`,
    ok: (res) => res.status === 200,
  })),
];

let failed = 0;
for (const check of checks) {
  let passed = false;
  let seen;
  try {
    const res = await fetch(check.url, {
      method: check.method ?? 'GET',
      signal: AbortSignal.timeout(15_000),
    });
    seen = `answered ${res.status}`;
    passed = await check.ok(res);
  } catch (err) {
    seen ??= err instanceof Error ? err.message : 'no answer';
  }
  if (!passed) failed += 1;
  console.log(
    `${passed ? '✔' : '✖'} ${check.name}: ${check.method ?? 'GET'} ${check.url}, ${seen}`,
  );
}
console.log(failed === 0 ? '\nAll checks passed.' : `\n${failed} check(s) failed.`);
process.exitCode = failed === 0 ? 0 : 1;

import { execFileSync, execSync, spawn } from 'node:child_process';

const PORT = 8788;
const BASE_URL = `http://127.0.0.1:${PORT}`;

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function waitForServer(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function main() {
  // Ensure local D1 is migrated and seeded
  execSync('CI=true npx wrangler d1 migrations apply phongtrohcm-db --local', {
    stdio: 'inherit',
  });
  execSync('APP_ENV=staging npx tsx src/db/seed-demo.ts', {
    stdio: 'inherit',
  });

  // Reset cache_version to a fresh unique baseline so persisted Miniflare cache is cold
  const now = Math.floor(Date.now() / 1000);
  const v1 = now;
  const v2 = now + 1;
  const initJson = JSON.stringify({ global: v1, areas: {} }).replace(/'/g, "''");
  execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      'phongtrohcm-db',
      '--local',
      '--command',
      `INSERT INTO settings (key, value_json, created_at, updated_at) VALUES ('cache_version', '${initJson}', ${now}, ${now}) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at;`,
    ],
    { stdio: 'inherit', env: { ...process.env, CI: 'true' } }
  );

  // Start wrangler dev in its own process group so we can kill the whole tree cleanly
  const child = spawn(
    'npx',
    ['wrangler', 'dev', '--ip', '127.0.0.1', '--port', String(PORT), '--local', '--var', 'APP_ENV:staging'],
    {
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, CI: 'true' },
    }
  );

  let logs = '';
  child.stdout?.on('data', (d) => {
    logs += d.toString();
  });
  child.stderr?.on('data', (d) => {
    logs += d.toString();
  });

  const killGroup = () => {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      // already exited
    }
    setTimeout(() => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        // already exited
      }
    }, 1500).unref();
  };

  try {
    await waitForServer(`${BASE_URL}/api/v1/health`);

    // 1. First GET / -> MISS
    const r1 = await fetch(`${BASE_URL}/`);
    assert(r1.status === 200, `Expected 200 on first GET /, got ${r1.status}`);
    assert(
      r1.headers.get('x-html-cache') === 'MISS',
      `Expected X-HTML-Cache: MISS on first GET /, got ${r1.headers.get('x-html-cache')}`
    );
    const cc1 = r1.headers.get('cache-control') ?? '';
    assert(
      cc1.includes('max-age=300') && cc1.includes('stale-while-revalidate=86400'),
      `Unexpected Cache-Control on /: ${cc1}`
    );
    const robots1 = r1.headers.get('x-robots-tag');
    assert(robots1 === 'noindex, nofollow', `Expected X-Robots-Tag on MISS, got ${robots1}`);

    // 2. Second GET / -> HIT
    const r2 = await fetch(`${BASE_URL}/`);
    assert(r2.status === 200, `Expected 200 on second GET /, got ${r2.status}`);
    assert(
      r2.headers.get('x-html-cache') === 'HIT',
      `Expected X-HTML-Cache: HIT on second GET /, got ${r2.headers.get('x-html-cache')}`
    );
    assert(
      r2.headers.get('x-robots-tag') === robots1,
      `Expected cached HIT to preserve X-Robots-Tag (${robots1}), got ${r2.headers.get('x-robots-tag')}`
    );

    // 3. Bump cache_version in D1 settings -> next GET / must be MISS, then HIT
    const bumpedJson = JSON.stringify({ global: v2, areas: { 'binh-thanh': 1 } }).replace(/'/g, "''");
    execFileSync(
      'npx',
      [
        'wrangler',
        'd1',
        'execute',
        'phongtrohcm-db',
        '--local',
        '--command',
        `UPDATE settings SET value_json = '${bumpedJson}', updated_at = ${now + 1} WHERE key = 'cache_version';`,
      ],
      { stdio: 'inherit', env: { ...process.env, CI: 'true' } }
    );

    const r3 = await fetch(`${BASE_URL}/`);
    assert(r3.status === 200, `Expected 200 after bump, got ${r3.status}`);
    assert(
      r3.headers.get('x-html-cache') === 'MISS',
      `Expected X-HTML-Cache: MISS after cache_version bump, got ${r3.headers.get('x-html-cache')}`
    );

    const r4 = await fetch(`${BASE_URL}/`);
    assert(
      r4.headers.get('x-html-cache') === 'HIT',
      `Expected X-HTML-Cache: HIT on second request after bump, got ${r4.headers.get('x-html-cache')}`
    );

    // 4. Media proxy: unsuffixed demo key -> 200 + immutable
    const m1 = await fetch(`${BASE_URL}/media/l/lst_demo_01/pho_demo_01.webp`);
    assert(m1.status === 200, `Expected 200 on demo media, got ${m1.status}`);
    assert(
      (m1.headers.get('cache-control') ?? '').includes('immutable'),
      `Expected immutable Cache-Control on demo media, got ${m1.headers.get('cache-control')}`
    );

    // 5. Media proxy: sized key fallback -> 200 + immutable
    const m2 = await fetch(`${BASE_URL}/media/l/lst_demo_01/pho_demo_01-960.webp`);
    assert(m2.status === 200, `Expected 200 on sized media fallback, got ${m2.status}`);
    assert(
      (m2.headers.get('cache-control') ?? '').includes('immutable'),
      `Expected immutable Cache-Control on sized media fallback, got ${m2.headers.get('cache-control')}`
    );

    // 6. Media proxy: private verification doc -> 404
    const m3 = await fetch(`${BASE_URL}/media/private/v/usr_1/doc_1.webp`);
    assert(m3.status === 404, `Expected 404 on /media/private/..., got ${m3.status}`);

    console.log('PASS: all workerd edge HTML cache & /media/* assertions succeeded.');
  } catch (err) {
    console.error('Workerd cache verification failed:', err);
    console.error('--- wrangler logs ---\n', logs.slice(-2000));
    process.exitCode = 1;
  } finally {
    killGroup();
  }
}

main();

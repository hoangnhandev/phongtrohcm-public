import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const PORT = Number(process.env.LHCI_PORT ?? 8788);
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForHealth(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // server not ready yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for ${url}/api/v1/health`);
}

function runSyncOrThrow(cmd: string, args: string[], env?: NodeJS.ProcessEnv): void {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

async function main() {
  // Clear local wrangler HTML cache so we always measure the current dist/ build
  const cacheDir = path.resolve(process.cwd(), '.wrangler/state/v3/cache');
  fs.rmSync(cacheDir, { recursive: true, force: true });

  // Ensure local D1 has migrations + demo seed
  runSyncOrThrow('npx', ['wrangler', 'd1', 'migrations', 'apply', 'phongtrohcm-db', '--local'], {
    CI: 'true',
  });
  runSyncOrThrow('npx', ['tsx', 'src/db/seed-demo.ts'], { APP_ENV: 'staging' });
  runSyncOrThrow('npx', ['tsx', 'scripts/upload-demo-media.ts'], { APP_ENV: 'staging' });

  const server = spawn(
    'npx',
    [
      'wrangler',
      'dev',
      '--ip',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--var',
      'APP_ENV:staging',
      '--show-interactive-dev-session=false',
    ],
    {
      stdio: 'pipe',
      env: { ...process.env, CI: 'true' },
    }
  );

  server.stderr?.on('data', (chunk) => {
    const text = chunk.toString();
    if (text.includes('ERROR') || text.includes('Error')) {
      process.stderr.write(text);
    }
  });

  try {
    await waitForHealth(BASE_URL);

    // 1. Check JS & CSS gzip budgets + inline critical CSS
    runSyncOrThrow('npx', ['tsx', 'scripts/check-perf-budget.ts'], { BASE_URL });

    // 2. Run Lighthouse CI using Playwright's Chromium binary
    const chromePath = process.env.CHROME_PATH || chromium.executablePath();
    runSyncOrThrow('npx', ['lhci', 'autorun', '--config=lighthouserc.json'], {
      CHROME_PATH: chromePath,
    });
  } finally {
    server.kill('SIGTERM');
    setTimeout(() => server.kill('SIGKILL'), 1000).unref();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

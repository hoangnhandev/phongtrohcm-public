/**
 * Capture home / collection / detail / partner at 390 and 1440 in Chromium and WebKit.
 * Usage:
 *   pnpm qa:screenshots -- --out evidence/Txx --base-url http://127.0.0.1:4321
 *   pnpm qa:screenshots -- --out evidence/Txx --base-url https://<staging-url>
 *
 * This is a capture helper, not an automatic design pixel-diff. Compare the
 * files with design/screens and fill evidence/Txx/measurements.md (see docs/handoff/QA.md).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit, type BrowserType } from '@playwright/test';

type Viewport = { width: number; height: number; name: string };

const VIEWPORTS: Viewport[] = [
  { width: 390, height: 844, name: '390' },
  { width: 1440, height: 900, name: '1440' },
];

const PAGES = [
  { slug: 'home', path: '/' },
  { slug: 'collection', path: '/phong-tro/quan-binh-thanh' },
  { slug: 'detail', path: '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01' },
  { slug: 'partner', path: '/nha-tro/minh-trung-royalhomesg' },
];

const BROWSERS: { name: 'chromium' | 'webkit'; type: BrowserType }[] = [
  { name: 'chromium', type: chromium },
  { name: 'webkit', type: webkit },
];

function argValue(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) {
    return process.argv[idx + 1]!;
  }
  return fallback;
}

async function main() {
  const outDir = argValue('--out', 'evidence/qa-screenshots');
  const baseURL = argValue('--base-url', process.env.BASE_URL ?? 'http://127.0.0.1:4321');
  mkdirSync(outDir, { recursive: true });

  const summary: string[] = [
    `# QA screenshots`,
    ``,
    `- baseURL: ${baseURL}`,
    `- out: ${outDir}`,
    `- captured: ${new Date().toISOString()}`,
    ``,
    `| browser | viewport | page | file |`,
    `|---|---|---|---|`,
  ];

  for (const browser of BROWSERS) {
    const instance = await browser.type.launch();
    try {
      for (const vp of VIEWPORTS) {
        const page = await instance.newPage({ viewport: { width: vp.width, height: vp.height } });
        for (const route of PAGES) {
          const url = new URL(route.path, baseURL).toString();
          const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
          await page.waitForTimeout(500);
          const file = `${browser.name}-${vp.name}-${route.slug}.png`;
          await page.screenshot({ path: join(outDir, file), fullPage: true });
          summary.push(
            `| ${browser.name} | ${vp.width}x${vp.height} | ${route.path} | ${file} (${response?.status() ?? 'no-response'}) |`
          );
        }
        await page.close();
      }
    } finally {
      await instance.close();
    }
  }

  writeFileSync(join(outDir, 'captures.md'), `${summary.join('\n')}\n`);
  process.stdout.write(`Wrote captures to ${outDir}\n`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});

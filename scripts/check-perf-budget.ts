import fs from 'node:fs';
import path from 'node:path';
import {
  evaluatePageBudget,
  extractPageAssets,
  gzipByteLength,
  PERF_BUDGETS,
} from '../src/lib/perf-budget';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8788';
const DIST_DIR = path.resolve(process.cwd(), 'dist');

const ROUTES = [
  '/',
  '/phong-tro/quan-binh-thanh',
  '/phong/phong-gac-lung-22-m-cua-so-thoang-gan-hutech-DEMO01',
];

function resolveAssetBytes(assetPath: string): number {
  const clean = assetPath.split('?')[0] ?? assetPath;
  const localPath = path.join(DIST_DIR, clean.replace(/^\/+/, ''));
  if (!fs.existsSync(localPath)) {
    throw new Error(`Asset not found in dist/: ${clean} (${localPath})`);
  }
  return gzipByteLength(fs.readFileSync(localPath));
}

async function main() {
  let hasFailure = false;

  console.log(
    `Checking §9.4 JS (≤ ${PERF_BUDGETS.maxJsGzipBytes / 1024} KB gzip) & CSS (≤ ${PERF_BUDGETS.maxCssGzipBytes / 1024} KB gzip, inline) against ${BASE_URL}\n`
  );

  for (const route of ROUTES) {
    const res = await fetch(`${BASE_URL}${route}`);
    if (!res.ok) {
      throw new Error(`GET ${route} failed with HTTP ${res.status}`);
    }
    const html = await res.text();
    const { scriptSrcs, stylesheetHrefs, inlineStyles } = extractPageAssets(html);

    const jsFiles = scriptSrcs
      .filter((src) => src.startsWith('/_astro/'))
      .map((src) => ({ path: src, gzipBytes: resolveAssetBytes(src) }));

    const cssFiles = stylesheetHrefs
      .filter((href) => href.startsWith('/_astro/'))
      .map((href) => ({ path: href, gzipBytes: resolveAssetBytes(href) }));

    const report = evaluatePageBudget({
      route,
      inlineStyles,
      jsFiles,
      cssFiles,
    });

    const status = report.violations.length === 0 ? 'PASS' : 'FAIL';
    console.log(
      `[${status}] ${route} | JS: ${(report.jsGzipBytes / 1024).toFixed(2)} KB gzip (${report.jsFiles.length} files) | CSS: ${(report.cssGzipBytes / 1024).toFixed(2)} KB gzip (inline=${report.hasInlineCss}, ext=${report.externalCssCount})`
    );
    if (report.violations.length > 0) {
      hasFailure = true;
      for (const v of report.violations) {
        console.error(`  - ${v}`);
      }
    }
  }

  if (hasFailure) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

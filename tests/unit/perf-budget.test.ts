import { describe, expect, it } from 'vitest';
import {
  evaluatePageBudget,
  extractPageAssets,
  gzipByteLength,
  PERF_BUDGETS,
} from '@/lib/perf-budget';

describe('perf-budget (T29 §9.4)', () => {
  it('extracts script srcs, stylesheet hrefs, and inline styles from HTML', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <style>:root{--brand:#0E4D5C}</style>
          <link rel="stylesheet" href="/_astro/extra.css" />
          <script type="module" src="/_astro/BaseLayout.js"></script>
          <script type="module" src="/_astro/index.js"></script>
        </head>
        <body></body>
      </html>
    `;
    const assets = extractPageAssets(html);
    expect(assets.scriptSrcs).toEqual(['/_astro/BaseLayout.js', '/_astro/index.js']);
    expect(assets.stylesheetHrefs).toEqual(['/_astro/extra.css']);
    expect(assets.inlineStyles).toEqual([':root{--brand:#0E4D5C}']);
  });

  it('passes when JS ≤ 50 KB gzip, CSS ≤ 25 KB gzip, and critical CSS is inlined', () => {
    const report = evaluatePageBudget({
      route: '/',
      inlineStyles: [':root{--brand:#0E4D5C} body{margin:0}'],
      jsFiles: [{ path: '/_astro/index.js', gzipBytes: 4000 }],
      cssFiles: [],
    });
    expect(report.violations).toEqual([]);
    expect(report.hasInlineCss).toBe(true);
    expect(report.jsGzipBytes).toBe(4000);
    expect(report.cssGzipBytes).toBeGreaterThan(0);
  });

  it('flags JS and CSS budget violations and missing inline CSS', () => {
    const report = evaluatePageBudget({
      route: '/phong-tro/quan-binh-thanh',
      inlineStyles: [],
      jsFiles: [{ path: '/_astro/huge.js', gzipBytes: PERF_BUDGETS.maxJsGzipBytes + 1024 }],
      cssFiles: [{ path: '/_astro/huge.css', gzipBytes: PERF_BUDGETS.maxCssGzipBytes + 1024 }],
    });
    expect(report.violations).toHaveLength(3);
    expect(report.violations[0]).toContain('JS gzip');
    expect(report.violations[1]).toContain('CSS gzip');
    expect(report.violations[2]).toContain('critical CSS');
  });

  it('computes gzip byte length consistently', () => {
    const len = gzipByteLength('hello world '.repeat(50));
    expect(len).toBeGreaterThan(0);
    expect(len).toBeLessThan(200);
  });
});

import { gzipSync } from 'node:zlib';

export const PERF_BUDGETS = {
  /** Spec §9.4: JS on home/area/detail ≤ 50 KB gzip (map and Firebase excluded; lazy) */
  maxJsGzipBytes: 50 * 1024,
  /** Spec §9.4: CSS ≤ 25 KB gzip, critical inline */
  maxCssGzipBytes: 25 * 1024,
} as const;

export interface PageAssetReport {
  route: string;
  jsGzipBytes: number;
  cssGzipBytes: number;
  hasInlineCss: boolean;
  externalCssCount: number;
  jsFiles: Array<{ path: string; gzipBytes: number }>;
  cssFiles: Array<{ path: string; gzipBytes: number }>;
  violations: string[];
}

export function gzipByteLength(input: string | Buffer): number {
  return gzipSync(typeof input === 'string' ? Buffer.from(input, 'utf8') : input).byteLength;
}

/**
 * Extract script src paths (/_astro/*.js) and stylesheet hrefs (/_astro/*.css)
 * plus inline <style> blocks from rendered HTML.
 */
export function extractPageAssets(html: string): {
  scriptSrcs: string[];
  stylesheetHrefs: string[];
  inlineStyles: string[];
} {
  const scriptSrcs: string[] = [];
  const stylesheetHrefs: string[] = [];
  const inlineStyles: string[] = [];

  const scriptRe = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = scriptRe.exec(html)) !== null) {
    if (m[1]) scriptSrcs.push(m[1]);
  }

  const linkRe = /<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi;
  while ((m = linkRe.exec(html)) !== null) {
    const hrefMatch = /\bhref=["']([^"']+)["']/i.exec(m[0]);
    if (hrefMatch?.[1]) stylesheetHrefs.push(hrefMatch[1]);
  }

  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = styleRe.exec(html)) !== null) {
    if (m[1]) inlineStyles.push(m[1]);
  }

  return { scriptSrcs, stylesheetHrefs, inlineStyles };
}

/**
 * Evaluate a page's JS and CSS budgets against spec §9.4.
 */
export function evaluatePageBudget(input: {
  route: string;
  inlineStyles: string[];
  jsFiles: Array<{ path: string; gzipBytes: number }>;
  cssFiles: Array<{ path: string; gzipBytes: number }>;
}): PageAssetReport {
  const inlineCssBytes =
    input.inlineStyles.length > 0 ? gzipByteLength(input.inlineStyles.join('\n')) : 0;
  const externalCssBytes = input.cssFiles.reduce((sum, f) => sum + f.gzipBytes, 0);
  const cssGzipBytes = inlineCssBytes + externalCssBytes;
  const jsGzipBytes = input.jsFiles.reduce((sum, f) => sum + f.gzipBytes, 0);
  const hasInlineCss = input.inlineStyles.some((s) => s.trim().length > 0);
  const externalCssCount = input.cssFiles.length;

  const violations: string[] = [];
  if (jsGzipBytes > PERF_BUDGETS.maxJsGzipBytes) {
    violations.push(
      `JS gzip ${(jsGzipBytes / 1024).toFixed(2)} KB exceeds ${(PERF_BUDGETS.maxJsGzipBytes / 1024).toFixed(0)} KB budget`
    );
  }
  if (cssGzipBytes > PERF_BUDGETS.maxCssGzipBytes) {
    violations.push(
      `CSS gzip ${(cssGzipBytes / 1024).toFixed(2)} KB exceeds ${(PERF_BUDGETS.maxCssGzipBytes / 1024).toFixed(0)} KB budget`
    );
  }
  if (!hasInlineCss) {
    violations.push('Expected critical CSS to be inlined in <style>');
  }

  return {
    route: input.route,
    jsGzipBytes,
    cssGzipBytes,
    hasInlineCss,
    externalCssCount,
    jsFiles: input.jsFiles,
    cssFiles: input.cssFiles,
    violations,
  };
}

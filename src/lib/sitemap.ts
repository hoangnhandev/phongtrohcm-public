import { buildAbsoluteUrl } from './seo';

export const SITEMAP_PAGE_SIZE = 5000;
export const SITEMAP_CACHE_CONTROL = 'public, max-age=3600';
export const SITEMAP_CONTENT_TYPE = 'application/xml; charset=utf-8';

export const STATIC_INDEXABLE_PATHS = [
  '/',
  '/phong-tro',
  '/gan-truong',
  '/ky-gui',
  '/huong-dan/tranh-lua-coc',
  '/cach-xac-minh',
  '/gioi-thieu',
  '/lien-he',
  '/quy-dinh-dang-tin',
  '/chinh-sach-bao-mat',
  '/dieu-khoan',
] as const;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatLastmod(ts?: number | null): string | null {
  if (!ts || !Number.isFinite(ts) || ts <= 0) return null;
  const ms = ts > 1e12 ? ts : ts * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function isPageIndexRowIndexable(row: {
  state: string;
  override?: string | null;
}): boolean {
  if (row.override === 'noindex') return false;
  if (row.override === 'index') return true;
  return row.state === 'index';
}

export function getSitemapListingPageCount(totalActiveListings: number): number {
  if (totalActiveListings <= 0) return 0;
  return Math.ceil(totalActiveListings / SITEMAP_PAGE_SIZE);
}

export interface SitemapIndexEntry {
  loc: string;
  lastmod?: string | null;
}

export function buildSitemapIndexXml(entries: SitemapIndexEntry[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  for (const entry of entries) {
    lines.push('  <sitemap>');
    lines.push(`    <loc>${escapeXml(buildAbsoluteUrl(entry.loc))}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    lines.push('  </sitemap>');
  }
  lines.push('</sitemapindex>');
  return `${lines.join('\n')}\n`;
}

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: string | null;
}

export function buildUrlSetXml(entries: SitemapUrlEntry[]): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ];
  for (const entry of entries) {
    lines.push('  <url>');
    lines.push(`    <loc>${escapeXml(buildAbsoluteUrl(entry.loc))}</loc>`);
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    lines.push('  </url>');
  }
  lines.push('</urlset>');
  return `${lines.join('\n')}\n`;
}

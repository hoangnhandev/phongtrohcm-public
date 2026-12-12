import { buildAbsoluteUrl, buildBreadcrumbJsonLd, type JsonLdObject } from './seo';
import { toSlug } from './slug';

/** Public section root and its categories (issue #57). */
export const CAM_NANG_BASE = '/cam-nang';

export const ARTICLE_CATEGORIES = ['khu-vuc', 'gan-truong', 'kinh-nghiem'] as const;
export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];

export const ARTICLE_CATEGORY_LABELS: Record<ArticleCategory, string> = {
  'khu-vuc': 'Hướng dẫn khu vực',
  'gan-truong': 'Phòng trọ gần trường',
  'kinh-nghiem': 'Kinh nghiệm thuê trọ',
};

export function isArticleCategory(value: unknown): value is ArticleCategory {
  return typeof value === 'string' && (ARTICLE_CATEGORIES as readonly string[]).includes(value);
}

/** Thin-content threshold: article body must reach this many Vietnamese words to be indexable. */
export const ARTICLE_MIN_BODY_WORDS = 400;
/** Index pagination size (issue #57). */
export const CAM_NANG_PAGE_SIZE = 12;

export interface ArticleIndexInput {
  status: string;
  excerpt?: string | null;
  body_md?: string | null;
  cover_r2_key?: string | null;
  seo_description?: string | null;
}

export interface ArticleIndexability {
  indexable: boolean;
  reasons: string[];
}

/**
 * Thin-content rule (issue #57): an article is indexable only when published,
 * body markdown reaches ARTICLE_MIN_BODY_WORDS (the auto "real data" block is
 * rendered outside body_md so it never counts), and excerpt + cover +
 * seo_description are present. Otherwise the page stays reachable but must be
 * `noindex, follow` and excluded from sitemaps.
 */
export function resolveArticleIndexability(article: ArticleIndexInput): ArticleIndexability {
  const reasons: string[] = [];
  if (article.status !== 'published') reasons.push('draft');
  const words = countMarkdownWords(article.body_md ?? '');
  if (words < ARTICLE_MIN_BODY_WORDS) reasons.push(`body_words_${words}_lt_${ARTICLE_MIN_BODY_WORDS}`);
  if (!(article.excerpt ?? '').trim()) reasons.push('missing_excerpt');
  if (!(article.cover_r2_key ?? '').trim()) reasons.push('missing_cover');
  if (!(article.seo_description ?? '').trim()) reasons.push('missing_seo_description');
  return { indexable: reasons.length === 0, reasons };
}

/** Number of eligible-for-index articles required before `/cam-nang` itself is indexable. */
export const CAM_NANG_MIN_ELIGIBLE_FOR_INDEX = 1;

function stripMarkdownSyntax(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/^(-{3,}|\*{3,})$/gm, '')
    .replace(/^(\s*)[-*+]\s+/gm, '$1')
    .replace(/^(\s*)\d+\.\s+/gm, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)([^*_]+)\1/g, '$2')
    .replace(/\|/g, ' ');
}

/** Count whitespace-separated words containing at least one letter or digit. */
export function countMarkdownWords(md: string): number {
  const plain = stripMarkdownSyntax(md);
  const tokens = plain.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t));
  return tokens.length;
}

/** Suggest a unique-free slug from an arbitrary Vietnamese title. */
export function suggestArticleSlug(title: string): string {
  const base = toSlug(title).slice(0, 80).replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  return base || 'bai-viet';
}

export function articleHref(slug: string): string {
  return `${CAM_NANG_BASE}/${slug}`;
}

export function categoryHref(category: ArticleCategory): string {
  return `${CAM_NANG_BASE}?category=${category}`;
}

// ---------------------------------------------------------------------------
// Cover media helpers
// ---------------------------------------------------------------------------

export interface CoverVariantKeys {
  w480: string;
  w960: string;
  w1600: string;
}

export function buildCoverVariantKeys(r2KeyBase: string): CoverVariantKeys {
  const extMatch = r2KeyBase.match(/(\.[a-z0-9]+)$/i);
  const ext = extMatch?.[1] ?? '.webp';
  const base = extMatch ? r2KeyBase.slice(0, r2KeyBase.length - ext.length) : r2KeyBase;
  return {
    w480: `${base}-480${ext}`,
    w960: `${base}-960${ext}`,
    w1600: `${base}-1600${ext}`,
  };
}

export function coverMediaUrl(r2KeyBase: string, width: 480 | 960 | 1600): string {
  const keys = buildCoverVariantKeys(r2KeyBase);
  const key = width === 480 ? keys.w480 : width === 960 ? keys.w960 : keys.w1600;
  return `/media/${key}`;
}

export function buildCoverSrcSet(r2KeyBase: string): string {
  const keys = buildCoverVariantKeys(r2KeyBase);
  return [480, 960, 1600]
    .map((w) => `/media/${w === 480 ? keys.w480 : w === 960 ? keys.w960 : keys.w1600} ${w}w`)
    .join(', ');
}

// ---------------------------------------------------------------------------
// Meta + JSON-LD
// ---------------------------------------------------------------------------

export function buildCamNangIndexMeta(eligibleCount: number): {
  title: string;
  description: string;
  robots: string;
} {
  return {
    title: 'Cẩm nang thuê trọ TP.HCM — kinh nghiệm, giá khu vực, phòng gần trường | phongtrohcm.com',
    description:
      'Kinh nghiệm thuê phòng trọ: giá trung bình theo khu vực, phòng trọ gần trường đại học, checklist xem phòng, hợp đồng và cách tránh lừa đảo cọc.',
    robots: eligibleCount >= CAM_NANG_MIN_ELIGIBLE_FOR_INDEX ? '' : 'noindex, follow',
  };
}

export function buildArticleSeoMeta(article: {
  title: string;
  excerpt: string;
  seo_title?: string | null;
  seo_description?: string | null;
}): { title: string; description: string } {
  return {
    title: (article.seo_title ?? '').trim() || `${article.title} | phongtrohcm.com`,
    description: (article.seo_description ?? '').trim() || article.excerpt.slice(0, 155),
  };
}

export function buildArticleJsonLd(input: {
  slug: string;
  title: string;
  excerpt: string;
  coverR2Key?: string | null;
  publishedAt?: number | null;
  updatedAt: number;
}): JsonLdObject {
  const url = buildAbsoluteUrl(articleHref(input.slug));
  const ld: JsonLdObject = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: input.title,
    description: input.excerpt,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    author: { '@type': 'Organization', name: 'phongtrohcm.com' },
    publisher: {
      '@type': 'Organization',
      name: 'phongtrohcm.com',
      logo: {
        '@type': 'ImageObject',
        url: buildAbsoluteUrl('/brand/og-default.png'),
      },
    },
    datePublished: new Date((input.publishedAt ?? input.updatedAt) * 1000).toISOString(),
    dateModified: new Date(input.updatedAt * 1000).toISOString(),
  };
  if (input.coverR2Key) {
    ld.image = [buildAbsoluteUrl(coverMediaUrl(input.coverR2Key, 960))];
  }
  return ld;
}

export function buildCamNangBreadcrumb(items: Array<{ name: string; url?: string }>): JsonLdObject {
  return buildBreadcrumbJsonLd(
    items.map((item) => ({
      name: item.name,
      url: item.url ?? buildAbsoluteUrl(CAM_NANG_BASE),
    }))
  );
}

export function buildCamNangCollectionJsonLd(input: {
  articles: Array<{ slug: string; title: string }>;
  categoryLabel?: string | null;
}): JsonLdObject[] {
  const ld: JsonLdObject = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: input.categoryLabel
      ? `Cẩm nang thuê trọ — ${input.categoryLabel}`
      : 'Cẩm nang thuê trọ',
    url: buildAbsoluteUrl(CAM_NANG_BASE),
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: input.articles.map((a, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: buildAbsoluteUrl(articleHref(a.slug)),
        name: a.title,
      })),
    },
  };
  return [ld];
}

// ---------------------------------------------------------------------------
// Markdown → sanitized HTML (escape-first; raw HTML is never emitted)
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Only site media images are allowed in article bodies. */
function isAllowedImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!/^\/media\/[A-Za-z0-9._/-]+$/.test(trimmed)) return false;
  if (trimmed.includes('..')) return false;
  return true;
}

/** Links: http(s), relative paths, mailto, tel. Everything else renders as plain text. */
function isAllowedLinkUrl(url: string): boolean {
  const trimmed = url.trim();
  if (/^(https?:\/\/|\/(?!\/)|mailto:|tel:|#)/i.test(trimmed)) return true;
  return false;
}

type InlineNode =
  | { kind: 'text'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'strong'; children: InlineNode[] }
  | { kind: 'em'; children: InlineNode[] }
  | { kind: 'link'; href: string; children: InlineNode[] }
  | { kind: 'img'; src: string; alt: string };

function parseInlineEmphasis(text: string, bold: boolean): InlineNode[] {
  const nodes: InlineNode[] = [];
  const re = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push({ kind: 'text', value: text.slice(last, m.index) });
    const isStrong = m[1] !== undefined || m[2] !== undefined;
    const inner = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (isStrong) {
      nodes.push({ kind: 'strong', children: parseInlineEmphasis(inner, bold) });
    } else if (bold) {
      // Inside strong, treat single-* as literal to avoid nesting complexity.
      nodes.push({ kind: 'text', value: m[0] });
    } else {
      nodes.push({ kind: 'em', children: parseInlineEmphasis(inner, true) });
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) nodes.push({ kind: 'text', value: text.slice(last) });
  return nodes;
}

function parseInline(raw: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  // Images first, then links, then code spans, then emphasis — each pass keeps
  // emitted attribute values separately from text so nothing user-written ever
  // lands inside a tag unescaped.
  const composite = /(!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\))|(\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\))|(`([^`]+)`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = composite.exec(raw))) {
    if (m.index > last) nodes.push(...parseInlineEmphasis(raw.slice(last, m.index), false));
    if (m[1] !== undefined) {
      const src = m[3] ?? '';
      const alt = m[2] ?? '';
      if (isAllowedImageUrl(src)) {
        nodes.push({ kind: 'img', src, alt });
      } else if (alt) {
        nodes.push({ kind: 'text', value: alt });
      }
    } else if (m[4] !== undefined) {
      const href = m[6] ?? '';
      const label = m[5] ?? '';
      if (isAllowedLinkUrl(href)) {
        nodes.push({ kind: 'link', href, children: parseInlineEmphasis(label, false) });
      } else {
        nodes.push(...parseInlineEmphasis(label, false));
      }
    } else if (m[7] !== undefined) {
      nodes.push({ kind: 'code', value: m[7] });
    }
    last = m.index + m[0].length;
  }
  if (last < raw.length) nodes.push(...parseInlineEmphasis(raw.slice(last), false));
  return nodes;
}

function renderInlineNodes(nodes: InlineNode[]): string {
  let out = '';
  for (const node of nodes) {
    switch (node.kind) {
      case 'text':
        out += escapeHtml(node.value);
        break;
      case 'code':
        out += `<code>${escapeHtml(node.value)}</code>`;
        break;
      case 'strong':
        out += `<strong>${renderInlineNodes(node.children)}</strong>`;
        break;
      case 'em':
        out += `<em>${renderInlineNodes(node.children)}</em>`;
        break;
      case 'link': {
        const href = escapeHtml(node.href);
        const external = /^https?:\/\//i.test(node.href);
        const rel = external ? ' rel="nofollow noopener" target="_blank"' : '';
        out += `<a href="${href}"${rel}>${renderInlineNodes(node.children)}</a>`;
        break;
      }
      case 'img': {
        const src = escapeHtml(node.src);
        const alt = escapeHtml(node.alt);
        out += `<img src="${src}" alt="${alt}" loading="lazy" />`;
        break;
      }
    }
  }
  return out;
}

interface TableRow {
  cells: string[];
}

function splitTableRow(line: string): string[] {
  return line
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
}

/**
 * Render admin-authored markdown to sanitized HTML.
 *
 * Security model: every piece of author text is HTML-escaped before emission;
 * tags/attributes are generated only by this renderer; link URLs are
 * scheme-whitelisted (javascript:/data: fall back to plain text); images are
 * restricted to `/media/…` keys; external links get `rel="nofollow noopener"`.
 * Raw HTML in the source is therefore always rendered as escaped text.
 */
export function renderArticleMarkdown(md: string): string {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  const flushParagraph = (buffer: string[]) => {
    if (buffer.length === 0) return;
    const raw = buffer.join(' ').trim();
    if (raw) out.push(`<p>${renderInlineNodes(parseInline(raw))}</p>`);
    buffer.length = 0;
  };

  const paragraph: string[] = [];

  while (i < lines.length) {
    const line = lines[i] ?? '';

    // Fenced code block
    if (/^```/.test(line.trim())) {
      flushParagraph(paragraph);
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test((lines[i] ?? '').trim())) {
        code.push(lines[i] ?? '');
        i++;
      }
      i++; // closing fence
      out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    // Heading (demote h1 → h2: the page h1 is the article title)
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushParagraph(paragraph);
      const level = Math.min((heading[1]?.length ?? 2) + 1, 5);
      const text = heading[2] ?? '';
      out.push(`<h${level}>${renderInlineNodes(parseInline(text))}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      flushParagraph(paragraph);
      out.push('<hr />');
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      flushParagraph(paragraph);
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] ?? '')) {
        quote.push((lines[i] ?? '').replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote><p>${renderInlineNodes(parseInline(quote.join(' ')))}</p></blockquote>`);
      continue;
    }

    // Table
    if (
      /^\s*\|/.test(line) &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1] ?? '')
    ) {
      flushParagraph(paragraph);
      const header: TableRow = { cells: splitTableRow(line) };
      i += 2;
      const rows: TableRow[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i] ?? '')) {
        rows.push({ cells: splitTableRow(lines[i] ?? '') });
        i++;
      }
      const tableHtml = [
        '<div class="md-table-wrap"><table><thead><tr>',
        ...header.cells.map((c) => `<th>${renderInlineNodes(parseInline(c))}</th>`),
        '</tr></thead><tbody>',
        ...rows.map(
          (r) =>
            `<tr>${r.cells.map((c) => `<td>${renderInlineNodes(parseInline(c))}</td>`).join('')}</tr>`
        ),
        '</tbody></table></div>',
      ].join('');
      out.push(tableHtml);
      continue;
    }

    // Lists
    const ulMatch = line.match(/^\s*[-*+]\s+/);
    const olMatch = line.match(/^\s*(\d+)\.\s+/);
    if (ulMatch || olMatch) {
      flushParagraph(paragraph);
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      const itemRe = ordered ? /^\s*\d+\.\s+/ : /^\s*[-*+]\s+/;
      while (i < lines.length) {
        const current = lines[i] ?? '';
        if (itemRe.test(current)) {
          const continuation: string[] = [(current.replace(itemRe, ''))];
          i++;
          while (
            i < lines.length &&
            (lines[i] ?? '').trim() !== '' &&
            !itemRe.test(lines[i] ?? '') &&
            !/^(#{1,4})\s|^\s*[-*+]\s|^\s*\d+\.\s|^>|^```|^\s*\|/.test(lines[i] ?? '')
          ) {
            continuation.push((lines[i] ?? '').trim());
            i++;
          }
          items.push(renderInlineNodes(parseInline(continuation.join(' ').trim())));
        } else {
          break;
        }
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(
        `<${tag}>${items.map((item) => `<li>${item}</li>`).join('')}</${tag}>`
      );
      continue;
    }

    if (line.trim() === '') {
      flushParagraph(paragraph);
      i++;
      continue;
    }

    paragraph.push(line.trim());
    i++;
  }
  flushParagraph(paragraph);

  return out.join('\n');
}

/** Strip any residual tags — used where markdown output must be plain text (meta, listings). */
export function markdownToPlainText(md: string, maxChars = 300): string {
  const text = stripMarkdownSyntax(md).replace(/\s+/g, ' ').trim();
  return text.length > maxChars ? `${text.slice(0, maxChars - 1).trimEnd()}…` : text;
}

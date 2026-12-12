import { describe, expect, it } from 'vitest';
import {
  ARTICLE_MIN_BODY_WORDS,
  buildArticleJsonLd,
  buildArticleSeoMeta,
  buildCamNangBreadcrumb,
  buildCamNangCollectionJsonLd,
  buildCamNangIndexMeta,
  buildCoverSrcSet,
  buildCoverVariantKeys,
  countMarkdownWords,
  coverMediaUrl,
  markdownToPlainText,
  renderArticleMarkdown,
  resolveArticleIndexability,
  suggestArticleSlug,
} from '@/lib/cam-nang';
import { camNangDocSchema, isFixtureDoc } from '@/lib/cam-nang-content';
import { buildArticleUpsertSql, parseCamNangDoc } from '../../scripts/cam-nang-publish';

const LONG_BODY = Array.from(
  { length: 120 },
  (_, i) => `Đây là câu mẫu thứ ${i} dùng để tạo nội dung dài hơn bốn trăm từ cho kiểm thử thin content.`
).join('\n\n');

describe('countMarkdownWords', () => {
  it('counts Vietnamese words including diacritics', () => {
    expect(countMarkdownWords('Thuê phòng trọ ở Gò Vấp giá rẻ')).toBe(8);
    expect(countMarkdownWords('kinh nghiệm thuê nhà trọ cho sinh viên')).toBe(8);
  });

  it('strips markdown syntax before counting', () => {
    const md = [
      '## Kinh nghiệm thuê trọ',
      '',
      '- **Không cọc** trước khi xem phòng',
      '- Hỏi giá `điện nước` rõ ràng',
      '```',
      'code block ignored entirely',
      '```',
      '![Ảnh](/media/a/b-480.webp)',
    ].join('\n');
    // words: kinh nghiệm thuê trọ (4) + không cọc trước khi xem phòng (6) + hỏi giá điện nước rõ ràng (6) + Ảnh (1)
    expect(countMarkdownWords(md)).toBe(17);
  });

  it('threshold constant is 400', () => {
    expect(ARTICLE_MIN_BODY_WORDS).toBe(400);
  });
});

describe('resolveArticleIndexability (thin-content rule)', () => {
  const base = {
    status: 'published',
    excerpt: 'Tóm tắt bài viết.',
    body_md: LONG_BODY,
    cover_r2_key: 'a/x/y',
    seo_description: 'Mô tả SEO đủ dài để hợp lệ.',
  };

  it('indexable when all conditions met', () => {
    expect(resolveArticleIndexability(base).indexable).toBe(true);
  });

  it('noindex for draft', () => {
    const r = resolveArticleIndexability({ ...base, status: 'draft' });
    expect(r.indexable).toBe(false);
    expect(r.reasons).toContain('draft');
  });

  it('noindex when body under 400 words', () => {
    const r = resolveArticleIndexability({ ...base, body_md: 'Bài quá ngắn.' });
    expect(r.indexable).toBe(false);
    expect(r.reasons.some((reason) => reason.startsWith('body_words_'))).toBe(true);
  });

  it('noindex when excerpt, cover or seo_description missing', () => {
    expect(resolveArticleIndexability({ ...base, excerpt: '' }).reasons).toContain('missing_excerpt');
    expect(resolveArticleIndexability({ ...base, cover_r2_key: null }).reasons).toContain('missing_cover');
    expect(resolveArticleIndexability({ ...base, seo_description: '' }).reasons).toContain(
      'missing_seo_description'
    );
  });
});

describe('renderArticleMarkdown — sanitize', () => {
  it('escapes raw HTML (script tags stay text)', () => {
    const html = renderArticleMarkdown('Chào <script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('strips onerror attribute injection attempts', () => {
    const html = renderArticleMarkdown('Ảnh [x](/media/a/b.webp) <img src=x onerror=alert(1)>');
    // Raw HTML never becomes a tag: it is escaped text and cannot execute.
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('demotes javascript: links to plain text', () => {
    const html = renderArticleMarkdown('[bấm vào đây](javascript:alert(1))');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<a ');
    expect(html).toContain('bấm vào đây');
  });

  it('keeps http links with nofollow noopener for external URLs', () => {
    const html = renderArticleMarkdown('[Google](https://google.com)');
    expect(html).toContain('<a href="https://google.com" rel="nofollow noopener" target="_blank">');
    expect(html).toContain('Google');
  });

  it('keeps internal links without nofollow', () => {
    const html = renderArticleMarkdown('[Xem phòng](/phong-tro/quan-binh-thanh)');
    expect(html).toContain('<a href="/phong-tro/quan-binh-thanh">');
    expect(html).not.toContain('nofollow');
  });

  it('only allows /media/ images', () => {
    const ok = renderArticleMarkdown('![Ảnh phòng](/media/a/x-960.webp)');
    expect(ok).toContain('<img src="/media/a/x-960.webp"');
    const bad = renderArticleMarkdown('![x](https://evil.com/pixel.png)');
    expect(bad).not.toContain('<img');
    const js = renderArticleMarkdown('![x](javascript:alert(1))');
    expect(js).not.toContain('<img');
  });

  it('escapes attribute values in links and images', () => {
    const html = renderArticleMarkdown('[" onclick="x"](/media/a/b.webp)');
    expect(html).not.toContain('" onclick');
  });

  it('renders headings (h1 demoted to h2), lists, blockquote, hr, table', () => {
    const html = renderArticleMarkdown(
      [
        '# Tiêu đề lớn',
        '## Mục chính',
        '- Một',
        '- Hai',
        '1. Bước một',
        '> Lời khuyên',
        '---',
        '| Khoảng giá | Số tin |',
        '| --- | --- |',
        '| Dưới 3 triệu | 4 |',
      ].join('\n')
    );
    expect(html).toContain('<h2>Tiêu đề lớn</h2>');
    expect(html).not.toMatch(/<h1>/);
    expect(html).toContain('<h3>Mục chính</h3>');
    expect(html).toContain('<ul><li>Một</li><li>Hai</li></ul>');
    expect(html).toContain('<ol><li>Bước một</li></ol>');
    expect(html).toContain('<blockquote>');
    expect(html).toContain('<hr />');
    expect(html).toContain('<div class="md-table-wrap"><table>');
    expect(html).toContain('<th>Khoảng giá</th>');
  });
});

describe('slug suggestion + cover helpers', () => {
  it('slugifies Vietnamese titles', () => {
    expect(suggestArticleSlug('Giá phòng trọ Gò Vấp 2026')).toBe('gia-phong-tro-go-vap-2026');
    expect(suggestArticleSlug('Phòng gần ĐH Bách Khoa')).toBe('phong-gan-dh-bach-khoa');
    expect(suggestArticleSlug('!!!')).toBe('bai-viet');
  });

  it('derives cover variant keys and urls', () => {
    const keys = buildCoverVariantKeys('a/art_01/cov_01.webp');
    expect(keys).toEqual({
      w480: 'a/art_01/cov_01-480.webp',
      w960: 'a/art_01/cov_01-960.webp',
      w1600: 'a/art_01/cov_01-1600.webp',
    });
    expect(coverMediaUrl('a/art_01/cov_01.webp', 960)).toBe('/media/a/art_01/cov_01-960.webp');
    expect(buildCoverSrcSet('a/x.webp')).toBe('/media/a/x-480.webp 480w, /media/a/x-960.webp 960w, /media/a/x-1600.webp 1600w');
  });
});

describe('cam-nang-content frontmatter schema', () => {
  const valid = {
    title: 'Giá phòng trọ Gò Vấp 2026',
    slug: 'gia-phong-tro-go-vap-2026',
    excerpt: 'Tổng hợp giá phòng trọ Gò Vấp.',
    category: 'khu-vuc',
    area: 'go-vap',
    cover: 'l/lst_demo_01/pho_demo_01',
    seo_description: 'Mô tả SEO đủ dài.',
    status: 'published',
  };

  it('accepts a valid published doc and defaults fixture=false', () => {
    const parsed = camNangDocSchema.parse({ ...valid });
    expect(parsed.fixture).toBe(false);
    expect(parsed.status).toBe('published');
  });

  it('rejects unknown frontmatter keys (strict)', () => {
    expect(() => camNangDocSchema.parse({ ...valid, secription: 'typo' })).toThrow();
  });

  it('rejects invalid slug characters', () => {
    expect(() => camNangDocSchema.parse({ ...valid, slug: 'Khong-Hop-Le' })).toThrow();
  });

  it('requires area for khu-vuc and school for gan-truong', () => {
    const noArea = { ...valid, area: undefined };
    expect(() => camNangDocSchema.parse(noArea)).toThrow(/area/);
    expect(() =>
      camNangDocSchema.parse({ ...valid, category: 'gan-truong', school: 'hutech', area: undefined })
    ).not.toThrow();
    const ganTruong = {
      ...valid,
      category: 'gan-truong',
      school: undefined,
      area: undefined,
    };
    expect(() => camNangDocSchema.parse(ganTruong)).toThrow(/school/);
  });

  it('requires seo_description only for published docs', () => {
    expect(() => camNangDocSchema.parse({ ...valid, seo_description: '' })).toThrow(/seo_description/);
    expect(() =>
      camNangDocSchema.parse({ ...valid, seo_description: undefined, status: 'draft' })
    ).not.toThrow();
  });

  it('rejects an empty cover', () => {
    expect(() => camNangDocSchema.parse({ ...valid, cover: '' })).toThrow();
  });
});

describe('isFixtureDoc (production refusal rule)', () => {
  const fm = (over: Record<string, unknown> = {}) =>
    ({
      title: 'Bài thật',
      slug: 'bai-that',
      excerpt: 'Tóm tắt.',
      category: 'kinh-nghiem',
      cover: 'l/x/y',
      seo_description: 'Mô tả.',
      status: 'published',
      fixture: false,
      ...over,
    }) as never;

  const doc = (over: Record<string, unknown> = {}, body = 'Nội dung thật.') => ({
    frontmatter: fm(over),
    bodyMd: body,
    file: 'x.md',
  });

  it('flags explicit fixture:true', () => {
    expect(isFixtureDoc(doc({ fixture: true }))).toBe(true);
  });

  it('flags [MẪU] title prefix', () => {
    expect(isFixtureDoc(doc({ title: '[MẪU] Bài mẫu' }))).toBe(true);
  });

  it('flags fixture body intro sentence', () => {
    expect(isFixtureDoc(doc({}, 'Nội dung mẫu để kiểm thử — không phải bài thật.'))).toBe(true);
  });

  it('does not flag a real article', () => {
    expect(isFixtureDoc(doc())).toBe(false);
  });
});

describe('parseCamNangDoc (markdown split + zod)', () => {
  const raw = [
    '---',
    "title: 'Bài kiểm thử'",
    'slug: bai-kiem-thu',
    "excerpt: 'Tóm tắt bài.'",
    'category: kinh-nghiem',
    'cover: l/lst_demo_01/pho_demo_01',
    "seo_description: 'Mô tả.'",
    'status: published',
    '---',
    '',
    'Nội dung bài viết.',
  ].join('\n');

  it('splits frontmatter and body, normalizing quotes/typing', () => {
    const doc = parseCamNangDoc('x.md', raw);
    expect(doc.frontmatter.slug).toBe('bai-kiem-thu');
    expect(doc.frontmatter.fixture).toBe(false);
    expect(doc.bodyMd).toContain('Nội dung bài viết.');
  });

  it('fails with file context on missing frontmatter', () => {
    expect(() => parseCamNangDoc('x.md', 'Không có frontmatter')).toThrow(/^x\.md:/);
  });

  it('fails on invalid YAML', () => {
    expect(() => parseCamNangDoc('x.md', '---\n: : :\n---\nbody')).toThrow(/YAML/);
  });

  it('fails on schema violations with field path', () => {
    const bad = raw.replace('category: kinh-nghiem', 'category: sai');
    expect(() => parseCamNangDoc('x.md', bad)).toThrow(/^x\.md: category:/);
  });
});

describe('buildArticleUpsertSql', () => {
  const doc = parseCamNangDoc(
    'x.md',
    [
      '---',
      "title: \"Tiêu đề có nháy ' đơn\"",
      'slug: bai-a',
      "excerpt: 'Tóm tắt.'",
      'category: kinh-nghiem',
      'cover: l/x/y',
      "seo_description: 'Mô tả.'",
      'status: published',
      '---',
      '',
      'Thân bài.',
    ].join('\n')
  );

  it('upserts by slug, preserves published_at when already published', () => {
    const sql = buildArticleUpsertSql(
      {
        id: 'art_bai_a',
        slug: 'bai-a',
        areaId: null,
        schoolId: null,
        coverKey: 'a/art_bai_a/bai-a-cover.webp',
        coverUploadKeys: [],
        status: 'published',
        now: 1_700_000_000,
      },
      doc,
      { areas: ['area-go-vap'], schools: [] }
    );
    expect(sql).toContain('ON CONFLICT(slug) DO UPDATE');
    expect(sql).toContain(
      "published_at=CASE WHEN excluded.status='published' THEN COALESCE(articles.published_at, excluded.published_at) ELSE NULL END"
    );
    expect(sql).toContain("'Tiêu đề có nháy '' đơn'");
    expect(sql).toContain("'agent:cam-nang-publish'");
    expect(sql).toContain("DELETE FROM article_related WHERE article_id='art_bai_a'");
    expect(sql).toContain("'area', 'area-go-vap'");
    expect(sql).not.toContain("ref_kind, ref_id) VALUES ('art_bai_a', 'school'");
  });

  it('clears published_at for draft status', () => {
    const sql = buildArticleUpsertSql(
      {
        id: 'art_bai_a',
        slug: 'bai-a',
        areaId: null,
        schoolId: null,
        coverKey: 'l/x/y',
        coverUploadKeys: [],
        status: 'draft',
        now: 1_700_000_000,
      },
      doc,
      { areas: [], schools: [] }
    );
    expect(sql).toContain(
      "VALUES ('art_bai_a', 'bai-a', 'Tiêu đề có nháy '' đơn', 'Tóm tắt.', 'Thân bài.\n', 'l/x/y', NULL, 'kinh-nghiem', NULL, NULL, 'draft', NULL"
    );
  });
});

describe('meta + JSON-LD builders', () => {
  it('index meta is noindex when 0 eligible articles', () => {
    expect(buildCamNangIndexMeta(0).robots).toBe('noindex, follow');
    expect(buildCamNangIndexMeta(1).robots).toBe('');
  });

  it('article meta falls back to title/excerpt', () => {
    const meta = buildArticleSeoMeta({ title: 'Bài A', excerpt: 'Tóm tắt A' });
    expect(meta.title).toBe('Bài A | phongtrohcm.com');
    expect(meta.description).toBe('Tóm tắt A');
    const custom = buildArticleSeoMeta({
      title: 'Bài A',
      excerpt: 'Tóm tắt A',
      seo_title: 'SEO A',
      seo_description: 'Mô tả riêng',
    });
    expect(custom.title).toBe('SEO A');
    expect(custom.description).toBe('Mô tả riêng');
  });

  it('Article JSON-LD has required fields', () => {
    const ld = buildArticleJsonLd({
      slug: 'gia-go-vap',
      title: 'Giá Gò Vấp',
      excerpt: 'Tóm tắt',
      coverR2Key: 'a/x/y.webp',
      publishedAt: 1796000000,
      updatedAt: 1796100000,
    }) as Record<string, unknown>;
    expect(ld['@type']).toBe('Article');
    expect(ld.headline).toBe('Giá Gò Vấp');
    expect(ld.datePublished).toContain('2026');
    expect(ld.dateModified).toContain('2026');
    expect((ld.author as Record<string, unknown>).name).toBe('phongtrohcm.com');
    expect((ld.publisher as Record<string, unknown>).name).toBe('phongtrohcm.com');
    expect((ld.mainEntityOfPage as Record<string, unknown>)['@id']).toBe(
      'https://phongtrohcm.com/cam-nang/gia-go-vap'
    );
    expect(JSON.stringify(ld.image)).toContain('/media/a/x/y-960.webp');
  });

  it('CollectionPage JSON-LD lists articles; breadcrumb has positions', () => {
    const collection = buildCamNangCollectionJsonLd({
      articles: [{ slug: 'a', title: 'Bài A' }],
      categoryLabel: null,
    })[0]! as Record<string, unknown>;
    expect(collection['@type']).toBe('CollectionPage');
    expect(JSON.stringify(collection.mainEntity)).toContain('/cam-nang/a');

    const crumb = buildCamNangBreadcrumb([
      { name: 'Trang chủ', url: 'https://phongtrohcm.com/' },
      { name: 'Cẩm nang thuê trọ', url: 'https://phongtrohcm.com/cam-nang' },
      { name: 'Bài mẫu' },
    ]) as Record<string, unknown>;
    expect(crumb['@type']).toBe('BreadcrumbList');
    expect((crumb.itemListElement as unknown[]).length).toBe(3);
  });

  it('markdownToPlainText strips syntax for meta reuse', () => {
    expect(markdownToPlainText('## Tiêu đề\n\nNội dung **đậm**.', 100)).toBe('Tiêu đề Nội dung đậm.');
  });
});


import { z } from 'zod';

/**
 * Cẩm nang content files (`content/cam-nang/*.md`) — issue #57, PR #58.
 *
 * Articles are agent-authored markdown with YAML frontmatter and published to
 * D1/R2 by `scripts/cam-nang-publish.ts`. There is no admin editor; this
 * module holds the shared zod schema so the script and the unit tests agree
 * on the exact contract.
 */

export const ARTICLE_CATEGORIES_CONTENT = ['khu-vuc', 'gan-truong', 'kinh-nghiem'] as const;

/** URL-safe slug used for both `slug` and area/school refs in frontmatter. */
export const CONTENT_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Cover field: either an existing public R2 media key (`l/…` or `a/…`, reused
 * as-is) or a repo-relative image file the script converts to WebP and uploads.
 */
export const EXISTING_MEDIA_KEY_RE = /^[al]\/[A-Za-z0-9._/-]+$/;

const slugField = (label: string) =>
  z
    .string()
    .trim()
    .max(120, `${label} quá dài (tối đa 120 ký tự).`)
    .regex(CONTENT_SLUG_RE, `${label} chỉ được chứa chữ thường, số và dấu gạch ngang.`);

export const camNangDocSchema = z
  .object({
    title: z.string().trim().min(1, 'Thiếu tiêu đề (title).').max(200, 'Tiêu đề quá dài (tối đa 200 ký tự).'),
    slug: slugField('Slug'),
    excerpt: z
      .string()
      .trim()
      .min(1, 'Thiếu excerpt (tóm tắt bài viết).')
      .max(500, 'Excerpt quá dài (tối đa 500 ký tự).'),
    category: z.enum(ARTICLE_CATEGORIES_CONTENT, {
      errorMap: () => ({ message: 'category phải là khu-vuc, gan-truong hoặc kinh-nghiem.' }),
    }),
    area: slugField('area').optional(),
    school: slugField('school').optional(),
    related_areas: z.array(slugField('related_areas')).max(10).optional(),
    related_schools: z.array(slugField('related_schools')).max(10).optional(),
    cover: z
      .string()
      .trim()
      .min(1, 'Thiếu cover (đường dẫn ảnh bìa hoặc key R2 hiện có).')
      .max(300),
    cover_alt: z.string().trim().max(200).optional(),
    seo_title: z.string().trim().max(200).optional(),
    seo_description: z.string().trim().max(300).optional(),
    status: z.enum(['draft', 'published']).default('draft'),
    fixture: z.boolean().default(false),
  })
  .strict()
  .superRefine((doc, ctx) => {
    if (doc.category === 'khu-vuc' && !doc.area) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['area'],
        message: 'Bài category=khu-vuc bắt buộc phải có field area (slug khu vực).',
      });
    }
    if (doc.category === 'gan-truong' && !doc.school) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['school'],
        message: 'Bài category=gan-truong bắt buộc phải có field school (slug trường).',
      });
    }
    if (doc.status === 'published' && !(doc.seo_description ?? '').trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['seo_description'],
        message: 'Bài published bắt buộc phải có seo_description để đủ điều kiện index.',
      });
    }
  });

export type CamNangDocFrontmatter = z.infer<typeof camNangDocSchema>;

export interface ParsedCamNangDoc {
  file: string;
  frontmatter: CamNangDocFrontmatter;
  bodyMd: string;
}

/**
 * True when a doc must never be published to production: explicit `fixture`
 * flag, `[MẪU]` title prefix, or the fixture body intro sentence.
 */
export function isFixtureDoc(doc: Pick<ParsedCamNangDoc, 'frontmatter' | 'bodyMd'>): boolean {
  if (doc.frontmatter.fixture) return true;
  if (doc.frontmatter.title.startsWith('[MẪU]')) return true;
  return doc.bodyMd.trimStart().startsWith('Nội dung mẫu để kiểm thử');
}

import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { areas, schools } from './geo';

/**
 * Cẩm nang thuê trọ articles (issue #57). Content is admin-authored markdown;
 * public pages render only sanitized output. No auto-generated pages: an
 * article exists only when an admin writes it.
 */
export const articles = sqliteTable(
  'articles',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    excerpt: text('excerpt').notNull().default(''),
    body_md: text('body_md').notNull().default(''),
    /** R2 key base (no -480/-960/-1600 suffix), e.g. `a/{articleId}/{photoId}`. */
    cover_r2_key: text('cover_r2_key'),
    cover_alt: text('cover_alt'),
    category: text('category', { enum: ['khu-vuc', 'gan-truong', 'kinh-nghiem'] }).notNull(),
    area_id: text('area_id').references(() => areas.id),
    school_id: text('school_id').references(() => schools.id),
    status: text('status', { enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    published_at: integer('published_at'),
    created_by: text('created_by').notNull(),
    seo_title: text('seo_title'),
    seo_description: text('seo_description'),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_articles_status_published').on(table.status, table.published_at),
    index('idx_articles_category').on(table.category),
    index('idx_articles_area').on(table.area_id),
    index('idx_articles_school').on(table.school_id),
  ]
);

/**
 * Many-to-many links from an article (typically `kinh-nghiem`) to related
 * areas/schools used for internal-linking blocks.
 */
export const articleRelated = sqliteTable(
  'article_related',
  {
    article_id: text('article_id')
      .notNull()
      .references(() => articles.id, { onDelete: 'cascade' }),
    ref_kind: text('ref_kind', { enum: ['area', 'school'] }).notNull(),
    ref_id: text('ref_id').notNull(),
    created_at: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.article_id, table.ref_kind, table.ref_id] }),
    index('idx_article_related_ref').on(table.ref_kind, table.ref_id),
  ]
);

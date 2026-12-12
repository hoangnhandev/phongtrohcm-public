import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const areas = sqliteTable('areas', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['quan', 'thanh-pho', 'huyen'] }).notNull(),
  centroid_lat: real('centroid_lat').notNull(),
  centroid_lng: real('centroid_lng').notNull(),
  seo_intro: text('seo_intro'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const wards = sqliteTable('wards', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  centroid_lat: real('centroid_lat').notNull(),
  centroid_lng: real('centroid_lng').notNull(),
  source_url: text('source_url').notNull(),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const wardArea = sqliteTable(
  'ward_area',
  {
    ward_id: text('ward_id')
      .notNull()
      .references(() => wards.id, { onDelete: 'cascade' }),
    area_id: text('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'cascade' }),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.ward_id, table.area_id] })]
);

export const schools = sqliteTable('schools', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  short_name: text('short_name').notNull(),
  lat: real('lat').notNull(),
  lng: real('lng').notNull(),
  area_id: text('area_id')
    .notNull()
    .references(() => areas.id),
  source_url: text('source_url'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

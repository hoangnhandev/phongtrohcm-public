import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { users } from './users';

export const partners = sqliteTable('partners', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  display_name: text('display_name'),
  intro: text('intro'),
  logo_key: text('logo_key'),
  coverage_area_ids_json: text('coverage_area_ids_json').notNull().default('[]'),
  private_phone_e164: text('private_phone_e164'),
  private_zalo: text('private_zalo'),
  private_address: text('private_address'),
  private_note: text('private_note'),
  commission_rate_bp: integer('commission_rate_bp'),
  commission_note: text('commission_note'),
  status: text('status', { enum: ['active', 'paused', 'ended'] })
    .notNull()
    .default('active'),
  is_demo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
  created_by: text('created_by').references(() => users.id),
  deleted_at: integer('deleted_at'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

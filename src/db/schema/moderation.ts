import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { listings } from './listings';
import { users } from './users';

export const auditLog = sqliteTable('audit_log', {
  id: text('id').primaryKey(),
  actor_user_id: text('actor_user_id').references(() => users.id),
  actor_ip_hash: text('actor_ip_hash'),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entity_id: text('entity_id').notNull(),
  diff_json: text('diff_json'),
  at: integer('at').notNull(),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const moderationFlags = sqliteTable('moderation_flags', {
  id: text('id').primaryKey(),
  listing_id: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  code: text('code').notNull(),
  severity: integer('severity').notNull(),
  detail: text('detail'),
  auto: integer('auto', { mode: 'boolean' }).notNull().default(true),
  resolved_by: text('resolved_by').references(() => users.id),
  resolved_at: integer('resolved_at'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const reports = sqliteTable('reports', {
  id: text('id').primaryKey(),
  listing_id: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  reason: text('reason', {
    enum: ['scam', 'wrong_price', 'rented', 'fake_photos', 'other'],
  }).notNull(),
  detail: text('detail'),
  reporter_phone: text('reporter_phone'),
  ip_hash: text('ip_hash').notNull(),
  status: text('status', { enum: ['open', 'resolved', 'dismissed'] })
    .notNull()
    .default('open'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const blocklist = sqliteTable('blocklist', {
  id: text('id').primaryKey(),
  kind: text('kind', { enum: ['phone', 'bank_account', 'phrase', 'dhash'] }).notNull(),
  value: text('value').notNull(),
  reason: text('reason'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

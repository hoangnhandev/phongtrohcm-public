import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  phone_e164: text('phone_e164').unique(),
  phone_verified_at: integer('phone_verified_at'),
  display_name: text('display_name'),
  role: text('role', { enum: ['landlord', 'staff', 'admin'] })
    .notNull()
    .default('landlord'),
  status: text('status', { enum: ['active', 'suspended', 'banned'] })
    .notNull()
    .default('active'),
  firebase_uid: text('firebase_uid').unique(),
  zalo_id: text('zalo_id').unique(),
  last_login_at: integer('last_login_at'),
  deleted_at: integer('deleted_at'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  user_id: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expires_at: integer('expires_at').notNull(),
  ip_hash: text('ip_hash'),
  ua: text('ua'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const landlordProfiles = sqliteTable('landlord_profiles', {
  user_id: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  public_name: text('public_name').notNull(),
  zalo_phone: text('zalo_phone'),
  call_phone: text('call_phone'),
  bio: text('bio'),
  response_rate: integer('response_rate'),
  verified_level: text('verified_level', { enum: ['none', 'owner'] })
    .notNull()
    .default('none'),
  is_demo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const verifications = sqliteTable('verifications', {
  id: text('id').primaryKey(),
  user_id: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  type: text('type', {
    enum: ['cccd', 'ownership', 'deposit_account', 'site_visit'],
  }).notNull(),
  status: text('status', { enum: ['pending', 'approved', 'rejected'] })
    .notNull()
    .default('pending'),
  file_key: text('file_key').notNull(),
  checked_by: text('checked_by').references(() => users.id),
  checked_at: integer('checked_at'),
  note: text('note'),
  account_name_matches: integer('account_name_matches', { mode: 'boolean' }),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

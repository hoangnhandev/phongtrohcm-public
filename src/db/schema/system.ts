import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { areas } from './geo';
import { listings } from './listings';
import { users } from './users';

export const listingStatsDaily = sqliteTable(
  'listing_stats_daily',
  {
    listing_id: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    views: integer('views').notNull().default(0),
    zalo_clicks: integer('zalo_clicks').notNull().default(0),
    call_clicks: integer('call_clicks').notNull().default(0),
    bookings: integer('bookings').notNull().default(0),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.listing_id, table.date] })]
);

export const pageIndexState = sqliteTable('page_index_state', {
  path: text('path').primaryKey(),
  kind: text('kind').notNull(),
  real_count: integer('real_count').notNull().default(0),
  state: text('state', { enum: ['index', 'noindex'] })
    .notNull()
    .default('noindex'),
  streak_days: integer('streak_days').notNull().default(0),
  override: text('override', { enum: ['index', 'noindex'] }),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const crosspostLog = sqliteTable('crosspost_log', {
  id: text('id').primaryKey(),
  listing_id: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  channel: text('channel', { enum: ['facebook_group', 'zalo_group', 'other'] }).notNull(),
  group_name: text('group_name').notNull(),
  posted_by: text('posted_by')
    .notNull()
    .references(() => users.id),
  posted_at: integer('posted_at').notNull(),
  url: text('url'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value_json: text('value_json').notNull(),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  reset_at: integer('reset_at').notNull(),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const areaStats = sqliteTable('area_stats', {
  area_id: text('area_id')
    .primaryKey()
    .references(() => areas.id, { onDelete: 'cascade' }),
  listing_count: integer('listing_count').notNull().default(0),
  median_price_vnd: integer('median_price_vnd'),
  histogram_json: text('histogram_json').notNull().default('{}'),
  computed_at: integer('computed_at').notNull(),
});

import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { COST_MODES, ELEC_MODES, WATER_MODES } from '../../lib/costs';
import { areas, wards } from './geo';
import { partners } from './partners';
import { users } from './users';

export const listings = sqliteTable(
  'listings',
  {
    id: text('id').primaryKey(),
    public_id: text('public_id').notNull().unique(),
    slug: text('slug').notNull().unique(),
    owner_kind: text('owner_kind', { enum: ['partner', 'self'] }).notNull(),
    partner_id: text('partner_id').references(() => partners.id),
    landlord_id: text('landlord_id').references(() => users.id),
    created_by: text('created_by')
      .notNull()
      .references(() => users.id),
    status: text('status', {
      enum: [
        'draft',
        'pending',
        'active',
        'rejected',
        'rented',
        'stale',
        'admin_hidden',
        'archived',
        'deleted',
      ],
    })
      .notNull()
      .default('draft'),
    type: text('type', {
      enum: ['phong-tro', 'chung-cu-mini', 'o-ghep', 'nha-nguyen-can', 'ky-tuc-xa'],
    })
      .notNull()
      .default('phong-tro'),
    title: text('title').notNull(),
    description: text('description').notNull(),
    area_m2: real('area_m2').notNull(),
    max_occupants: integer('max_occupants').notNull().default(2),
    furniture: text('furniture', { enum: ['none', 'basic', 'full'] })
      .notNull()
      .default('basic'),
    price_month: integer('price_month').notNull(),
    deposit_months: integer('deposit_months'),
    deposit_amount: integer('deposit_amount'),
    available_from: integer('available_from'),
    ward_id: text('ward_id')
      .notNull()
      .references(() => wards.id),
    area_id: text('area_id')
      .notNull()
      .references(() => areas.id),
    street: text('street').notNull(),
    house_number: text('house_number'),
    hide_house_number: integer('hide_house_number', { mode: 'boolean' }).notNull().default(true),
    lat: real('lat').notNull(),
    lng: real('lng').notNull(),
    public_lat: real('public_lat').notNull(),
    public_lng: real('public_lng').notNull(),
    is_managed: integer('is_managed', { mode: 'boolean' }).notNull().default(false),
    is_demo: integer('is_demo', { mode: 'boolean' }).notNull().default(false),
    risk_score: integer('risk_score').notNull().default(0),
    published_at: integer('published_at'),
    available_confirmed_at: integer('available_confirmed_at'),
    expires_at: integer('expires_at'),
    deleted_at: integer('deleted_at'),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_listings_status_area_price').on(table.status, table.area_id, table.price_month),
    index('idx_listings_status_ward').on(table.status, table.ward_id),
    index('idx_listings_landlord').on(table.landlord_id),
    index('idx_listings_partner_status').on(table.partner_id, table.status),
  ]
);

export const listingCosts = sqliteTable('listing_costs', {
  listing_id: text('listing_id')
    .primaryKey()
    .references(() => listings.id, { onDelete: 'cascade' }),
  elec_mode: text('elec_mode', { enum: ELEC_MODES }).notNull(),
  elec_price: integer('elec_price').notNull().default(0),
  water_mode: text('water_mode', {
    enum: WATER_MODES,
  }).notNull(),
  water_price: integer('water_price').notNull().default(0),
  parking_mode: text('parking_mode', { enum: COST_MODES }).notNull().default('unknown'),
  parking_price: integer('parking_price').notNull().default(0),
  /** @deprecated Keep in DB for rollback safety; do not read or set to 1 in code. */
  parking_included: integer('parking_included', { mode: 'boolean' }).notNull().default(false),
  wifi_mode: text('wifi_mode', { enum: COST_MODES }).notNull().default('unknown'),
  wifi_price: integer('wifi_price').notNull().default(0),
  /** @deprecated Keep in DB for rollback safety; do not read or set to 1 in code. */
  wifi_included: integer('wifi_included', { mode: 'boolean' }).notNull().default(false),
  trash_mode: text('trash_mode', { enum: COST_MODES }).notNull().default('unknown'),
  trash_price: integer('trash_price').notNull().default(0),
  /** @deprecated Keep in DB for rollback safety; do not read or set to 1 in code. */
  trash_included: integer('trash_included', { mode: 'boolean' }).notNull().default(false),
  service_mode: text('service_mode', { enum: COST_MODES }).notNull().default('unknown'),
  service_price: integer('service_price'),
  other_fees_json: text('other_fees_json').notNull().default('[]'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const listingAmenities = sqliteTable(
  'listing_amenities',
  {
    listing_id: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.listing_id, table.code] })]
);

export const photos = sqliteTable(
  'photos',
  {
    id: text('id').primaryKey(),
    listing_id: text('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    r2_key_base: text('r2_key_base').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    sort: integer('sort').notNull().default(0),
    captured_at: integer('captured_at').notNull(),
    captured_at_source: text('captured_at_source', {
      enum: ['exif', 'manual', 'admin'],
    }).notNull(),
    uploaded_by: text('uploaded_by')
      .notNull()
      .references(() => users.id),
    dhash: text('dhash').notNull(),
    is_cover: integer('is_cover', { mode: 'boolean' }).notNull().default(false),
    alt: text('alt'),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_photos_listing_sort').on(table.listing_id, table.sort),
    index('idx_photos_dhash').on(table.dhash),
  ]
);

export const videos = sqliteTable('videos', {
  id: text('id').primaryKey(),
  listing_id: text('listing_id')
    .notNull()
    .references(() => listings.id, { onDelete: 'cascade' }),
  r2_key: text('r2_key').notNull(),
  duration_s: integer('duration_s').notNull(),
  size_bytes: integer('size_bytes').notNull(),
  captured_at: integer('captured_at').notNull(),
  poster_photo_id: text('poster_photo_id').references(() => photos.id),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { listings } from './listings';
import { partners } from './partners';
import { users } from './users';

export const leads = sqliteTable(
  'leads',
  {
    id: text('id').primaryKey(),
    listing_id: text('listing_id').references(() => listings.id),
    source: text('source', {
      enum: ['booking', 'zalo_click', 'call_click', 'consign_form', 'hotline_manual'],
    }).notNull(),
    tenant_name: text('tenant_name'),
    tenant_phone_e164: text('tenant_phone_e164'),
    message: text('message'),
    utm_source: text('utm_source'),
    utm_medium: text('utm_medium'),
    utm_campaign: text('utm_campaign'),
    referrer_path: text('referrer_path'),
    stage: text('stage', {
      enum: [
        'new',
        'contacted',
        'viewing_scheduled',
        'viewed',
        'deposited',
        'closed_won',
        'closed_lost',
      ],
    })
      .notNull()
      .default('new'),
    lost_reason: text('lost_reason'),
    assigned_to: text('assigned_to').references(() => users.id),
    partner_id: text('partner_id').references(() => partners.id),
    landlord_id: text('landlord_id').references(() => users.id),
    commission_amount: integer('commission_amount'),
    deleted_at: integer('deleted_at'),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_leads_partner_stage').on(table.partner_id, table.stage),
    index('idx_leads_stage_created').on(table.stage, table.created_at),
  ]
);

export const viewings = sqliteTable('viewings', {
  id: text('id').primaryKey(),
  lead_id: text('lead_id')
    .notNull()
    .references(() => leads.id, { onDelete: 'cascade' }),
  listing_id: text('listing_id')
    .notNull()
    .references(() => listings.id),
  slot_start: integer('slot_start').notNull(),
  slot_end: integer('slot_end').notNull(),
  status: text('status', {
    enum: ['requested', 'confirmed', 'done', 'no_show', 'cancelled'],
  })
    .notNull()
    .default('requested'),
  confirmed_by: text('confirmed_by').references(() => users.id),
  exact_location_sent_at: integer('exact_location_sent_at'),
  created_at: integer('created_at').notNull(),
  updated_at: integer('updated_at').notNull(),
});

export const crmEvents = sqliteTable(
  'crm_events',
  {
    id: text('id').primaryKey(),
    lead_id: text('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    actor_user_id: text('actor_user_id')
      .notNull()
      .references(() => users.id),
    type: text('type', {
      enum: ['stage_change', 'note', 'call', 'assign', 'viewing'],
    }).notNull(),
    from_stage: text('from_stage'),
    to_stage: text('to_stage'),
    note: text('note'),
    at: integer('at').notNull(),
    created_at: integer('created_at').notNull(),
    updated_at: integer('updated_at').notNull(),
  },
  (table) => [index('idx_crm_events_lead_at').on(table.lead_id, table.at)]
);

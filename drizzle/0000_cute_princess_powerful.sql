CREATE TABLE `landlord_profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`public_name` text NOT NULL,
	`zalo_phone` text,
	`call_phone` text,
	`bio` text,
	`response_rate` integer,
	`verified_level` text DEFAULT 'none' NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` integer NOT NULL,
	`ip_hash` text,
	`ua` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`phone_e164` text,
	`phone_verified_at` integer,
	`display_name` text,
	`role` text DEFAULT 'landlord' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`firebase_uid` text,
	`zalo_id` text,
	`last_login_at` integer,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_phone_e164_unique` ON `users` (`phone_e164`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_firebase_uid_unique` ON `users` (`firebase_uid`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_zalo_id_unique` ON `users` (`zalo_id`);--> statement-breakpoint
CREATE TABLE `verifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`file_key` text NOT NULL,
	`checked_by` text,
	`checked_at` integer,
	`note` text,
	`account_name_matches` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`checked_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `partners` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`display_name` text,
	`intro` text,
	`logo_key` text,
	`coverage_area_ids_json` text DEFAULT '[]' NOT NULL,
	`private_phone_e164` text,
	`private_zalo` text,
	`private_address` text,
	`private_note` text,
	`commission_rate_bp` integer,
	`commission_note` text,
	`status` text DEFAULT 'active' NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`created_by` text,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `partners_slug_unique` ON `partners` (`slug`);--> statement-breakpoint
CREATE TABLE `areas` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`centroid_lat` real NOT NULL,
	`centroid_lng` real NOT NULL,
	`seo_intro` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `areas_slug_unique` ON `areas` (`slug`);--> statement-breakpoint
CREATE TABLE `schools` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`short_name` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`area_id` text NOT NULL,
	`source_url` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `schools_slug_unique` ON `schools` (`slug`);--> statement-breakpoint
CREATE TABLE `ward_area` (
	`ward_id` text NOT NULL,
	`area_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`ward_id`, `area_id`),
	FOREIGN KEY (`ward_id`) REFERENCES `wards`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `wards` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`centroid_lat` real NOT NULL,
	`centroid_lng` real NOT NULL,
	`source_url` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wards_slug_unique` ON `wards` (`slug`);--> statement-breakpoint
CREATE TABLE `listing_amenities` (
	`listing_id` text NOT NULL,
	`code` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`listing_id`, `code`),
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `listing_costs` (
	`listing_id` text PRIMARY KEY NOT NULL,
	`elec_mode` text NOT NULL,
	`elec_price` integer DEFAULT 0 NOT NULL,
	`water_mode` text NOT NULL,
	`water_price` integer DEFAULT 0 NOT NULL,
	`parking_price` integer DEFAULT 0 NOT NULL,
	`parking_included` integer DEFAULT false NOT NULL,
	`wifi_price` integer DEFAULT 0 NOT NULL,
	`wifi_included` integer DEFAULT false NOT NULL,
	`trash_price` integer DEFAULT 0 NOT NULL,
	`trash_included` integer DEFAULT false NOT NULL,
	`service_price` integer,
	`other_fees_json` text DEFAULT '[]' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `listings` (
	`id` text PRIMARY KEY NOT NULL,
	`public_id` text NOT NULL,
	`slug` text NOT NULL,
	`owner_kind` text NOT NULL,
	`partner_id` text,
	`landlord_id` text,
	`created_by` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`type` text DEFAULT 'phong-tro' NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`area_m2` real NOT NULL,
	`max_occupants` integer DEFAULT 2 NOT NULL,
	`furniture` text DEFAULT 'basic' NOT NULL,
	`price_month` integer NOT NULL,
	`deposit_months` integer,
	`deposit_amount` integer,
	`available_from` integer,
	`ward_id` text NOT NULL,
	`area_id` text NOT NULL,
	`street` text NOT NULL,
	`house_number` text,
	`hide_house_number` integer DEFAULT true NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`public_lat` real NOT NULL,
	`public_lng` real NOT NULL,
	`is_managed` integer DEFAULT false NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	`risk_score` integer DEFAULT 0 NOT NULL,
	`published_at` integer,
	`available_confirmed_at` integer,
	`expires_at` integer,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`partner_id`) REFERENCES `partners`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`landlord_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ward_id`) REFERENCES `wards`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listings_public_id_unique` ON `listings` (`public_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `listings_slug_unique` ON `listings` (`slug`);--> statement-breakpoint
CREATE INDEX `idx_listings_status_area_price` ON `listings` (`status`,`area_id`,`price_month`);--> statement-breakpoint
CREATE INDEX `idx_listings_status_ward` ON `listings` (`status`,`ward_id`);--> statement-breakpoint
CREATE INDEX `idx_listings_landlord` ON `listings` (`landlord_id`);--> statement-breakpoint
CREATE INDEX `idx_listings_partner_status` ON `listings` (`partner_id`,`status`);--> statement-breakpoint
CREATE TABLE `photos` (
	`id` text PRIMARY KEY NOT NULL,
	`listing_id` text NOT NULL,
	`r2_key_base` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`captured_at` integer NOT NULL,
	`captured_at_source` text NOT NULL,
	`uploaded_by` text NOT NULL,
	`dhash` text NOT NULL,
	`is_cover` integer DEFAULT false NOT NULL,
	`alt` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_photos_listing_sort` ON `photos` (`listing_id`,`sort`);--> statement-breakpoint
CREATE INDEX `idx_photos_dhash` ON `photos` (`dhash`);--> statement-breakpoint
CREATE TABLE `videos` (
	`id` text PRIMARY KEY NOT NULL,
	`listing_id` text NOT NULL,
	`r2_key` text NOT NULL,
	`duration_s` integer NOT NULL,
	`size_bytes` integer NOT NULL,
	`captured_at` integer NOT NULL,
	`poster_photo_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`poster_photo_id`) REFERENCES `photos`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `crm_events` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`actor_user_id` text NOT NULL,
	`type` text NOT NULL,
	`from_stage` text,
	`to_stage` text,
	`note` text,
	`at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_crm_events_lead_at` ON `crm_events` (`lead_id`,`at`);--> statement-breakpoint
CREATE TABLE `leads` (
	`id` text PRIMARY KEY NOT NULL,
	`listing_id` text,
	`source` text NOT NULL,
	`tenant_name` text,
	`tenant_phone_e164` text,
	`message` text,
	`utm_source` text,
	`utm_medium` text,
	`utm_campaign` text,
	`referrer_path` text,
	`stage` text DEFAULT 'new' NOT NULL,
	`lost_reason` text,
	`assigned_to` text,
	`partner_id` text,
	`landlord_id` text,
	`commission_amount` integer,
	`deleted_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assigned_to`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`partner_id`) REFERENCES `partners`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`landlord_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_leads_partner_stage` ON `leads` (`partner_id`,`stage`);--> statement-breakpoint
CREATE INDEX `idx_leads_stage_created` ON `leads` (`stage`,`created_at`);--> statement-breakpoint
CREATE TABLE `viewings` (
	`id` text PRIMARY KEY NOT NULL,
	`lead_id` text NOT NULL,
	`listing_id` text NOT NULL,
	`slot_start` integer NOT NULL,
	`slot_end` integer NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`confirmed_by` text,
	`exact_location_sent_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`confirmed_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text,
	`actor_ip_hash` text,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text NOT NULL,
	`diff_json` text,
	`at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `blocklist` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`value` text NOT NULL,
	`reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `moderation_flags` (
	`id` text PRIMARY KEY NOT NULL,
	`listing_id` text NOT NULL,
	`code` text NOT NULL,
	`severity` integer NOT NULL,
	`detail` text,
	`auto` integer DEFAULT true NOT NULL,
	`resolved_by` text,
	`resolved_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resolved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`listing_id` text NOT NULL,
	`reason` text NOT NULL,
	`detail` text,
	`reporter_phone` text,
	`ip_hash` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `crosspost_log` (
	`id` text PRIMARY KEY NOT NULL,
	`listing_id` text NOT NULL,
	`channel` text NOT NULL,
	`group_name` text NOT NULL,
	`posted_by` text NOT NULL,
	`posted_at` integer NOT NULL,
	`url` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`posted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `listing_stats_daily` (
	`listing_id` text NOT NULL,
	`date` text NOT NULL,
	`views` integer DEFAULT 0 NOT NULL,
	`zalo_clicks` integer DEFAULT 0 NOT NULL,
	`call_clicks` integer DEFAULT 0 NOT NULL,
	`bookings` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`listing_id`, `date`),
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `page_index_state` (
	`path` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`real_count` integer DEFAULT 0 NOT NULL,
	`state` text DEFAULT 'noindex' NOT NULL,
	`streak_days` integer DEFAULT 0 NOT NULL,
	`override` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`reset_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);

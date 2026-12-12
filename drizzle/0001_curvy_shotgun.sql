CREATE TABLE `area_stats` (
	`area_id` text PRIMARY KEY NOT NULL,
	`listing_count` integer DEFAULT 0 NOT NULL,
	`median_price_vnd` integer,
	`histogram_json` text DEFAULT '{}' NOT NULL,
	`computed_at` integer NOT NULL,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE cascade
);

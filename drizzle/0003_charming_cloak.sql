ALTER TABLE `listing_costs` ADD `parking_mode` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE `listing_costs` ADD `wifi_mode` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE `listing_costs` ADD `trash_mode` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
ALTER TABLE `listing_costs` ADD `service_mode` text DEFAULT 'unknown' NOT NULL;--> statement-breakpoint
UPDATE `listing_costs` SET
  `parking_mode` = CASE WHEN `parking_price` > 0 THEN 'paid' ELSE 'unknown' END,
  `wifi_mode` = CASE WHEN `wifi_price` > 0 THEN 'paid' ELSE 'unknown' END,
  `trash_mode` = CASE WHEN `trash_price` > 0 THEN 'paid' ELSE 'unknown' END,
  `service_mode` = CASE WHEN `service_price` IS NOT NULL AND `service_price` > 0 THEN 'paid' ELSE 'unknown' END;
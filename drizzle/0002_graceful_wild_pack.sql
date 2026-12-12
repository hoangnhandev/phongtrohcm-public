CREATE TABLE `article_related` (
	`article_id` text NOT NULL,
	`ref_kind` text NOT NULL,
	`ref_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`article_id`, `ref_kind`, `ref_id`),
	FOREIGN KEY (`article_id`) REFERENCES `articles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_article_related_ref` ON `article_related` (`ref_kind`,`ref_id`);--> statement-breakpoint
CREATE TABLE `articles` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`excerpt` text DEFAULT '' NOT NULL,
	`body_md` text DEFAULT '' NOT NULL,
	`cover_r2_key` text,
	`cover_alt` text,
	`category` text NOT NULL,
	`area_id` text,
	`school_id` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`published_at` integer,
	`created_by` text NOT NULL,
	`seo_title` text,
	`seo_description` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`area_id`) REFERENCES `areas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `articles_slug_unique` ON `articles` (`slug`);--> statement-breakpoint
CREATE INDEX `idx_articles_status_published` ON `articles` (`status`,`published_at`);--> statement-breakpoint
CREATE INDEX `idx_articles_category` ON `articles` (`category`);--> statement-breakpoint
CREATE INDEX `idx_articles_area` ON `articles` (`area_id`);--> statement-breakpoint
CREATE INDEX `idx_articles_school` ON `articles` (`school_id`);
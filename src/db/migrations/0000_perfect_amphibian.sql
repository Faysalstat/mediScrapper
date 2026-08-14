CREATE TABLE `brand` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`source_id` varchar(64),
	`data_source` enum('kaggle_seed','medex_scrape') NOT NULL DEFAULT 'medex_scrape',
	`is_provisional` boolean NOT NULL DEFAULT false,
	`name` varchar(255) NOT NULL,
	`strength_text` varchar(150),
	`dosage_form` varchar(100),
	`pack_size` varchar(150),
	`manufacturer_id` int unsigned,
	`mrp_price` decimal(10,2),
	`unit_price` decimal(10,2),
	`otc_flag` boolean,
	`source_url` text,
	`is_active` boolean NOT NULL DEFAULT true,
	`superseded_by_brand_id` int unsigned,
	`refresh_tier` enum('standard','popular') NOT NULL DEFAULT 'standard',
	`last_synced_at` datetime,
	`next_refresh_due_at` datetime,
	`consecutive_failures` tinyint unsigned NOT NULL DEFAULT 0,
	`missing_from_listing_at` datetime,
	`missing_walk_count` tinyint unsigned NOT NULL DEFAULT 0,
	`first_seen_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `brand_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_brand_source_id` UNIQUE(`source_id`)
);
--> statement-breakpoint
CREATE TABLE `brand_fetch_queue` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`crawl_run_id` int unsigned NOT NULL,
	`brand_id` int unsigned NOT NULL,
	`status` enum('pending','in_progress','success','failed','skipped') NOT NULL DEFAULT 'pending',
	`attempts` tinyint unsigned NOT NULL DEFAULT 0,
	`last_error` text,
	`queued_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`completed_at` datetime,
	CONSTRAINT `brand_fetch_queue_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_run_brand` UNIQUE(`crawl_run_id`,`brand_id`)
);
--> statement-breakpoint
CREATE TABLE `brand_generic_component` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`brand_id` int unsigned NOT NULL,
	`generic_id` int unsigned NOT NULL,
	`strength` varchar(100),
	`sort_order` tinyint unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `brand_generic_component_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_brand_generic` UNIQUE(`brand_id`,`generic_id`)
);
--> statement-breakpoint
CREATE TABLE `crawl_run` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`run_type` enum('listing_discovery','detail_refresh_rolling','detail_refresh_manual','generic_refresh','seed_import') NOT NULL,
	`status` enum('running','paused_captcha','completed','completed_with_alert','failed','aborted') NOT NULL DEFAULT 'running',
	`triggered_by` varchar(100),
	`started_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`finished_at` datetime,
	`pages_fetched` int unsigned NOT NULL DEFAULT 0,
	`brands_discovered` int unsigned NOT NULL DEFAULT 0,
	`brands_created` int unsigned NOT NULL DEFAULT 0,
	`brands_updated` int unsigned NOT NULL DEFAULT 0,
	`brands_failed` int unsigned NOT NULL DEFAULT 0,
	`failure_rate` decimal(5,2),
	`notes` text,
	CONSTRAINT `crawl_run_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `drug_class` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`name_norm` varchar(255) GENERATED ALWAYS AS ((lower(trim(`name`)))) STORED NOT NULL,
	CONSTRAINT `drug_class_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_drug_class_name_norm` UNIQUE(`name_norm`)
);
--> statement-breakpoint
CREATE TABLE `generic` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`name_norm` varchar(255) GENERATED ALWAYS AS ((lower(trim(`name`)))) STORED NOT NULL,
	`drug_class_id` int unsigned,
	`monograph_url` text,
	`source_id` varchar(64),
	`source_url` text,
	`data_source` enum('kaggle_seed','medex_scrape') NOT NULL DEFAULT 'medex_scrape',
	`last_synced_at` datetime,
	`next_refresh_due_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `generic_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_generic_name_norm` UNIQUE(`name_norm`),
	CONSTRAINT `uq_generic_source_id` UNIQUE(`source_id`)
);
--> statement-breakpoint
CREATE TABLE `generic_fetch_queue` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`crawl_run_id` int unsigned NOT NULL,
	`generic_id` int unsigned NOT NULL,
	`status` enum('pending','in_progress','success','failed','skipped') NOT NULL DEFAULT 'pending',
	`attempts` tinyint unsigned NOT NULL DEFAULT 0,
	`last_error` text,
	`queued_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`completed_at` datetime,
	CONSTRAINT `generic_fetch_queue_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_run_generic` UNIQUE(`crawl_run_id`,`generic_id`)
);
--> statement-breakpoint
CREATE TABLE `listing_crawl_cursor` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`crawl_run_id` int unsigned NOT NULL,
	`letter` char(1) NOT NULL,
	`last_page_completed` int unsigned NOT NULL DEFAULT 0,
	`total_pages` int unsigned,
	`status` enum('pending','in_progress','done') NOT NULL DEFAULT 'pending',
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `listing_crawl_cursor_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_run_letter` UNIQUE(`crawl_run_id`,`letter`)
);
--> statement-breakpoint
CREATE TABLE `manufacturer` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`name_norm` varchar(255) GENERATED ALWAYS AS ((lower(trim(`name`)))) STORED NOT NULL,
	`priority_tier` enum('standard','high') NOT NULL DEFAULT 'standard',
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `manufacturer_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_manufacturer_name_norm` UNIQUE(`name_norm`)
);
--> statement-breakpoint
CREATE TABLE `parse_failure` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`brand_id` int unsigned,
	`brand_source_id` varchar(64),
	`crawl_run_id` int unsigned,
	`raw_snapshot_id` int unsigned,
	`field_name` varchar(100) NOT NULL,
	`error_message` text NOT NULL,
	`occurred_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `parse_failure_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `raw_snapshot` (
	`id` int unsigned AUTO_INCREMENT NOT NULL,
	`brand_id` int unsigned,
	`brand_source_id` varchar(64),
	`snapshot_type` enum('listing_page','brand_detail_page','generic_detail_page') NOT NULL,
	`storage_backend` enum('filesystem','db') NOT NULL DEFAULT 'filesystem',
	`file_path` text,
	`content` longtext,
	`content_hash` char(64) NOT NULL,
	`http_status` int,
	`crawl_run_id` int unsigned,
	`fetched_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `raw_snapshot_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `brand` ADD CONSTRAINT `brand_manufacturer_id_manufacturer_id_fk` FOREIGN KEY (`manufacturer_id`) REFERENCES `manufacturer`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brand` ADD CONSTRAINT `brand_superseded_by_brand_id_brand_id_fk` FOREIGN KEY (`superseded_by_brand_id`) REFERENCES `brand`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brand_fetch_queue` ADD CONSTRAINT `brand_fetch_queue_crawl_run_id_crawl_run_id_fk` FOREIGN KEY (`crawl_run_id`) REFERENCES `crawl_run`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brand_fetch_queue` ADD CONSTRAINT `brand_fetch_queue_brand_id_brand_id_fk` FOREIGN KEY (`brand_id`) REFERENCES `brand`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brand_generic_component` ADD CONSTRAINT `brand_generic_component_brand_id_brand_id_fk` FOREIGN KEY (`brand_id`) REFERENCES `brand`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `brand_generic_component` ADD CONSTRAINT `brand_generic_component_generic_id_generic_id_fk` FOREIGN KEY (`generic_id`) REFERENCES `generic`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generic` ADD CONSTRAINT `generic_drug_class_id_drug_class_id_fk` FOREIGN KEY (`drug_class_id`) REFERENCES `drug_class`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generic_fetch_queue` ADD CONSTRAINT `generic_fetch_queue_crawl_run_id_crawl_run_id_fk` FOREIGN KEY (`crawl_run_id`) REFERENCES `crawl_run`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `generic_fetch_queue` ADD CONSTRAINT `generic_fetch_queue_generic_id_generic_id_fk` FOREIGN KEY (`generic_id`) REFERENCES `generic`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `listing_crawl_cursor` ADD CONSTRAINT `listing_crawl_cursor_crawl_run_id_crawl_run_id_fk` FOREIGN KEY (`crawl_run_id`) REFERENCES `crawl_run`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `parse_failure` ADD CONSTRAINT `parse_failure_brand_id_brand_id_fk` FOREIGN KEY (`brand_id`) REFERENCES `brand`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `parse_failure` ADD CONSTRAINT `parse_failure_crawl_run_id_crawl_run_id_fk` FOREIGN KEY (`crawl_run_id`) REFERENCES `crawl_run`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `parse_failure` ADD CONSTRAINT `parse_failure_raw_snapshot_id_raw_snapshot_id_fk` FOREIGN KEY (`raw_snapshot_id`) REFERENCES `raw_snapshot`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `raw_snapshot` ADD CONSTRAINT `raw_snapshot_brand_id_brand_id_fk` FOREIGN KEY (`brand_id`) REFERENCES `brand`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `raw_snapshot` ADD CONSTRAINT `raw_snapshot_crawl_run_id_crawl_run_id_fk` FOREIGN KEY (`crawl_run_id`) REFERENCES `crawl_run`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_brand_next_refresh` ON `brand` (`next_refresh_due_at`);--> statement-breakpoint
CREATE INDEX `idx_brand_manufacturer` ON `brand` (`manufacturer_id`);--> statement-breakpoint
CREATE INDEX `idx_snapshot_brand_source` ON `raw_snapshot` (`brand_source_id`,`fetched_at`);
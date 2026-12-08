CREATE TABLE `campaign_library` (
	`id` text PRIMARY KEY NOT NULL,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`is_open` integer DEFAULT false NOT NULL,
	`last_opened_at` integer,
	`created_at` integer NOT NULL,
	CONSTRAINT "campaign_library_name_check" CHECK(length("campaign_library"."name") between 1 and 120)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_library_path_unique` ON `campaign_library` (`path`);--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_library_one_open_unique` ON `campaign_library` (`is_open`) WHERE "campaign_library"."is_open" = 1;
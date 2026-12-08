CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`status` text DEFAULT 'ACTIVE' NOT NULL,
	`ruleset_id` text,
	`settings_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "campaigns_status_check" CHECK("campaigns"."status" in ('ACTIVE', 'ARCHIVED')),
	CONSTRAINT "campaigns_name_check" CHECK(length("campaigns"."name") between 1 and 120)
);

CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`short_id` text NOT NULL,
	`name` text NOT NULL,
	`device_class` text,
	`status` text NOT NULL,
	`cookie_hash` text NOT NULL,
	`last_seen_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "devices_status_check" CHECK("devices"."status" in ('WAITING', 'ASSIGNED', 'REVOKED')),
	CONSTRAINT "devices_class_check" CHECK("devices"."device_class" is null or "devices"."device_class" in ('INTERACTIVE', 'PLAYER', 'DISPLAY')),
	CONSTRAINT "devices_class_matches_status_check" CHECK(("devices"."status" = 'WAITING' and "devices"."device_class" is null)
        or ("devices"."status" = 'ASSIGNED' and "devices"."device_class" is not null)
        or "devices"."status" = 'REVOKED')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_short_id_unique` ON `devices` (`short_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_cookie_hash_unique` ON `devices` (`cookie_hash`);
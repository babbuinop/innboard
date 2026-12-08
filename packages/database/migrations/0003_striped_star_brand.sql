CREATE TABLE `characters` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "characters_name_check" CHECK(length("characters"."name") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE `token_definitions` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text,
	`name` text NOT NULL,
	`glyph` text NOT NULL,
	`color` text NOT NULL,
	`character_id` text,
	`next_number` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "token_definitions_name_check" CHECK(length("token_definitions"."name") between 1 and 60),
	CONSTRAINT "token_definitions_glyph_check" CHECK(length("token_definitions"."glyph") between 1 and 12),
	CONSTRAINT "token_definitions_color_check" CHECK(length("token_definitions"."color") = 7),
	CONSTRAINT "token_definitions_next_number_check" CHECK("token_definitions"."next_number" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `token_definitions_character_id_unique` ON `token_definitions` (`character_id`);--> statement-breakpoint
CREATE TABLE `token_instances` (
	`id` text PRIMARY KEY NOT NULL,
	`definition_id` text NOT NULL,
	`map_id` text NOT NULL,
	`number` integer NOT NULL,
	`column` integer NOT NULL,
	`row` integer NOT NULL,
	`hidden` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`definition_id`) REFERENCES `token_definitions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "token_instances_position_check" CHECK("token_instances"."column" >= 0 and "token_instances"."row" >= 0 and "token_instances"."number" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `token_instances_definition_number_unique` ON `token_instances` (`definition_id`,`number`);--> statement-breakpoint
CREATE INDEX `token_instances_map_idx` ON `token_instances` (`map_id`);--> statement-breakpoint
-- Hand-edited note: SQLite ignores `PRAGMA foreign_keys` inside a transaction, and Drizzle runs each
-- migration in one, so this OFF/ON pair (and the one below) does nothing. The rebuild is safe only
-- because no table has a foreign key to `devices`. A later migration that adds one must not rebuild
-- `devices` this way: DROP TABLE would run with foreign keys enforced (cascading or failing).
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`short_id` text NOT NULL,
	`name` text NOT NULL,
	`device_class` text,
	`status` text NOT NULL,
	`cookie_hash` text NOT NULL,
	`character_id` text,
	`last_seen_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "devices_status_check" CHECK("__new_devices"."status" in ('WAITING', 'ASSIGNED', 'REVOKED')),
	CONSTRAINT "devices_class_check" CHECK("__new_devices"."device_class" is null or "__new_devices"."device_class" in ('INTERACTIVE', 'PLAYER', 'DISPLAY')),
	CONSTRAINT "devices_class_matches_status_check" CHECK(("__new_devices"."status" = 'WAITING' and "__new_devices"."device_class" is null)
        or ("__new_devices"."status" = 'ASSIGNED' and "__new_devices"."device_class" is not null)
        or "__new_devices"."status" = 'REVOKED'),
	CONSTRAINT "devices_character_is_player_check" CHECK("__new_devices"."character_id" is null
        or ("__new_devices"."status" = 'ASSIGNED' and "__new_devices"."device_class" = 'PLAYER'))
);
--> statement-breakpoint
-- Hand-edited after generation: the old `devices` table has no `character_id`, so the copy supplies NULL.
-- (Checked by src/upgrade.test.ts, which upgrades a database that already holds devices.)
INSERT INTO `__new_devices`("id", "short_id", "name", "device_class", "status", "cookie_hash", "character_id", "last_seen_at", "revoked_at", "created_at", "updated_at") SELECT "id", "short_id", "name", "device_class", "status", "cookie_hash", NULL, "last_seen_at", "revoked_at", "created_at", "updated_at" FROM `devices`;--> statement-breakpoint
DROP TABLE `devices`;--> statement-breakpoint
ALTER TABLE `__new_devices` RENAME TO `devices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `devices_short_id_unique` ON `devices` (`short_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_cookie_hash_unique` ON `devices` (`cookie_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_character_id_unique` ON `devices` (`character_id`);
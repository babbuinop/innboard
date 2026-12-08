-- Release 0.6 (ADR-030): a campaign is a folder. The installation-level content of releases 0.3 to 0.5 is
-- dropped, not moved into a campaign, and the phones' holds go with the characters they named.
-- Children first: the migrator runs this in one transaction, where foreign keys stay enforced.
UPDATE `devices` SET `character_id` = NULL;--> statement-breakpoint
DROP TABLE `screen_handouts`;--> statement-breakpoint
DROP TABLE `handout_grants`;--> statement-breakpoint
DROP TABLE `token_instances`;--> statement-breakpoint
DROP TABLE `token_definitions`;--> statement-breakpoint
DROP TABLE `map_areas`;--> statement-breakpoint
DROP TABLE `table_state`;--> statement-breakpoint
DROP TABLE `handouts`;--> statement-breakpoint
DROP TABLE `maps`;--> statement-breakpoint
DROP TABLE `dungeons`;--> statement-breakpoint
DROP TABLE `assets`;--> statement-breakpoint
DROP TABLE `characters`;--> statement-breakpoint
DROP TABLE `campaigns`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_devices` (
	`id` text PRIMARY KEY NOT NULL,
	`short_id` text NOT NULL,
	`name` text NOT NULL,
	`device_class` text,
	`status` text NOT NULL,
	`cookie_hash` text NOT NULL,
	`character_id` text,
	`label` text,
	`last_seen_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "devices_status_check" CHECK("__new_devices"."status" in ('WAITING', 'ASSIGNED', 'REVOKED')),
	CONSTRAINT "devices_class_check" CHECK("__new_devices"."device_class" is null or "__new_devices"."device_class" in ('INTERACTIVE', 'PLAYER', 'DISPLAY')),
	CONSTRAINT "devices_class_matches_status_check" CHECK(("__new_devices"."status" = 'WAITING' and "__new_devices"."device_class" is null)
        or ("__new_devices"."status" = 'ASSIGNED' and "__new_devices"."device_class" is not null)
        or "__new_devices"."status" = 'REVOKED'),
	CONSTRAINT "devices_label_check" CHECK("__new_devices"."label" is null or length("__new_devices"."label") between 1 and 40),
	CONSTRAINT "devices_character_is_player_check" CHECK("__new_devices"."character_id" is null
        or ("__new_devices"."status" = 'ASSIGNED' and "__new_devices"."device_class" = 'PLAYER'))
);
--> statement-breakpoint
INSERT INTO `__new_devices`("id", "short_id", "name", "device_class", "status", "cookie_hash", "character_id", "label", "last_seen_at", "revoked_at", "created_at", "updated_at") SELECT "id", "short_id", "name", "device_class", "status", "cookie_hash", "character_id", "label", "last_seen_at", "revoked_at", "created_at", "updated_at" FROM `devices`;--> statement-breakpoint
DROP TABLE `devices`;--> statement-breakpoint
ALTER TABLE `__new_devices` RENAME TO `devices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `devices_short_id_unique` ON `devices` (`short_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_cookie_hash_unique` ON `devices` (`cookie_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `devices_character_id_unique` ON `devices` (`character_id`);
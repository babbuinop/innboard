CREATE TABLE `assets` (
	`id` text PRIMARY KEY NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`type` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`storage_key` text NOT NULL,
	`checksum` text NOT NULL,
	`width` integer,
	`height` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "assets_size_check" CHECK("assets"."size_bytes" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `assets_storage_key_unique` ON `assets` (`storage_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `assets_checksum_unique` ON `assets` (`checksum`);--> statement-breakpoint
CREATE TABLE `dungeons` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `map_areas` (
	`id` text PRIMARY KEY NOT NULL,
	`map_id` text NOT NULL,
	`name` text NOT NULL,
	`column` integer NOT NULL,
	`row` integer NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`hidden` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "map_areas_size_check" CHECK("map_areas"."width" >= 1 and "map_areas"."height" >= 1 and "map_areas"."column" >= 0 and "map_areas"."row" >= 0),
	CONSTRAINT "map_areas_name_check" CHECK(length("map_areas"."name") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE `maps` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text,
	`dungeon_id` text NOT NULL,
	`position` integer NOT NULL,
	`name` text NOT NULL,
	`caption` text DEFAULT '' NOT NULL,
	`source` text NOT NULL,
	`background_asset_id` text,
	`player_asset_id` text,
	`drawing_ref` text,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`grid_enabled` integer NOT NULL,
	`grid_cell_size` integer NOT NULL,
	`grid_offset_x` integer NOT NULL,
	`grid_offset_y` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`dungeon_id`) REFERENCES `dungeons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`background_asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`player_asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "maps_source_check" CHECK("maps"."source" in ('IMAGE', 'DRAWING')),
	CONSTRAINT "maps_name_check" CHECK(length("maps"."name") between 1 and 80),
	CONSTRAINT "maps_caption_check" CHECK(length("maps"."caption") <= 80),
	CONSTRAINT "maps_size_check" CHECK("maps"."width" > 0 and "maps"."height" > 0),
	CONSTRAINT "maps_grid_check" CHECK("maps"."grid_cell_size" >= 8 and "maps"."grid_offset_x" >= 0 and "maps"."grid_offset_y" >= 0),
	CONSTRAINT "maps_source_fields_check" CHECK(("maps"."source" = 'IMAGE' and "maps"."background_asset_id" is not null)
        or ("maps"."source" = 'DRAWING' and "maps"."drawing_ref" is not null))
);
--> statement-breakpoint
CREATE TABLE `table_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`active_map_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`active_map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "table_state_single_row_check" CHECK("table_state"."id" = 1)
);

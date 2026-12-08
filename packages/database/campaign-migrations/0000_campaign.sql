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
CREATE TABLE `campaign` (
	`slot` integer PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "campaign_single_row_check" CHECK("campaign"."slot" = 1),
	CONSTRAINT "campaign_name_check" CHECK(length("campaign"."name") between 1 and 120)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `campaign_id_unique` ON `campaign` (`id`);--> statement-breakpoint
CREATE TABLE `characters` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "characters_name_check" CHECK(length("characters"."name") between 1 and 60)
);
--> statement-breakpoint
CREATE TABLE `dungeons` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `handout_grants` (
	`handout_id` text NOT NULL,
	`character_id` text NOT NULL,
	PRIMARY KEY(`handout_id`, `character_id`),
	FOREIGN KEY (`handout_id`) REFERENCES `handouts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `handout_grants_character_idx` ON `handout_grants` (`character_id`);--> statement-breakpoint
CREATE TABLE `handouts` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`gm_notes` text DEFAULT '' NOT NULL,
	`content_type` text NOT NULL,
	`status` text NOT NULL,
	`document_json` text,
	`asset_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`asset_id`) REFERENCES `assets`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "handouts_title_check" CHECK(length("handouts"."title") between 1 and 80),
	CONSTRAINT "handouts_description_check" CHECK(length("handouts"."description") <= 1000),
	CONSTRAINT "handouts_gm_notes_check" CHECK(length("handouts"."gm_notes") <= 1000),
	CONSTRAINT "handouts_content_type_check" CHECK("handouts"."content_type" in ('IMAGE', 'DOCUMENT')),
	CONSTRAINT "handouts_status_check" CHECK("handouts"."status" in ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
	CONSTRAINT "handouts_document_check" CHECK("handouts"."content_type" <> 'DOCUMENT' or "handouts"."document_json" is not null)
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
CREATE TABLE `screen_handouts` (
	`target` text PRIMARY KEY NOT NULL,
	`handout_id` text NOT NULL,
	FOREIGN KEY (`handout_id`) REFERENCES `handouts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `table_state` (
	`id` integer PRIMARY KEY NOT NULL,
	`active_map_id` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`active_map_id`) REFERENCES `maps`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "table_state_single_row_check" CHECK("table_state"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `token_definitions` (
	`id` text PRIMARY KEY NOT NULL,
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
CREATE INDEX `token_instances_map_idx` ON `token_instances` (`map_id`);
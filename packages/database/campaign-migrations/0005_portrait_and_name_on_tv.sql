ALTER TABLE `characters` ADD `avatar_asset_id` text REFERENCES assets(id);--> statement-breakpoint
ALTER TABLE `token_definitions` ADD `name_on_tv` integer DEFAULT false NOT NULL;
ALTER TABLE `sessions` ADD `notes` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` DROP COLUMN `description`;
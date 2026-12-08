CREATE TABLE `handout_grants` (
	`handout_id` text NOT NULL,
	`character_id` text NOT NULL,
	PRIMARY KEY(`handout_id`, `character_id`),
	FOREIGN KEY (`handout_id`) REFERENCES `handouts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `handout_grants_character_idx` ON `handout_grants` (`character_id`);
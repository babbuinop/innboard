CREATE TABLE `screen_handouts` (
	`target` text PRIMARY KEY NOT NULL,
	`handout_id` text NOT NULL,
	FOREIGN KEY (`handout_id`) REFERENCES `handouts`(`id`) ON UPDATE no action ON DELETE cascade
);

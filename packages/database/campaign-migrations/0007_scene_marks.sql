CREATE TABLE `scene_marks` (
	`script` text NOT NULL,
	`scene` text NOT NULL,
	`session_id` text NOT NULL,
	`marked_at` integer NOT NULL,
	PRIMARY KEY(`script`, `scene`),
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text,
	`description` text,
	`status` text NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`last_alive_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "sessions_status_check" CHECK("sessions"."status" in ('ACTIVE', 'COMPLETED')),
	CONSTRAINT "sessions_end_check" CHECK(("sessions"."status" = 'ACTIVE') = ("sessions"."ended_at" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_one_active_idx` ON `sessions` (`status`) WHERE "sessions"."status" = 'ACTIVE';
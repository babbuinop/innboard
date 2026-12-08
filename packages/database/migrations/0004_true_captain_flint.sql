CREATE TABLE `handouts` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text,
	`title` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`gm_notes` text DEFAULT '' NOT NULL,
	`content_type` text NOT NULL,
	`status` text NOT NULL,
	`document_json` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "handouts_title_check" CHECK(length("handouts"."title") between 1 and 80),
	CONSTRAINT "handouts_description_check" CHECK(length("handouts"."description") <= 1000),
	CONSTRAINT "handouts_gm_notes_check" CHECK(length("handouts"."gm_notes") <= 1000),
	CONSTRAINT "handouts_content_type_check" CHECK("handouts"."content_type" in ('IMAGE', 'DOCUMENT')),
	CONSTRAINT "handouts_status_check" CHECK("handouts"."status" in ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
	CONSTRAINT "handouts_document_check" CHECK("handouts"."content_type" <> 'DOCUMENT' or "handouts"."document_json" is not null)
);

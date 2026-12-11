CREATE TABLE "banned_phone_hashes" (
	"phone_hash" text PRIMARY KEY NOT NULL,
	"reason" text NOT NULL,
	"safety_case_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_hash_verdicts" (
	"sha256" text PRIMARY KEY NOT NULL,
	"verdict" text NOT NULL,
	"safety_case_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "safety_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'PENDING_REVIEW' NOT NULL,
	"media_id" uuid,
	"media_sha256" text NOT NULL,
	"media_mime_type" text NOT NULL,
	"evidence_path" text,
	"subject_user_id" uuid NOT NULL,
	"subject_snapshot_json" text NOT NULL,
	"detection_source" text NOT NULL,
	"detection_detail_json" text DEFAULT '{}' NOT NULL,
	"report_id" uuid,
	"moderation_action_id" uuid,
	"reviewed_by_user_id" uuid,
	"review_notes" text DEFAULT '' NOT NULL,
	"reviewed_at" timestamp,
	"legal_report_status" text DEFAULT 'NOT_APPLICABLE' NOT NULL,
	"legal_report_reference" text,
	"legal_reported_at" timestamp,
	"retain_until" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "post_media" ADD COLUMN "scan_status" text DEFAULT 'PENDING' NOT NULL;--> statement-breakpoint
ALTER TABLE "post_media" ADD COLUMN "scan_provider" text;--> statement-breakpoint
ALTER TABLE "post_media" ADD COLUMN "scanned_at" timestamp;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "age_confirmed_at" timestamp;--> statement-breakpoint
CREATE INDEX "idx_safety_cases_status_created" ON "safety_cases" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_safety_cases_subject" ON "safety_cases" USING btree ("subject_user_id");--> statement-breakpoint
CREATE INDEX "idx_safety_cases_media" ON "safety_cases" USING btree ("media_id");--> statement-breakpoint
CREATE INDEX "idx_post_media_sha256" ON "post_media" USING btree ("sha256");--> statement-breakpoint
UPDATE "post_media" SET "scan_status" = 'CLEARED', "scan_provider" = 'bundled-seed', "scanned_at" = now() WHERE "storage_key" LIKE 'seed-%';

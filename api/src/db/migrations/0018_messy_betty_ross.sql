ALTER TABLE "projects" ADD COLUMN "website" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "favicon" "bytea";--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "favicon_type" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "favicon_at" timestamp with time zone;
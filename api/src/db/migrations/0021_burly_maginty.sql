CREATE TABLE "wa_media" (
	"message_id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"media_id" text NOT NULL,
	"mime" text,
	"bytes" "bytea",
	"size" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wa_media" ADD CONSTRAINT "wa_media_message_id_wa_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."wa_messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_media" ADD CONSTRAINT "wa_media_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wa_media_pending_idx" ON "wa_media" USING btree ("created_at") WHERE "wa_media"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "wa_media_project_idx" ON "wa_media" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "wa_media" ADD CONSTRAINT "wa_media_status_check" CHECK ("status" IN ('pending', 'ready', 'failed'));--> statement-breakpoint
-- A ready row always holds an allowed image of at most 5 MB (the worker checks first; this keeps the table honest).
ALTER TABLE "wa_media" ADD CONSTRAINT "wa_media_ready_check" CHECK ("status" <> 'ready' OR ("bytes" IS NOT NULL AND "size" <= 5242880 AND "mime" IN ('image/jpeg', 'image/png', 'image/webp')));--> statement-breakpoint
-- R7: a client user reads its own client's photos (like wa_messages); only staff and the system role write or delete.
SELECT app_secure_tenant_table('wa_media', 'read');

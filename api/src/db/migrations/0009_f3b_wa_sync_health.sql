ALTER TYPE "public"."wa_sync_state" ADD VALUE 'declined';--> statement-breakpoint
ALTER TABLE "webhook_events" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD COLUMN "swept_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "webhook_events" ADD COLUMN "sweep_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD COLUMN "last_inbound_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_conversations" ADD COLUMN "last_outbound_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_numbers" ADD COLUMN "health" "health_state" DEFAULT 'connected' NOT NULL;--> statement-breakpoint
ALTER TABLE "wa_numbers" ADD COLUMN "health_reason" text;--> statement-breakpoint
ALTER TABLE "wa_numbers" ADD COLUMN "health_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_numbers" ADD COLUMN "sync_contacts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_numbers" ADD COLUMN "sync_history_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_numbers" ADD COLUMN "sync_attempt_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_numbers" ADD COLUMN "sync_last_chunk_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "webhook_events_unprocessed_idx" ON "webhook_events" USING btree ("received_at") WHERE "webhook_events"."processed_at" is null;--> statement-breakpoint
CREATE INDEX "wa_conversations_unreplied_idx" ON "wa_conversations" USING btree ("project_id","last_inbound_at") WHERE "wa_conversations"."last_outbound_at" is null or "wa_conversations"."last_inbound_at" > "wa_conversations"."last_outbound_at";--> statement-breakpoint
-- F3b: conversations written before this migration (demo seed data) get their inbound and outbound times from the messages.
UPDATE "wa_conversations" c SET
  "last_inbound_at" = (SELECT max(m."ts") FROM "wa_messages" m WHERE m."conversation_id" = c."id" AND m."direction" = 'in'),
  "last_outbound_at" = (SELECT max(m."ts") FROM "wa_messages" m WHERE m."conversation_id" = c."id" AND m."direction" = 'out');--> statement-breakpoint
-- Routing a webhook to its client is a cross-project read, before any project is known (withSystem(null)).
-- Same pattern as projects_list and lead_forms_key_read. SELECT only, system role only: app_user is not on it, and every
-- write after routing runs under withSystem(<projectId>), where the tenant policies apply. Only
-- modules/whatsapp/route-number.ts may use it (tests/security/wa-boundaries.test.ts).
CREATE POLICY wa_numbers_route ON wa_numbers FOR SELECT TO app_system
  USING (app_project_id() IS NULL);

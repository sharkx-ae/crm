ALTER TABLE "leads" ADD COLUMN "stage_changed_at" timestamp with time zone;--> statement-breakpoint
UPDATE "leads" SET "stage_changed_at" = moved."at" FROM (SELECT "lead_id", max("at") AS "at" FROM "lead_events" WHERE "kind" = 'stage_changed' GROUP BY "lead_id") moved WHERE moved."lead_id" = "leads"."id";--> statement-breakpoint
CREATE INDEX "leads_project_stage_order_idx" ON "leads" USING btree ("project_id","stage_id",coalesce("stage_changed_at", "created_at") desc,"id" DESC NULLS LAST) WHERE "leads"."is_test" = false;

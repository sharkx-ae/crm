CREATE TABLE "csv_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"status" text NOT NULL,
	"headers" jsonb NOT NULL,
	"mapping" jsonb,
	"rows" jsonb NOT NULL,
	"cursor" integer DEFAULT 0 NOT NULL,
	"summary" jsonb DEFAULT '{"created":0,"merged":0,"skipped":0,"already":0}'::jsonb NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "lead_forms" ADD COLUMN "origins" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "csv_imports" ADD CONSTRAINT "csv_imports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lead_forms" ADD CONSTRAINT "lead_forms_external_form_id_unique" UNIQUE("external_form_id");--> statement-breakpoint
-- Public form lookup is by key alone, before the project is known (withSystem(null)).
-- app_user is not on this policy: a signed-in user still goes through tenant_read.
CREATE POLICY lead_forms_key_read ON lead_forms FOR SELECT TO app_system
  USING (app_project_id() IS NULL);--> statement-breakpoint
SELECT app_secure_tenant_table('csv_imports', 'none');--> statement-breakpoint
-- Maintenance deletes finished imports after 7 days, and staged or running rows left for a day
-- (retryLimit is 0, so a dead worker does not resume). withSystem(null) only.
CREATE POLICY csv_imports_prune_read ON csv_imports FOR SELECT TO app_system
  USING (app_project_id() IS NULL AND (finished_at < now() - interval '7 days' OR (status = 'staged' AND created_at < now() - interval '1 day') OR (status = 'running' AND created_at < now() - interval '1 day')));--> statement-breakpoint
CREATE POLICY csv_imports_prune ON csv_imports FOR DELETE TO app_system
  USING (app_project_id() IS NULL AND (finished_at < now() - interval '7 days' OR (status = 'staged' AND created_at < now() - interval '1 day') OR (status = 'running' AND created_at < now() - interval '1 day')));
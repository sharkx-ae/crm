CREATE TABLE "wa_orphan_statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"wa_message_id" text NOT NULL,
	"status" text NOT NULL,
	"code" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_orphan_statuses_wamid_status" UNIQUE("wa_message_id","status")
);
--> statement-breakpoint
ALTER TABLE "wa_orphan_statuses" ADD CONSTRAINT "wa_orphan_statuses_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wa_orphan_statuses_project_created_idx" ON "wa_orphan_statuses" USING btree ("project_id","created_at");--> statement-breakpoint
-- A delivery receipt waiting for its message id. Clients never read it (client_access none).
SELECT app_secure_tenant_table('wa_orphan_statuses', 'none');

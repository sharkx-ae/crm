CREATE TABLE "wa_pending_names" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"phone_e164" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_pending_names_project_phone" UNIQUE("project_id","phone_e164")
);
--> statement-breakpoint
ALTER TABLE "wa_pending_names" ADD CONSTRAINT "wa_pending_names_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- A name waiting for a contact. Clients never read it (client_access none).
SELECT app_secure_tenant_table('wa_pending_names', 'none');
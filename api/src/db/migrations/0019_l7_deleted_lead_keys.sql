CREATE TABLE "deleted_lead_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"source" "source" NOT NULL,
	"external_id" text NOT NULL,
	"lead_id" uuid NOT NULL,
	"contact_id" uuid NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deleted_lead_keys_project_source_external" UNIQUE("project_id","source","external_id")
);
--> statement-breakpoint
ALTER TABLE "deleted_lead_keys" ADD CONSTRAINT "deleted_lead_keys_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- What a deleted lead leaves so a re-read source cannot bring it back. Clients never read it (client_access none).
SELECT app_secure_tenant_table('deleted_lead_keys', 'none');

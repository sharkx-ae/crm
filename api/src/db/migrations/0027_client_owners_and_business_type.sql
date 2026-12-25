ALTER TABLE "projects" ADD COLUMN "business_type" text DEFAULT 'b2c' NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_business_type_check" CHECK ("projects"."business_type" in ('b2b', 'b2c'));--> statement-breakpoint
-- R16: a client's own users work on its tasks, so their screens refresh on task changes too (their own client only).
SELECT app_secure_tenant_table('change_feed', 'read', 'project_id', $f$kind IN ('lead', 'message', 'task', 'health', 'notification')$f$);

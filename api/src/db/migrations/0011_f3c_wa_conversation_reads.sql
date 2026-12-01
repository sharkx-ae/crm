CREATE TABLE "wa_conversation_reads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_conversation_reads_conversation_user" UNIQUE("conversation_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "wa_conversation_reads" ADD CONSTRAINT "wa_conversation_reads_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversation_reads" ADD CONSTRAINT "wa_conversation_reads_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversation_reads" ADD CONSTRAINT "wa_conversation_reads_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- A client reads and writes only its own markers. Staff pass the standard policy; services still filter by the caller.
SELECT app_secure_tenant_table('wa_conversation_reads', 'write', 'project_id', 'user_id = app_user_id()');
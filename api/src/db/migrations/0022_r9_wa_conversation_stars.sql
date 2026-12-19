CREATE TABLE "wa_conversation_stars" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wa_conversation_stars_conversation_user" UNIQUE("conversation_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "wa_conversation_stars" ADD CONSTRAINT "wa_conversation_stars_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversation_stars" ADD CONSTRAINT "wa_conversation_stars_conversation_id_wa_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."wa_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_conversation_stars" ADD CONSTRAINT "wa_conversation_stars_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wa_conversation_stars_user_idx" ON "wa_conversation_stars" USING btree ("project_id","user_id");
--> statement-breakpoint
SELECT app_secure_tenant_table('wa_conversation_stars', 'write', 'project_id', 'user_id = app_user_id()');

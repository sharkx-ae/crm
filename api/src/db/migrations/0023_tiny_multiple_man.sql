ALTER TYPE "public"."message_origin" ADD VALUE 'crm';--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "status" text;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "error_code" text;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "sent_by" uuid;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD COLUMN "client_request_id" uuid;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wa_messages" ADD CONSTRAINT "wa_messages_conversation_request_unique" UNIQUE("conversation_id","client_request_id");
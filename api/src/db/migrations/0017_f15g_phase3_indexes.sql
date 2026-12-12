CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX "error_log_created_at_idx" ON "error_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "change_feed_at_idx" ON "change_feed" USING btree ("at");--> statement-breakpoint
CREATE INDEX "users_role_status_idx" ON "users" USING btree ("role","status");--> statement-breakpoint
CREATE INDEX "automation_rules_project_created_idx" ON "automation_rules" USING btree ("project_id","created_at","id");--> statement-breakpoint
CREATE INDEX "automation_rules_project_trigger_enabled_idx" ON "automation_rules" USING btree ("project_id","trigger","created_at","id") WHERE "automation_rules"."enabled" = true;--> statement-breakpoint
CREATE INDEX "contacts_name_trgm_idx" ON "contacts" USING gin ("name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "contacts_email_trgm_idx" ON "contacts" USING gin ("email" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "contacts_phone_trgm_idx" ON "contacts" USING gin ("phone_e164" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "conversion_events_project_created_idx" ON "conversion_events" USING btree ("project_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "conversion_events_pending_idx" ON "conversion_events" USING btree ("project_id","state","created_at","last_attempt_at") WHERE "conversion_events"."state" in ('pending', 'retrying');--> statement-breakpoint
CREATE INDEX "csv_imports_finished_at_idx" ON "csv_imports" USING btree ("finished_at");--> statement-breakpoint
CREATE INDEX "leads_project_stage_created_idx" ON "leads" USING btree ("project_id","stage_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "leads"."stage_id" is not null;--> statement-breakpoint
CREATE INDEX "leads_project_status_created_idx" ON "leads" USING btree ("project_id","status","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "leads"."is_test" = false;--> statement-breakpoint
CREATE INDEX "leads_project_owner_created_idx" ON "leads" USING btree ("project_id","owner_id","created_at" DESC NULLS LAST) WHERE "leads"."is_test" = false;--> statement-breakpoint
CREATE INDEX "leads_project_source_idx" ON "leads" USING btree ("project_id","source") WHERE "leads"."is_test" = false;--> statement-breakpoint
CREATE INDEX "leads_contact_open_idx" ON "leads" USING btree ("contact_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "leads"."is_test" = false and "leads"."status" <> 'not_qualified';--> statement-breakpoint
CREATE INDEX "leads_campaign_trgm_idx" ON "leads" USING gin ("campaign" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "notifications_user_created_idx" ON "notifications" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notifications_user_project_created_idx" ON "notifications" USING btree ("user_id","project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "notifications_created_at_idx" ON "notifications" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "tasks_project_lead_idx" ON "tasks" USING btree ("project_id","lead_id");--> statement-breakpoint
CREATE INDEX "tasks_project_open_due_idx" ON "tasks" USING btree ("project_id","due_at","id") WHERE "tasks"."done_at" is null;--> statement-breakpoint
CREATE INDEX "webhook_events_received_at_idx" ON "webhook_events" USING btree ("received_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "webhook_events_project_provider_received_idx" ON "webhook_events" USING btree ("project_id","provider","received_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "webhook_events_processed_at_idx" ON "webhook_events" USING btree ("processed_at") WHERE "webhook_events"."processed_at" is not null;--> statement-breakpoint
CREATE INDEX "wa_conversations_project_contact_idx" ON "wa_conversations" USING btree ("project_id","contact_id");--> statement-breakpoint
CREATE INDEX "wa_conversations_project_number_last_idx" ON "wa_conversations" USING btree ("project_id","number_id","last_message_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "wa_conversations"."last_message_at" is not null;--> statement-breakpoint
CREATE INDEX "wa_messages_conversation_ts_desc_idx" ON "wa_messages" USING btree ("conversation_id","ts" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "wa_messages_conversation_dir_ts_idx" ON "wa_messages" USING btree ("conversation_id","direction","ts");--> statement-breakpoint
CREATE INDEX "wa_messages_text_trgm_idx" ON "wa_messages" USING gin ("text" gin_trgm_ops) WHERE "wa_messages"."text" is not null;--> statement-breakpoint
CREATE INDEX "wa_numbers_project_created_idx" ON "wa_numbers" USING btree ("project_id","created_at","id");--> statement-breakpoint
CREATE INDEX "wa_numbers_sync_pending_idx" ON "wa_numbers" USING btree ("id") WHERE "wa_numbers"."sync_state" in ('none', 'syncing');--> statement-breakpoint
-- Maintenance prune under withSystem(null): tenant_delete requires project_id = app_project_id(), so add system prune policies.
CREATE POLICY notifications_prune_read ON notifications FOR SELECT TO app_system
  USING (app_project_id() IS NULL AND ((read_at IS NOT NULL AND read_at < now() - interval '90 days') OR created_at < now() - interval '180 days'));--> statement-breakpoint
CREATE POLICY notifications_prune ON notifications FOR DELETE TO app_system
  USING (app_project_id() IS NULL AND ((read_at IS NOT NULL AND read_at < now() - interval '90 days') OR created_at < now() - interval '180 days'));--> statement-breakpoint
CREATE POLICY wa_pending_names_prune_read ON wa_pending_names FOR SELECT TO app_system
  USING (app_project_id() IS NULL AND created_at < now() - interval '30 days');--> statement-breakpoint
CREATE POLICY wa_pending_names_prune ON wa_pending_names FOR DELETE TO app_system
  USING (app_project_id() IS NULL AND created_at < now() - interval '30 days');
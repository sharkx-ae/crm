-- R17: one client user can be in several client projects.
ALTER TABLE "project_members" DROP CONSTRAINT "project_members_one_project";
--> statement-breakpoint
CREATE INDEX "project_members_user_idx" ON "project_members" USING btree ("user_id");
--> statement-breakpoint

-- Every project the signed-in client belongs to. Policies call it as IN (SELECT app_client_projects()), so Postgres
-- evaluates it once per statement, not once per row.
CREATE FUNCTION app_client_projects() RETURNS SETOF uuid LANGUAGE sql STABLE AS
  $$ SELECT m.project_id FROM project_members m WHERE app_role() = 'client' AND m.user_id = app_user_id() $$;
--> statement-breakpoint

-- The generator of 0002 with one change: the client condition is "one of its projects".
CREATE OR REPLACE FUNCTION app_secure_tenant_table(
  t regclass, client_access text, key text DEFAULT 'project_id', client_filter text DEFAULT 'true'
) RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
  s text := format('(app_is_staff() OR (current_user = ''app_system'' AND %I = app_project_id()))', key);
  c text := format('(%I IN (SELECT app_client_projects()) AND (%s))', key, client_filter);
  read_cond text;
  write_cond text;
BEGIN
  IF client_access NOT IN ('none', 'read', 'write') THEN
    RAISE EXCEPTION 'client_access must be none, read or write, got %', client_access;
  END IF;
  read_cond := CASE WHEN client_access = 'none' THEN s ELSE format('%s OR %s', s, c) END;
  write_cond := CASE WHEN client_access = 'write' THEN format('%s OR %s', s, c) ELSE s END;

  INSERT INTO tenant_tables (table_name, client_access) VALUES (t::text, client_access)
    ON CONFLICT (table_name) DO UPDATE SET client_access = EXCLUDED.client_access;

  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_read ON %s', t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_insert ON %s', t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_update ON %s', t);
  EXECUTE format('DROP POLICY IF EXISTS tenant_delete ON %s', t);
  EXECUTE format('CREATE POLICY tenant_read ON %s FOR SELECT TO app_user, app_system USING (%s)', t, read_cond);
  EXECUTE format('CREATE POLICY tenant_insert ON %s FOR INSERT TO app_user, app_system WITH CHECK (%s)', t, write_cond);
  EXECUTE format('CREATE POLICY tenant_update ON %s FOR UPDATE TO app_user, app_system USING (%s) WITH CHECK (%s)', t, write_cond, write_cond);
  EXECUTE format('CREATE POLICY tenant_delete ON %s FOR DELETE TO app_user, app_system USING (%s)', t, s);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO app_user, app_system', t);
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user, app_system;
END $fn$;
--> statement-breakpoint

-- Every table a client can use, with the access and filter it already had. Tables with 'none' keep their policies
-- (they never named the client) and must not run again here: the generator grants, and integration_tokens is revoked.
SELECT app_secure_tenant_table('projects', 'read', 'id');
--> statement-breakpoint
SELECT app_secure_tenant_table('contacts', 'read');
--> statement-breakpoint
SELECT app_secure_tenant_table('leads', 'write');
--> statement-breakpoint
SELECT app_secure_tenant_table('lead_forms', 'write');
--> statement-breakpoint
SELECT app_secure_tenant_table('qualification_settings', 'read');
--> statement-breakpoint
SELECT app_secure_tenant_table('integrations', 'write');
--> statement-breakpoint
SELECT app_secure_tenant_table('wa_numbers', 'write');
--> statement-breakpoint
SELECT app_secure_tenant_table('wa_conversations', 'read');
--> statement-breakpoint
SELECT app_secure_tenant_table('wa_messages', 'read');
--> statement-breakpoint
SELECT app_secure_tenant_table('wa_media', 'read');
--> statement-breakpoint
SELECT app_secure_tenant_table('change_feed', 'read', 'project_id', $f$kind IN ('lead', 'message', 'task', 'health', 'notification')$f$);
--> statement-breakpoint
SELECT app_secure_tenant_table('notifications', 'write', 'project_id', 'user_id = app_user_id()');
--> statement-breakpoint
SELECT app_secure_tenant_table('wa_conversation_reads', 'write', 'project_id', 'user_id = app_user_id()');
--> statement-breakpoint
SELECT app_secure_tenant_table('wa_conversation_stars', 'write', 'project_id', 'user_id = app_user_id()');
--> statement-breakpoint

DROP POLICY audit_insert ON audit_log;
--> statement-breakpoint
CREATE POLICY audit_insert ON audit_log FOR INSERT TO app_user, app_system
  WITH CHECK (
    (current_user = 'app_system' AND (project_id IS NULL OR project_id = app_project_id()))
    OR (current_user = 'app_user' AND actor_id = app_user_id()
        AND (project_id IS NULL OR app_is_staff() OR project_id IN (SELECT app_client_projects())))
  );
--> statement-breakpoint
-- No CASCADE: this fails if any policy still uses the single-project function.
DROP FUNCTION app_client_project();

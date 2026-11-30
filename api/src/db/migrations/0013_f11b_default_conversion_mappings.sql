-- F11b: every existing client gets the default mapping rows (mockup values, Won and Junk cut). Additive and idempotent:
-- a row that already exists is left as it is, and Google starts empty (no conversion action id yet, so nothing is sent
-- to Google). New clients get the same rows from createProject.
INSERT INTO "conversion_mappings" ("project_id", "status", "meta_event", "google_event", "enabled")
SELECT p."id", d."status"::"lead_status", d."meta_event", NULL, d."enabled"
FROM "projects" p
CROSS JOIN (VALUES
  ('new', 'Lead', true),
  ('mql', 'Marketing qualified', true),
  ('sql', 'Sales qualified', true),
  ('not_qualified', 'Disqualified', false)
) AS d("status", "meta_event", "enabled")
ON CONFLICT ("project_id", "status") DO NOTHING;

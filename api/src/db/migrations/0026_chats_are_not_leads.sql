-- A WhatsApp chat is not a lead any more: a person marks a chat as a lead (inbox "Mark as lead"). Until now every new
-- chat opened a lead, so a client with WhatsApp connected has a Leads list full of chats nobody qualified.
--
-- This removes only the leads the system opened from a chat and nobody has touched since: source WhatsApp, still "new",
-- and with no note, no task and no event beyond the system's own "created" and "assigned" ones. A WhatsApp lead that
-- someone marked, moved, edited, noted or merged a form into is kept: a person has already treated it as a lead. The
-- contact, the conversation and every message stay, so each removed lead is simply a chat again in the inbox. Timeline,
-- unsent conversions and automation timers of a removed lead go with it (their foreign keys cascade), as for any lead
-- delete. Idempotent: a second run finds nothing left to remove.
DELETE FROM "leads" l
WHERE l."source" = 'whatsapp'
  AND l."status" = 'new'
  AND NOT EXISTS (SELECT 1 FROM "notes" n WHERE n."lead_id" = l."id")
  AND NOT EXISTS (SELECT 1 FROM "tasks" t WHERE t."lead_id" = l."id")
  AND NOT EXISTS (
    SELECT 1 FROM "lead_events" e
    WHERE e."lead_id" = l."id" AND e."kind" NOT IN ('created', 'assigned')
  );

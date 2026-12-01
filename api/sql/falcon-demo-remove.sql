-- Falcon Properties demo data: remove exactly what falcon-demo-apply.sql added (every lead id starts with demo-falcon-).
-- Other leads, chats and tasks of this client are not touched.   Run in psql:   \i falcon-demo-remove.sql
\set ON_ERROR_STOP on
begin;
set local role app_system;
select set_config('app.project_id', '', true);
do $$
declare n int;
begin
  select count(*) into n from projects where name = 'Falcon Properties';
  if n <> 1 then raise exception 'Expected exactly one client named Falcon Properties, found %.', n; end if;
  perform set_config('app.project_id', (select id::text from projects where name = 'Falcon Properties'), true);
end $$;

create temp table demo_gone on commit drop as
  select id, contact_id from leads where external_id like 'demo-falcon-%';
grant select on demo_gone to app_system;

delete from tasks where lead_id in (select id from demo_gone);
delete from lead_events where lead_id in (select id from demo_gone);
delete from leads where id in (select id from demo_gone);
-- Their conversations, messages and read marks go with the contact (cascade).
delete from contacts where id in (select contact_id from demo_gone);
-- The demo WhatsApp number, only when this client had none of its own and nothing uses it now.
delete from wa_numbers n
where n.phone_number_id like 'demo-%' and n.phone_e164 = '+971553008812'
  and not exists (select 1 from wa_conversations c where c.number_id = n.id);

select (select count(*) from leads where external_id like 'demo-falcon-%') as demo_leads_left;
commit;

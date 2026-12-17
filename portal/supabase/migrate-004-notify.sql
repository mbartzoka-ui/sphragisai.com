-- migrate-004: email alerts for new posts in the portal. A client writes:
-- email to SphragisAI. SphragisAI writes (not internal): email to the
-- project's members.
-- Safe to run more than once. Run after the portal-notify Edge Function is
-- deployed (Verify JWT off: the function checks each row itself).
--
-- How it works: after a message or file is inserted, the trigger asks pg_net
-- to POST {table, id} to portal-notify. The function re-reads the row with
-- the secret key, skips internal notes, old rows and rows already alerted,
-- claims the row through notified_at and sends the email. The trigger never
-- blocks the post.

create extension if not exists pg_net with schema extensions;

alter table public.messages add column if not exists notified_at timestamptz;
alter table public.files add column if not exists notified_at timestamptz;
alter table public.messages add column if not exists notify_error text;
alter table public.files add column if not exists notify_error text;

-- Files: a client cannot claim to be someone else (the alert names the
-- uploader and treats staff uploads differently).
create or replace function public.guard_file() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_staff() then
    new.uploaded_by := auth.uid();
    new.uploaded_by_email := public.current_email();
    new.created_at := now();
    new.notified_at := null;
    new.notify_error := null;
  end if;
  return new;
end $$;
drop trigger if exists files_guard on public.files;
create trigger files_guard before insert on public.files
  for each row execute function public.guard_file();

create or replace function public.notify_new_post() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if tg_table_name = 'messages' then
    if new.internal then
      return new;                     -- internal note: staff only
    end if;
  end if;
  perform net.http_post(
    url := 'https://vdpoylogoxldjbajiasg.supabase.co/functions/v1/portal-notify',
    body := jsonb_build_object('table', tg_table_name, 'id', new.id),
    headers := '{"content-type":"application/json"}'::jsonb);
  return new;
exception when others then
  return new;                         -- never block a client's post
end $$;

revoke execute on function public.notify_new_post() from anon, public, authenticated;

drop trigger if exists messages_notify_new_post on public.messages;
create trigger messages_notify_new_post after insert on public.messages
  for each row execute function public.notify_new_post();

drop trigger if exists files_notify_new_post on public.files;
create trigger files_notify_new_post after insert on public.files
  for each row execute function public.notify_new_post();

-- portal-notify reads with the secret key (role service_role).
grant usage on schema public to service_role;
grant select on public.messages, public.files, public.tasks, public.projects, public.staff to service_role;
grant update (notified_at, notify_error) on public.messages, public.files to service_role;

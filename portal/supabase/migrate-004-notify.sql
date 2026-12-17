-- migrate-004: email alert to staff when a client writes in the portal.
-- Safe to run more than once. Run after the portal-notify Edge Function is
-- deployed (Verify JWT off: the function checks each row itself).
--
-- How it works: after a client inserts a message or uploads a file, the
-- trigger asks pg_net to POST {table, id} to portal-notify. The function
-- re-reads the row with the secret key, skips internal notes, staff posts,
-- old rows and rows already alerted, claims the row through notified_at and
-- emails the staff address. The trigger never blocks the client's post.

create extension if not exists pg_net with schema extensions;

alter table public.messages add column if not exists notified_at timestamptz;
alter table public.files add column if not exists notified_at timestamptz;
alter table public.messages add column if not exists notify_error text;
alter table public.files add column if not exists notify_error text;

create or replace function public.notify_staff() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  if public.is_staff() then
    return new;                       -- staff posts: no email
  end if;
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

revoke execute on function public.notify_staff() from anon, public, authenticated;

drop trigger if exists messages_notify_staff on public.messages;
create trigger messages_notify_staff after insert on public.messages
  for each row execute function public.notify_staff();

drop trigger if exists files_notify_staff on public.files;
create trigger files_notify_staff after insert on public.files
  for each row execute function public.notify_staff();

-- portal-notify reads with the secret key (role service_role).
grant usage on schema public to service_role;
grant select on public.messages, public.files, public.tasks, public.projects, public.staff to service_role;
grant update (notified_at, notify_error) on public.messages, public.files to service_role;

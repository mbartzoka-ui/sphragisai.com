-- SphragisAI portal: schema and row level security for Supabase.
-- Run once in the Supabase SQL editor, then add your own email to portal.staff
-- (see the last lines of this file).
--
-- Access model
--   * staff (Maria): sees and edits everything.
--   * client: signs in with an email magic link. Sees only the projects whose
--     member list contains that email, and inside them only tasks marked
--     "client" visibility, the client channel and the project files.
--     Clients never see internal notes or time entries.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables

create table if not exists public.staff (
  email text primary key check (email = lower(email))
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  client_name text not null default '',
  description text not null default '',
  status text not null default 'active' check (status in ('active','paused','done')),
  created_at timestamptz not null default now()
);

-- Hourly rate lives apart from projects: clients can read their project's
-- row, so anything they must not see cannot be a column there.
create table if not exists public.project_rates (
  project_id uuid primary key references public.projects(id) on delete cascade,
  hourly_rate numeric(10,2) not null check (hourly_rate >= 0)
);

create table if not exists public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  email text not null check (email = lower(email) and email like '%_@_%'),
  name text not null default '',
  invited_at timestamptz not null default now(),
  primary key (project_id, email)
);

create table if not exists public.task_lists (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  position int not null default 0
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  list_id uuid references public.task_lists(id) on delete set null,
  number int not null default 0,
  title text not null check (length(title) between 1 and 300),
  description text not null default '',
  done boolean not null default false,
  visibility text not null default 'internal' check (visibility in ('internal','client')),
  assignee text not null default '',
  start_date date,
  due_date date,
  billable boolean not null default true,
  position int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- One channel per project. task_id null = the project's client channel,
-- otherwise a comment on a task. internal = note only staff can read.
-- kind 'request' = a client request (ticket) that staff can turn into a task.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete cascade,
  author_id uuid not null default auth.uid(),
  author_email text not null default lower(coalesce(auth.jwt()->>'email','')),
  author_name text not null default '',
  body text not null check (length(body) between 1 and 20000),
  kind text not null default 'message' check (kind in ('message','request')),
  request_status text check (request_status in ('open','in_progress','closed')),
  linked_task_id uuid references public.tasks(id) on delete set null,
  internal boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.time_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  user_id uuid not null default auth.uid(),
  started_at timestamptz,
  ended_at timestamptz,
  work_date date not null default current_date,
  minutes int not null default 0 check (minutes >= 0 and minutes <= 24*60),
  note text not null default '',
  billable boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  path text not null unique,
  name text not null,
  size bigint not null default 0,
  uploaded_by uuid not null default auth.uid(),
  uploaded_by_email text not null default lower(coalesce(auth.jwt()->>'email','')),
  created_at timestamptz not null default now()
);

create index if not exists tasks_project_idx on public.tasks(project_id);
create index if not exists messages_project_idx on public.messages(project_id, created_at);
create index if not exists time_project_idx on public.time_entries(project_id, work_date);
create index if not exists members_email_idx on public.project_members(email);

-- Only one running timer per user.
create unique index if not exists one_running_timer
  on public.time_entries(user_id) where started_at is not null and ended_at is null;

-- ---------------------------------------------------------------- helpers

create or replace function public.current_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt()->>'email','')) $$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where email = public.current_email())
$$;

create or replace function public.is_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_members
                 where project_id = pid and email = public.current_email())
$$;

create or replace function public.task_visible_to_client(tid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tasks t
                 where t.id = tid and t.visibility = 'client' and public.is_member(t.project_id))
$$;

-- Task numbers per project (#1, #2, ...).
create or replace function public.set_task_number() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.number is null or new.number = 0 then
    select coalesce(max(number),0)+1 into new.number from public.tasks where project_id = new.project_id;
  end if;
  return new;
end $$;
drop trigger if exists tasks_number on public.tasks;
create trigger tasks_number before insert on public.tasks
  for each row execute function public.set_task_number();

-- Clients may not forge author fields or post internal notes.
create or replace function public.guard_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    new.author_id := auth.uid();
    new.author_email := public.current_email();
    new.internal := false;
    new.linked_task_id := null;
    if new.kind = 'request' then new.request_status := 'open'; else new.request_status := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists messages_guard on public.messages;
create trigger messages_guard before insert on public.messages
  for each row execute function public.guard_message();

-- Members' emails are stored lower case.
create or replace function public.lower_member_email() returns trigger
language plpgsql as $$ begin new.email := lower(trim(new.email)); return new; end $$;
drop trigger if exists members_lower on public.project_members;
create trigger members_lower before insert or update on public.project_members
  for each row execute function public.lower_member_email();

-- ---------------------------------------------------------------- RLS

alter table public.staff enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.project_rates enable row level security;
alter table public.task_lists enable row level security;
alter table public.tasks enable row level security;
alter table public.messages enable row level security;
alter table public.time_entries enable row level security;
alter table public.files enable row level security;

drop policy if exists staff_self on public.staff;
create policy staff_self on public.staff for select to authenticated
  using (email = public.current_email());

drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated
  using (public.is_staff() or public.is_member(id));
drop policy if exists projects_write on public.projects;
create policy projects_write on public.projects for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists rates_staff on public.project_rates;
create policy rates_staff on public.project_rates for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists members_read on public.project_members;
create policy members_read on public.project_members for select to authenticated
  using (public.is_staff() or email = public.current_email());
drop policy if exists members_write on public.project_members;
create policy members_write on public.project_members for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists lists_read on public.task_lists;
create policy lists_read on public.task_lists for select to authenticated
  using (public.is_staff() or public.is_member(project_id));
drop policy if exists lists_write on public.task_lists;
create policy lists_write on public.task_lists for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists tasks_read on public.tasks;
create policy tasks_read on public.tasks for select to authenticated
  using (public.is_staff() or (visibility = 'client' and public.is_member(project_id)));
drop policy if exists tasks_write on public.tasks;
create policy tasks_write on public.tasks for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select to authenticated
  using (public.is_staff() or (
    not internal and public.is_member(project_id)
    and (task_id is null or public.task_visible_to_client(task_id))));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (public.is_staff() or (
    not internal and author_id = auth.uid() and public.is_member(project_id)
    and (task_id is null or public.task_visible_to_client(task_id))));
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages for update to authenticated
  using (public.is_staff()) with check (public.is_staff());
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages for delete to authenticated
  using (public.is_staff());

drop policy if exists time_staff on public.time_entries;
create policy time_staff on public.time_entries for all to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists files_read on public.files;
create policy files_read on public.files for select to authenticated
  using (public.is_staff() or public.is_member(project_id));
drop policy if exists files_insert on public.files;
create policy files_insert on public.files for insert to authenticated
  with check ((public.is_staff() or public.is_member(project_id))
              and uploaded_by = auth.uid()
              and split_part(path,'/',1) = project_id::text);
drop policy if exists files_delete on public.files;
create policy files_delete on public.files for delete to authenticated
  using (public.is_staff());

-- Explicit grants, so this works whether or not the project grants API
-- access to new tables automatically. Anonymous users get nothing.
grant usage on schema public to authenticated;
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.current_email(), public.is_staff(), public.is_member(uuid),
  public.task_visible_to_client(uuid) to authenticated;

-- Client invitations. Written only by the portal-invite Edge Function
-- (secret key); staff can read them to see who was invited and when.
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  email text not null check (email = lower(email) and email like '%_@_%'),
  name text not null default '',
  subject text not null default '',
  body text not null,
  token_hash text not null unique,
  invited_by text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  send_error text,          -- set when the mail provider refused the message
  resend_id text            -- the provider's id, to look up delivery
);
create index if not exists invitations_project on public.invitations(project_id);
alter table public.invitations enable row level security;
drop policy if exists invitations_staff_read on public.invitations;
create policy invitations_staff_read on public.invitations for select to authenticated
  using (public.is_staff());
revoke all on public.invitations from anon, authenticated;
grant select on public.invitations to authenticated;
-- The Edge Function uses the secret key (role service_role): it bypasses row
-- level security but still needs table privileges.
grant usage on schema public to service_role;
grant select, insert, update on public.invitations to service_role;
grant select on public.projects, public.staff to service_role;
grant select, insert, update on public.project_members to service_role;

-- Email alerts on new posts (same as migrate-004-notify.sql).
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

-- Run once in the Supabase SQL editor (after migrate-002-rates.sql). Safe to run twice.
begin;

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
alter table public.invitations add column if not exists send_error text;
alter table public.invitations add column if not exists resend_id text;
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

notify pgrst, 'reload schema';
commit;

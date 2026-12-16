-- Run once in the Supabase SQL editor on a database created before this file.
-- Moves the hourly rate out of projects, which clients can read, into a
-- staff-only table. Safe to run twice.
begin;

create table if not exists public.project_rates (
  project_id uuid primary key references public.projects(id) on delete cascade,
  hourly_rate numeric(10,2) not null check (hourly_rate >= 0)
);
alter table public.project_rates enable row level security;
drop policy if exists rates_staff on public.project_rates;
create policy rates_staff on public.project_rates for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
revoke all on public.project_rates from anon;
grant select, insert, update, delete on public.project_rates to authenticated;

do $$ begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'projects' and column_name = 'hourly_rate') then
    insert into public.project_rates (project_id, hourly_rate)
      select id, hourly_rate from public.projects where hourly_rate is not null
      on conflict (project_id) do update set hourly_rate = excluded.hourly_rate;
    alter table public.projects drop column hourly_rate;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;

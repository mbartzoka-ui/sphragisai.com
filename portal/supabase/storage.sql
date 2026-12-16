-- Private bucket for project files. Path layout: <project_id>/<random>-<filename>
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files','project-files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "portal files read" on storage.objects;
create policy "portal files read" on storage.objects for select to authenticated
  using (bucket_id = 'project-files' and (
    public.is_staff() or public.is_member(((storage.foldername(name))[1])::uuid)));

drop policy if exists "portal files upload" on storage.objects;
create policy "portal files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and (
    public.is_staff() or public.is_member(((storage.foldername(name))[1])::uuid)));

drop policy if exists "portal files delete" on storage.objects;
create policy "portal files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'project-files' and public.is_staff());

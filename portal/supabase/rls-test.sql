-- RLS check: run on a scratch Postgres after test-auth-stub.sql and schema.sql.
-- Expected: the client sees 1 project, only the "visible" task, no internal note,
-- no time; every forbidden insert or update fails or changes 0 rows.
\set ON_ERROR_STOP 0
insert into staff values ('maria@sphragisai.com');
-- as Maria
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","email":"Maria@sphragisai.com"}',false);
insert into projects(id,name,client_name) values ('11111111-1111-1111-1111-111111111111','P1','Client A'),('22222222-2222-2222-2222-222222222222','P2','Client B');
insert into project_members(project_id,email) values ('11111111-1111-1111-1111-111111111111','Client@A.gr');
insert into tasks(project_id,title,visibility) values ('11111111-1111-1111-1111-111111111111','visible','client'),('11111111-1111-1111-1111-111111111111','hidden','internal'),('22222222-2222-2222-2222-222222222222','other','client');
select number,title from tasks order by project_id, number;
insert into messages(project_id,body,internal) values ('11111111-1111-1111-1111-111111111111','internal note',true),('11111111-1111-1111-1111-111111111111','hello client',false);
insert into messages(project_id,task_id,body) select project_id,id,'comment on hidden' from tasks where title='hidden';
insert into time_entries(project_id,minutes) values ('11111111-1111-1111-1111-111111111111',90);
-- as client
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000002","email":"client@a.gr"}',false);
select 'C projects', count(*) from projects;
select 'C tasks', string_agg(title,',') from tasks;
select 'C messages', string_agg(body,',') from messages;
select 'C time', count(*) from time_entries;
select 'C is_staff', is_staff();
insert into messages(project_id,body,kind,internal,author_email) values ('11111111-1111-1111-1111-111111111111','need help','request',true,'maria@sphragisai.com');
select 'C own msg', body, internal, author_email, request_status from messages where kind='request';
insert into messages(project_id,body) values ('22222222-2222-2222-2222-222222222222','sneak');
insert into messages(project_id,task_id,body) select project_id,id,'x' from tasks where title='visible';
update tasks set title='hack';
select 'C tasks after update', string_agg(title,',') from tasks;
insert into tasks(project_id,title) values ('11111111-1111-1111-1111-111111111111','c-task');
delete from messages;
insert into project_members(project_id,email) values ('22222222-2222-2222-2222-222222222222','client@a.gr');
insert into files(project_id,path,name) values ('11111111-1111-1111-1111-111111111111','11111111-1111-1111-1111-111111111111/x','x');
insert into files(project_id,path,name) values ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222/y','y');
insert into files(project_id,path,name,uploaded_by_email) values ('11111111-1111-1111-1111-111111111111','11111111-1111-1111-1111-111111111111/z','z','maria@sphragisai.com');
select 'C file z uploader (expect client@a.gr)', uploaded_by_email from files where name='z';
-- stranger
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000003","email":"x@y.gr"}',false);
select 'S projects', count(*) from projects; select 'S msgs', count(*) from messages; select 'S files', count(*) from files;
-- back to Maria
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000001","email":"maria@sphragisai.com"}',false);
select 'M messages', count(*) from messages; select 'M members', string_agg(email,',') from project_members;
insert into time_entries(project_id,started_at) values ('11111111-1111-1111-1111-111111111111',now());
insert into time_entries(project_id,started_at) values ('11111111-1111-1111-1111-111111111111',now());

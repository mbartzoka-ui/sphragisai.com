// Data layer on Supabase. Every rule about who sees what lives in the
// database (supabase/schema.sql, row level security); this file only asks.
// supabase-js 2.120.1 (MIT), served from this site: vendor/, loaded in index.html.
const { createClient } = window.supabase;

export function supabaseStore(cfg) {
  const sb = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  });
  // Until migrate-002-rates.sql has run, project_rates does not exist: read without it.
  const withRates = async (q) => { const r = await q('*, project_rates(hourly_rate)'); return r.error ? q('*') : r; };
  const withRate = ({ project_rates: r, ...p }) => ({ ...p, hourly_rate: (Array.isArray(r) ? r[0] : r)?.hourly_rate ?? null });
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  let me = null;
  const invite = async (body) => {
    const { data, error } = await sb.functions.invoke('portal-invite', { body });
    if (!error) return data;
    let msg = /Failed to send a request/i.test(error.message) ? 'Η υπηρεσία προσκλήσεων δεν είναι ακόμη ενεργή. Δε στάλθηκε τίποτα.' : error.message;
    try { msg = (await error.context.json()).error || msg; } catch { /* keep generic message */ }
    throw new Error(msg);
  };

  return {
    demo: false,
    onAuthChange(fn) { sb.auth.onAuthStateChange(() => fn()); },

    async session() {
      const { data } = await sb.auth.getSession();
      const u = data.session?.user;
      if (!u) return (me = null);
      const staff = ok(await sb.rpc('is_staff'));
      me = { id: u.id, email: (u.email || '').toLowerCase(), name: u.user_metadata?.name || '', isStaff: !!staff };
      return me;
    },
    async signIn(email) {
      ok(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } }));
    },
    async signOut() { await sb.auth.signOut(); me = null; },

    // projects
    // The hourly rate sits in project_rates, which only staff can read.
    async listProjects() {
      return ok(await withRates((sel) => sb.from('projects').select(sel).order('created_at', { ascending: false }))).map(withRate);
    },
    async getProject(id) {
      const p = ok(await withRates((sel) => sb.from('projects').select(sel).eq('id', id).maybeSingle()));
      return p && withRate(p);
    },
    async saveProject(input) {
      const { hourly_rate, ...p } = input;
      let proj;
      if (p.id) proj = ok(await sb.from('projects').update(p).eq('id', p.id).select().single());
      else {
        proj = ok(await sb.from('projects').insert(p).select().single());
        await sb.from('task_lists').insert([
          { project_id: proj.id, name: 'Προς υλοποίηση', position: 0 },
          { project_id: proj.id, name: 'Σε εξέλιξη', position: 1 },
        ]);
      }
      if (hourly_rate === undefined) return proj;
      if (hourly_rate === null) ok(await sb.from('project_rates').delete().eq('project_id', proj.id));
      else ok(await sb.from('project_rates').upsert({ project_id: proj.id, hourly_rate }));
      return { ...proj, hourly_rate };
    },
    async deleteProject(id) { ok(await sb.from('projects').delete().eq('id', id)); },

    // members
    async listMembers(pid) { return ok(await sb.from('project_members').select('*').eq('project_id', pid).order('invited_at')); },
    async addMember(pid, email, name) { ok(await sb.from('project_members').insert({ project_id: pid, email: email.toLowerCase().trim(), name })); },
    async removeMember(pid, email) { ok(await sb.from('project_members').delete().eq('project_id', pid).eq('email', email)); },

    // invitations: sent and accepted through the portal-invite Edge Function
    async listInvites(pid) { return ok(await sb.from('invitations').select('id,email,name,subject,body,sent_at,expires_at,accepted_at,revoked_at,send_error').eq('project_id', pid).order('sent_at', { ascending: false })); },
    async sendInvite(inv) { return invite({ action: 'send', ...inv }); },
    async resendInvite(id) { return invite({ action: 'resend', id }); },
    async revokeInvite(id) { return invite({ action: 'revoke', id }); },
    async inviteStatus(id) { return invite({ action: 'status', id }); },
    async peekInvite(token) { return invite({ action: 'peek', token }); },
    async acceptInvite(token) {
      const r = await invite({ action: 'accept', token });
      if (r.token_hash) ok(await sb.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' }));
      return r;
    },

    // lists and tasks
    async listLists(pid) { return ok(await sb.from('task_lists').select('*').eq('project_id', pid).order('position')); },
    async saveList(l) {
      if (l.id) return ok(await sb.from('task_lists').update(l).eq('id', l.id).select().single());
      return ok(await sb.from('task_lists').insert(l).select().single());
    },
    async deleteList(id) { ok(await sb.from('task_lists').delete().eq('id', id)); },
    async listTasks(pid) { return ok(await sb.from('tasks').select('*').eq('project_id', pid).order('position').order('number')); },
    async listOpenTasks() { return ok(await sb.from('tasks').select('*, projects(name)').eq('done', false).order('due_date', { nullsFirst: false })); },
    async getTask(id) { return ok(await sb.from('tasks').select('*').eq('id', id).maybeSingle()); },
    async saveTask(t) {
      if (t.id) return ok(await sb.from('tasks').update(t).eq('id', t.id).select().single());
      return ok(await sb.from('tasks').insert(t).select().single());
    },
    async deleteTask(id) { ok(await sb.from('tasks').delete().eq('id', id)); },

    // messages (client channel, task comments, requests)
    async listMessages(pid, taskId) {
      let q = sb.from('messages').select('*').eq('project_id', pid).order('created_at');
      q = taskId ? q.eq('task_id', taskId) : q.is('task_id', null);
      return ok(await q);
    },
    async recentMessages(limit = 8) { return ok(await sb.from('messages').select('*, projects(name)').order('created_at', { ascending: false }).limit(limit)); },
    async openRequests() { return ok(await sb.from('messages').select('*, projects(name)').eq('kind', 'request').neq('request_status', 'closed').order('created_at')); },
    async postMessage(m) { return ok(await sb.from('messages').insert({ ...m, author_name: me?.name || '' }).select().single()); },
    async updateMessage(id, patch) { ok(await sb.from('messages').update(patch).eq('id', id)); },

    // time
    async listTime({ pid, from, to } = {}) {
      // finished timer runs and manual entries; a running timer is not listed
      let q = sb.from('time_entries').select('*, projects(name), tasks(number,title)')
        .or('ended_at.not.is.null,started_at.is.null')
        .order('work_date', { ascending: false }).order('created_at', { ascending: false });
      if (pid) q = q.eq('project_id', pid);
      if (from) q = q.gte('work_date', from);
      if (to) q = q.lte('work_date', to);
      return ok(await q);
    },
    async addTime(e) { return ok(await sb.from('time_entries').insert(e).select().single()); },
    async deleteTime(id) { ok(await sb.from('time_entries').delete().eq('id', id)); },
    async runningTimer() {
      const r = ok(await sb.from('time_entries').select('*, projects(name), tasks(number,title)').not('started_at', 'is', null).is('ended_at', null).eq('user_id', me.id).maybeSingle());
      return r;
    },
    async startTimer(pid, taskId, billable = true) {
      const cur = await this.runningTimer();
      if (cur) await this.stopTimer();
      return ok(await sb.from('time_entries').insert({ project_id: pid, task_id: taskId || null, started_at: new Date().toISOString(), billable }).select().single());
    },
    async stopTimer() {
      const cur = await this.runningTimer();
      if (!cur) return null;
      const end = new Date();
      const minutes = Math.max(1, Math.round((end - new Date(cur.started_at)) / 60000));
      return ok(await sb.from('time_entries').update({ ended_at: end.toISOString(), minutes: Math.min(minutes, 1440) }).eq('id', cur.id).select().single());
    },

    // files
    async listFiles(pid) { return ok(await sb.from('files').select('*').eq('project_id', pid).order('created_at', { ascending: false })); },
    async uploadFile(pid, file) {
      const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-120);
      const path = `${pid}/${crypto.randomUUID()}-${safe}`;
      ok(await sb.storage.from('project-files').upload(path, file, { contentType: file.type || 'application/octet-stream' }));
      return ok(await sb.from('files').insert({ project_id: pid, path, name: file.name, size: file.size }).select().single());
    },
    async fileUrl(f) {
      const { data, error } = await sb.storage.from('project-files').createSignedUrl(f.path, 300, { download: f.name });
      if (error) throw new Error(error.message);
      return data.signedUrl;
    },
    async deleteFile(f) {
      ok(await sb.storage.from('project-files').remove([f.path]));
      ok(await sb.from('files').delete().eq('id', f.id));
    },
  };
}

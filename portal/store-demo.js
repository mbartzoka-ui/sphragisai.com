// Demo data layer: same interface as store-supabase.js, kept in this browser's
// localStorage, with synthetic data. Used when config.js has no Supabase keys.
// The "client" view applies the same visibility rules as the database policies.

const KEY = 'sx-portal-demo-v1';
const ROLE = 'sx-portal-demo-role';
const STAFF = { id: 'u-staff', email: 'maria@sphragisai.com', name: 'Μαρία Μπαρτζώκα', isStaff: true };
const CLIENT = { id: 'u-client', email: 'pelatis@example.gr', name: 'Γιώργος Παπαδόπουλος', isStaff: false };

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2));
const iso = (d) => d.toISOString();
const day = (offset) => { const d = new Date(); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
const ago = (h) => iso(new Date(Date.now() - h * 3600e3));

function seed() {
  const p1 = uid(), p2 = uid(), p3 = uid();
  const l = (pid, name, position) => ({ id: uid(), project_id: pid, name, position });
  const lists = [l(p1, 'Προς υλοποίηση', 0), l(p1, 'Σε εξέλιξη', 1), l(p2, 'Προς υλοποίηση', 0), l(p2, 'Σε εξέλιξη', 1), l(p3, 'Εργασίες', 0)];
  let n = { [p1]: 0, [p2]: 0, [p3]: 0 };
  const t = (pid, li, title, o = {}) => ({ id: uid(), project_id: pid, list_id: lists[li].id, number: ++n[pid], title, description: '', done: false,
    visibility: 'internal', assignee: STAFF.name, start_date: null, due_date: null, billable: true, position: n[pid], created_at: ago(200), completed_at: null, ...o });
  const tasks = [
    t(p1, 0, 'Πολιτική AI και πεδίο εφαρμογής (6.2, 5.2)', { visibility: 'client', due_date: day(-2), description: 'Σχέδιο πολιτικής AI για έγκριση από τη διοίκηση.' }),
    t(p1, 1, 'Μητρώο συστημάτων AI του οργανισμού', { visibility: 'client', due_date: day(3) }),
    t(p1, 1, 'Αξιολόγηση κινδύνων AI (6.1.2)', { due_date: day(9) }),
    t(p1, 0, 'Statement of Applicability, Παράρτημα Α', { due_date: day(20) }),
    t(p1, 0, 'Εσωτερική σημείωση: ετοιμότητα για στάδιο 1', { billable: false }),
    t(p2, 2, 'Έλεγχος prompt injection στο chatbot', { visibility: 'client', due_date: day(1) }),
    t(p2, 3, 'Αναφορά ευρημάτων και προτάσεις', { visibility: 'client', due_date: day(6) }),
    t(p3, 4, 'Εκπαίδευση προσωπικού: ασφαλής χρήση AI', { visibility: 'client', done: true, completed_at: ago(30) }),
  ];
  const projects = [
    { id: p1, name: 'Εφαρμογή ISO/IEC 42001', client_name: 'Πελάτης Α (δοκιμαστικός)', description: 'Σύστημα διαχείρισης AI έως την πιστοποίηση.', status: 'active', hourly_rate: 70, created_at: ago(400) },
    { id: p2, name: 'AI Threat Check: chatbot e-shop', client_name: 'Πελάτης Β (δοκιμαστικός)', description: '', status: 'active', hourly_rate: 60, created_at: ago(300) },
    { id: p3, name: 'Εκπαίδευση ομάδας', client_name: 'Πελάτης Γ (δοκιμαστικός)', description: '', status: 'done', hourly_rate: 50, created_at: ago(900) },
  ];
  const members = [{ project_id: p1, email: CLIENT.email, name: CLIENT.name, invited_at: ago(390) }];
  const m = (pid, who, body, o = {}) => ({ id: uid(), project_id: pid, task_id: null, author_id: who.id, author_email: who.email, author_name: who.name,
    body, kind: 'message', request_status: null, linked_task_id: null, internal: false, created_at: ago(o.h || 1), ...o });
  const messages = [
    m(p1, STAFF, 'Καλημέρα. Ανέβασα το σχέδιο της πολιτικής AI στα Αρχεία. Περιμένω σχόλια έως την Παρασκευή.', { h: 50 }),
    m(p1, CLIENT, 'Ευχαριστούμε. Θα το δει η διοίκηση την Πέμπτη.', { h: 30 }),
    m(p1, CLIENT, 'Χρειαζόμαστε και μια σύντομη παρουσίαση για το ΔΣ. Γίνεται έως το τέλος του μήνα;', { h: 5, kind: 'request', request_status: 'open' }),
    m(p1, STAFF, 'Ο πελάτης ζήτησε παρουσίαση, να μπει στην προσφορά ως επιπλέον.', { h: 4, internal: true }),
    m(p1, STAFF, 'Ενημέρωσα το μητρώο με τα 3 νέα συστήματα.', { h: 20, task_id: tasks[1].id }),
  ];
  const te = (pid, ti, mins, d, note, billable = true) => ({ id: uid(), project_id: pid, task_id: ti === null ? null : tasks[ti].id, user_id: STAFF.id,
    started_at: null, ended_at: null, work_date: day(d), minutes: mins, note, billable, created_at: ago(-d * 24) });
  const time = [
    te(p1, 0, 120, -1, 'Σχέδιο πολιτικής'), te(p1, 1, 95, -2, 'Συνέντευξη με IT'), te(p1, 2, 60, 0, 'Μεθοδολογία κινδύνων'),
    te(p1, null, 45, -3, 'Συνάντηση έναρξης'), te(p1, 4, 30, -4, 'Εσωτερική οργάνωση', false),
    te(p2, 5, 150, -1, 'Δοκιμές prompt injection'), te(p2, 6, 40, 0, 'Γράψιμο αναφοράς'), te(p3, 7, 180, -20, 'Εκπαίδευση'),
  ];
  const files = [{ id: uid(), project_id: p1, path: 'demo', name: 'Πολιτική_AI_σχέδιο_v1.docx', size: 48213, uploaded_by: STAFF.id, uploaded_by_email: STAFF.email, created_at: ago(50) }];
  return { projects, members, lists, tasks, messages, time, files };
}

export function demoStore() {
  let db = JSON.parse(localStorage.getItem(KEY) || 'null') || seed();
  const save = () => localStorage.setItem(KEY, JSON.stringify(db));
  save();
  const me = () => (localStorage.getItem(ROLE) === 'client' ? CLIENT : STAFF);
  const staff = () => me().isStaff;
  const member = (pid) => db.members.some((x) => x.project_id === pid && x.email === me().email);
  const canProject = (pid) => staff() || member(pid);
  const taskVisible = (t) => staff() || (t.visibility === 'client' && member(t.project_id));
  const msgVisible = (m) => staff() || (!m.internal && member(m.project_id) && (!m.task_id || taskVisible(db.tasks.find((t) => t.id === m.task_id) || {})));
  const deny = () => { throw new Error('Δεν επιτρέπεται.'); };
  const needStaff = () => { if (!staff()) deny(); };
  const pname = (pid) => ({ name: db.projects.find((p) => p.id === pid)?.name || '' });
  const tinfo = (tid) => { const t = db.tasks.find((x) => x.id === tid); return t ? { number: t.number, title: t.title } : null; };
  const clone = (x) => JSON.parse(JSON.stringify(x));

  return {
    demo: true,
    role: () => (staff() ? 'staff' : 'client'),
    setRole(r) { localStorage.setItem(ROLE, r); },
    reset() { localStorage.removeItem(KEY); db = seed(); save(); },
    onAuthChange() {},
    async session() { return clone(me()); },
    async signIn() {},
    async signOut() {},

    async listProjects() { return clone(db.projects.filter((p) => canProject(p.id)).sort((a, b) => b.created_at.localeCompare(a.created_at))); },
    async getProject(id) { const p = db.projects.find((x) => x.id === id); return p && canProject(id) ? clone(p) : null; },
    async saveProject(p) {
      needStaff();
      if (p.id) { Object.assign(db.projects.find((x) => x.id === p.id), p); save(); return clone(p); }
      const np = { id: uid(), description: '', status: 'active', hourly_rate: null, created_at: iso(new Date()), ...p };
      db.projects.push(np);
      db.lists.push({ id: uid(), project_id: np.id, name: 'Προς υλοποίηση', position: 0 }, { id: uid(), project_id: np.id, name: 'Σε εξέλιξη', position: 1 });
      save(); return clone(np);
    },
    async deleteProject(id) { needStaff(); for (const k of ['members', 'lists', 'tasks', 'messages', 'time', 'files']) db[k] = db[k].filter((x) => x.project_id !== id); db.projects = db.projects.filter((p) => p.id !== id); save(); },

    async listMembers(pid) { return clone(db.members.filter((m) => m.project_id === pid && (staff() || m.email === me().email))); },
    async addMember(pid, email, name) {
      needStaff(); email = email.toLowerCase().trim();
      if (db.members.some((m) => m.project_id === pid && m.email === email)) throw new Error('Υπάρχει ήδη.');
      db.members.push({ project_id: pid, email, name, invited_at: iso(new Date()) }); save();
    },
    async removeMember(pid, email) { needStaff(); db.members = db.members.filter((m) => !(m.project_id === pid && m.email === email)); save(); },

    // invitations: in the demo nothing is emailed; the link is shown instead
    async listInvites(pid) { needStaff(); return clone((db.invites || []).filter((i) => i.project_id === pid).map(({ token, ...i }) => i)); },
    async sendInvite({ project_id, email, name, subject, body }) {
      needStaff(); email = email.toLowerCase().trim(); db.invites ||= [];
      db.invites.forEach((i) => { if (i.project_id === project_id && i.email === email && !i.accepted_at) i.revoked_at ||= iso(new Date()); });
      const token = uid() + uid();
      db.invites.unshift({ id: uid(), token, project_id, email, name, subject, body, sent_at: iso(new Date()), expires_at: iso(new Date(Date.now() + 14 * 864e5)), accepted_at: null, revoked_at: null });
      save(); return { sent: email, demo_link: location.pathname + '#/invite/' + token };
    },
    async resendInvite(id) { needStaff(); const i = db.invites.find((x) => x.id === id); i.token = uid() + uid(); i.revoked_at = null; i.sent_at = iso(new Date()); save(); return { sent: i.email, demo_link: location.pathname + '#/invite/' + i.token }; },
    async inviteStatus() { return { status: 'delivered' }; },
    async revokeInvite(id) { needStaff(); const i = db.invites.find((x) => x.id === id); if (!i.accepted_at) i.revoked_at = iso(new Date()); save(); },
    async peekInvite(token) {
      const i = (db.invites || []).find((x) => x.token === token); if (!i) throw new Error('Η πρόσκληση δε βρέθηκε.');
      const state = i.revoked_at ? 'revoked' : i.accepted_at ? 'accepted' : 'pending';
      return { state, project: pname(i.project_id)?.name || '', name: i.name, email: i.email, expires_at: i.expires_at };
    },
    async acceptInvite(token) {
      const i = (db.invites || []).find((x) => x.token === token); if (!i || i.revoked_at) throw new Error('Η πρόσκληση ακυρώθηκε.');
      if (!i.accepted_at) { i.accepted_at = iso(new Date()); if (!db.members.some((m) => m.project_id === i.project_id && m.email === i.email)) db.members.push({ project_id: i.project_id, email: i.email, name: i.name, invited_at: iso(new Date()) }); save(); }
      return { accepted: true, email: i.email, project_id: i.project_id };
    },

    async listLists(pid) { return canProject(pid) ? clone(db.lists.filter((l) => l.project_id === pid).sort((a, b) => a.position - b.position)) : []; },
    async saveList(l) { needStaff(); if (l.id) Object.assign(db.lists.find((x) => x.id === l.id), l); else db.lists.push((l = { id: uid(), ...l })); save(); return clone(l); },
    async deleteList(id) { needStaff(); db.lists = db.lists.filter((l) => l.id !== id); db.tasks.forEach((t) => { if (t.list_id === id) t.list_id = null; }); save(); },
    async listTasks(pid) { return clone(db.tasks.filter((t) => t.project_id === pid && taskVisible(t)).sort((a, b) => a.position - b.position || a.number - b.number)); },
    async listOpenTasks() { return clone(db.tasks.filter((t) => !t.done && taskVisible(t)).map((t) => ({ ...t, projects: pname(t.project_id) }))); },
    async getTask(id) { const t = db.tasks.find((x) => x.id === id); return t && taskVisible(t) ? clone(t) : null; },
    async saveTask(t) {
      needStaff();
      if (t.id) { Object.assign(db.tasks.find((x) => x.id === t.id), t); save(); return clone(db.tasks.find((x) => x.id === t.id)); }
      const number = Math.max(0, ...db.tasks.filter((x) => x.project_id === t.project_id).map((x) => x.number)) + 1;
      const nt = { id: uid(), number, description: '', done: false, visibility: 'internal', assignee: STAFF.name, start_date: null, due_date: null, billable: true, position: number, created_at: iso(new Date()), completed_at: null, ...t };
      db.tasks.push(nt); save(); return clone(nt);
    },
    async deleteTask(id) { needStaff(); db.tasks = db.tasks.filter((t) => t.id !== id); db.messages = db.messages.filter((m) => m.task_id !== id); save(); },

    async listMessages(pid, taskId) { return clone(db.messages.filter((m) => m.project_id === pid && (m.task_id || null) === (taskId || null) && msgVisible(m)).sort((a, b) => a.created_at.localeCompare(b.created_at))); },
    async recentMessages(limit = 8) { return clone(db.messages.filter(msgVisible).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map((m) => ({ ...m, projects: pname(m.project_id) }))); },
    async openRequests() { return clone(db.messages.filter((m) => m.kind === 'request' && m.request_status !== 'closed' && msgVisible(m)).map((m) => ({ ...m, projects: pname(m.project_id) }))); },
    async postMessage(m) {
      const who = me();
      if (!canProject(m.project_id)) deny();
      if (!who.isStaff) {
        if (m.task_id && !taskVisible(db.tasks.find((t) => t.id === m.task_id) || {})) deny();
        m = { ...m, internal: false, linked_task_id: null };
      }
      const nm = { id: uid(), task_id: null, kind: 'message', internal: false, linked_task_id: null, ...m,
        request_status: m.kind === 'request' ? 'open' : null, author_id: who.id, author_email: who.email, author_name: who.name, created_at: iso(new Date()) };
      db.messages.push(nm); save(); return clone(nm);
    },
    async updateMessage(id, patch) { needStaff(); Object.assign(db.messages.find((m) => m.id === id), patch); save(); },

    async listTime({ pid, from, to } = {}) {
      needStaff();
      return clone(db.time.filter((e) => !(e.started_at && !e.ended_at) && (!pid || e.project_id === pid) && (!from || e.work_date >= from) && (!to || e.work_date <= to))
        .sort((a, b) => b.work_date.localeCompare(a.work_date) || b.created_at.localeCompare(a.created_at))
        .map((e) => ({ ...e, projects: pname(e.project_id), tasks: tinfo(e.task_id) })));
    },
    async addTime(e) { needStaff(); const ne = { id: uid(), user_id: STAFF.id, started_at: null, ended_at: null, note: '', billable: true, created_at: iso(new Date()), task_id: null, ...e }; db.time.push(ne); save(); return clone(ne); },
    async deleteTime(id) { needStaff(); db.time = db.time.filter((e) => e.id !== id); save(); },
    async runningTimer() {
      if (!staff()) return null;
      const r = db.time.find((e) => e.started_at && !e.ended_at);
      return r ? clone({ ...r, projects: pname(r.project_id), tasks: tinfo(r.task_id) }) : null;
    },
    async startTimer(pid, taskId, billable = true) {
      needStaff(); await this.stopTimer();
      const e = { id: uid(), project_id: pid, task_id: taskId || null, user_id: STAFF.id, started_at: iso(new Date()), ended_at: null, work_date: day(0), minutes: 0, note: '', billable, created_at: iso(new Date()) };
      db.time.push(e); save(); return clone(e);
    },
    async stopTimer() {
      const r = db.time.find((e) => e.started_at && !e.ended_at);
      if (!r) return null;
      r.ended_at = iso(new Date());
      r.minutes = Math.min(1440, Math.max(1, Math.round((new Date(r.ended_at) - new Date(r.started_at)) / 60000)));
      save(); return clone(r);
    },

    async listFiles(pid) { return canProject(pid) ? clone(db.files.filter((f) => f.project_id === pid)) : []; },
    async uploadFile(pid, file) {
      if (!canProject(pid)) deny();
      const f = { id: uid(), project_id: pid, path: 'demo', name: file.name, size: file.size, uploaded_by: me().id, uploaded_by_email: me().email, created_at: iso(new Date()) };
      db.files.unshift(f); save(); return clone(f);
    },
    async fileUrl() { return null; },
    async deleteFile(f) { needStaff(); db.files = db.files.filter((x) => x.id !== f.id); save(); },
  };
}

// SphragisAI portal MCP server (Cloudflare Worker).
//
// Lets Claude work in the client portal on Maria's behalf: projects, tasks,
// time, client requests and the project channel.
//
// Safety model
//  * The worker signs in to Supabase as its own staff account
//    (AGENT_EMAIL / AGENT_PASSWORD), never with the service key, so every
//    change goes through the same row level security and shows who made it.
//  * Anything a client would see (a message in the client channel, a task
//    made visible to the client, inviting a client) needs confirm: true,
//    which Claude may only send after Maria has approved that exact action.
//  * No delete tools. Deleting stays in the portal UI.
//  * The MCP endpoint is /mcp/<MCP_PATH_TOKEN>; any other path is 404.

const CLIENT_VISIBLE_NOTE =
  'Δεν έγινε τίποτα. Αυτή η ενέργεια φτάνει στον πελάτη. Δείξε στη Μαρία ακριβώς τι θα γίνει, ' +
  'και μόνο αν το εγκρίνει ρητά κάλεσε ξανά το εργαλείο με confirm: true.';

// ------------------------------------------------------------ Supabase access

let cachedToken = null; // { access, exp }

async function token(env) {
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.access;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ email: env.AGENT_EMAIL, password: env.AGENT_PASSWORD }),
  });
  if (!r.ok) throw new Error(`Η σύνδεση του λογαριασμού του agent στο Supabase απέτυχε (${r.status}).`);
  const j = await r.json();
  cachedToken = { access: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cachedToken.access;
}

async function db(env, method, path, body, prefer) {
  const headers = {
    apikey: env.SUPABASE_PUBLISHABLE_KEY,
    authorization: `Bearer ${await token(env)}`,
    'content-type': 'application/json',
  };
  if (prefer) headers.prefer = prefer;
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
const get = (env, path) => db(env, 'GET', path);
const rateOf = (p) => { const r = p.project_rates; return (Array.isArray(r) ? r[0] : r)?.hourly_rate ?? null; };
const insert = async (env, table, row) => (await db(env, 'POST', table, row, 'return=representation'))[0];
const patch = async (env, table, filter, row) => (await db(env, 'PATCH', `${table}?${filter}`, row, 'return=representation'))[0];
const q = encodeURIComponent;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findProject(env, ref) {
  if (!ref) throw new Error('Λείπει το έργο (project).');
  if (UUID.test(ref)) {
    const [p] = await get(env, `projects?id=eq.${ref}&select=*`);
    if (!p) throw new Error('Δε βρέθηκε έργο με αυτό το id.');
    return p;
  }
  const term = q(String(ref).replace(/[(),*%]/g, ' ').trim());
  const rows = await get(env, `projects?or=(name.ilike.*${term}*,client_name.ilike.*${term}*)&select=*`);
  if (rows.length === 1) return rows[0];
  if (!rows.length) throw new Error(`Δε βρέθηκε έργο για «${ref}».`);
  throw new Error(`Ταιριάζουν ${rows.length} έργα: ${rows.map((p) => `${p.name} (${p.id})`).join('; ')}. Δώσε το id.`);
}

async function findTask(env, project, ref) {
  if (ref === undefined || ref === null || ref === '') return null;
  if (UUID.test(String(ref))) {
    const [t] = await get(env, `tasks?id=eq.${ref}&select=*`);
    if (!t) throw new Error('Δε βρέθηκε task με αυτό το id.');
    return t;
  }
  const num = String(ref).replace(/^#/, '');
  if (!project) throw new Error('Για task με αριθμό (#3) χρειάζεται και το έργο.');
  const [t] = await get(env, `tasks?project_id=eq.${project.id}&number=eq.${q(num)}&select=*`);
  if (!t) throw new Error(`Δε βρέθηκε το task #${num} στο έργο «${project.name}».`);
  return t;
}

async function findList(env, project, name) {
  const lists = await get(env, `task_lists?project_id=eq.${project.id}&order=position&select=*`);
  if (!name) return lists[0] || null;
  const l = lists.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
  if (l) return l;
  return insert(env, 'task_lists', { project_id: project.id, name: String(name).slice(0, 120), position: lists.length });
}

function parseMinutes(v) {
  if (typeof v === 'number') return Math.round(v);
  const s = String(v || '').trim().toLowerCase().replace(',', '.');
  if (/^\d+:\d{1,2}$/.test(s)) { const [h, m] = s.split(':').map(Number); return h * 60 + m; }
  if (/^\d+(\.\d+)?\s*(m|min|λ|λεπτά)$/.test(s)) return Math.round(parseFloat(s));
  if (/^\d+(\.\d+)?\s*(h|ώρες|ωρες)?$/.test(s)) return Math.round(parseFloat(s) * 60);
  throw new Error(`Δεν καταλαβαίνω τη διάρκεια «${v}». Π.χ. 90, "1:30", "1.5h".`);
}
const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const today = () => new Date().toISOString().slice(0, 10);

// ------------------------------------------------------------ tools

const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const PROJECT = str('Έργο: id ή μέρος του ονόματος του έργου ή του πελάτη.');
const CONFIRM = bool('Μόνο true αφού η Μαρία ενέκρινε ρητά αυτή τη συγκεκριμένη ενέργεια.');

const TOOLS = [
  {
    name: 'list_projects',
    description: 'Λίστα έργων του portal με πελάτη, κατάσταση, ανοιχτά tasks και πελάτες με πρόσβαση.',
    inputSchema: S({ status: { type: 'string', enum: ['active', 'paused', 'done', 'all'], description: 'Προεπιλογή: active' } }),
    annotations: { readOnlyHint: true },
    async run(env, a) {
      const st = a.status && a.status !== 'all' ? `&status=eq.${a.status}` : a.status === 'all' ? '' : '&status=eq.active';
      const ps = await get(env, `projects?select=id,name,client_name,status,project_rates(hourly_rate),tasks(done),project_members(email)&order=created_at.desc${st}`);
      return ps.map((p) => ({ id: p.id, name: p.name, client: p.client_name, status: p.status, hourly_rate: rateOf(p),
        open_tasks: p.tasks.filter((t) => !t.done).length, client_access: p.project_members.map((m) => m.email) }));
    },
  },
  {
    name: 'get_project',
    description: 'Ένα έργο με λίστες, tasks (αριθμός, τίτλος, κατάσταση, ορατότητα, προθεσμία) και ώρες του μήνα.',
    inputSchema: S({ project: PROJECT, include_done: bool('Και τα ολοκληρωμένα tasks') }, ['project']),
    annotations: { readOnlyHint: true },
    async run(env, a) {
      const p = await findProject(env, a.project);
      const [lists, tasks, time] = await Promise.all([
        get(env, `task_lists?project_id=eq.${p.id}&order=position&select=id,name`),
        get(env, `tasks?project_id=eq.${p.id}${a.include_done ? '' : '&done=eq.false'}&order=number&select=id,number,title,done,visibility,due_date,list_id,billable`),
        get(env, `time_entries?project_id=eq.${p.id}&work_date=gte.${today().slice(0, 8)}01&select=minutes,billable`),
      ]);
      const mins = time.reduce((s, e) => s + e.minutes, 0), bill = time.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0);
      return { project: p, lists: lists.map((l) => ({ ...l, tasks: tasks.filter((t) => t.list_id === l.id) })),
        tasks_without_list: tasks.filter((t) => !t.list_id), hours_this_month: hm(mins), billable_this_month: hm(bill) };
    },
  },
  {
    name: 'create_project',
    description: 'Νέο έργο (χωρίς πρόσβαση πελάτη· αυτή μπαίνει με invite_client). Φτιάχνει τις λίστες «Προς υλοποίηση» και «Σε εξέλιξη».',
    inputSchema: S({ name: str('Όνομα έργου'), client_name: str('Πελάτης'), description: str('Σύντομη περιγραφή'), hourly_rate: { type: 'number', description: '€ ανά ώρα' } }, ['name']),
    async run(env, a) {
      const p = await insert(env, 'projects', { name: a.name, client_name: a.client_name || '', description: a.description || '' });
      if (a.hourly_rate != null) await insert(env, 'project_rates', { project_id: p.id, hourly_rate: a.hourly_rate });
      await insert(env, 'task_lists', { project_id: p.id, name: 'Προς υλοποίηση', position: 0 });
      await insert(env, 'task_lists', { project_id: p.id, name: 'Σε εξέλιξη', position: 1 });
      return { created: p };
    },
  },
  {
    name: 'update_project',
    description: 'Αλλαγή ονόματος, πελάτη, περιγραφής, κατάστασης ή χρέωσης ανά ώρα ενός έργου. Αν το έργο έχει πελάτη με πρόσβαση, ό,τι βλέπει ο πελάτης θέλει confirm.',
    inputSchema: S({ project: PROJECT, name: str(''), client_name: str(''), description: str(''), status: { type: 'string', enum: ['active', 'paused', 'done'] }, hourly_rate: { type: 'number' }, confirm: CONFIRM }, ['project']),
    async run(env, a) {
      const p = await findProject(env, a.project);
      const row = {};
      for (const k of ['name', 'client_name', 'description', 'status']) if (a[k] !== undefined) row[k] = a[k];
      const members = await get(env, `project_members?project_id=eq.${p.id}&select=email`);
      const seen = ['name', 'client_name', 'description', 'status'].some((k) => k in row);
      if (members.length && seen && a.confirm !== true)
        return { needs_confirmation: true, note: CLIENT_VISIBLE_NOTE, project: p.name, client_sees_changes: row };
      let rate;
      if (a.hourly_rate === null) { await db(env, 'DELETE', `project_rates?project_id=eq.${p.id}`); rate = [{ hourly_rate: null }]; }
      else if (a.hourly_rate !== undefined) {
        rate = await db(env, 'POST', 'project_rates?on_conflict=project_id', { project_id: p.id, hourly_rate: a.hourly_rate }, 'resolution=merge-duplicates,return=representation');
      }
      const updated = Object.keys(row).length ? await patch(env, 'projects', `id=eq.${p.id}`, row) : p;
      return { updated: { ...updated, hourly_rate: rate ? rate[0]?.hourly_rate : undefined } };
    },
  },
  {
    name: 'create_tasks',
    description: 'Ένα ή περισσότερα νέα tasks σε έργο. Εσωτερικά από προεπιλογή. visibility "client" (τα βλέπει ο πελάτης) θέλει confirm.',
    inputSchema: S({
      project: PROJECT,
      tasks: { type: 'array', minItems: 1, maxItems: 30, items: S({ title: str('Τίτλος'), description: str(''), list: str('Όνομα λίστας· νέα αν δεν υπάρχει'), due_date: str('YYYY-MM-DD'), start_date: str('YYYY-MM-DD'), billable: bool('Προεπιλογή true'), visibility: { type: 'string', enum: ['internal', 'client'] } }, ['title']) },
      confirm: CONFIRM,
    }, ['project', 'tasks']),
    async run(env, a) {
      const p = await findProject(env, a.project);
      const visible = a.tasks.filter((t) => t.visibility === 'client');
      if (visible.length && a.confirm !== true) return { needs_confirmation: true, note: CLIENT_VISIBLE_NOTE, client_visible_tasks: visible.map((t) => t.title), project: p.name };
      const out = [];
      for (const t of a.tasks) {
        const l = await findList(env, p, t.list);
        out.push(await insert(env, 'tasks', { project_id: p.id, list_id: l?.id || null, title: t.title, description: t.description || '', due_date: t.due_date || null,
          start_date: t.start_date || null, billable: t.billable ?? true, visibility: t.visibility || 'internal', assignee: 'Μαρία Μπαρτζώκα' }));
      }
      return { created: out.map((t) => ({ id: t.id, number: t.number, title: t.title, visibility: t.visibility })) };
    },
  },
  {
    name: 'update_task',
    description: 'Αλλαγή task: τίτλος, περιγραφή, λίστα, προθεσμία, ολοκλήρωση, χρεώσιμο, ορατότητα. Κάθε αλλαγή σε task που βλέπει ο πελάτης, ή που γίνεται ορατό στον πελάτη, θέλει confirm.',
    inputSchema: S({ project: PROJECT, task: str('Αριθμός (#3) ή id'), title: str(''), description: str(''), list: str(''), due_date: str('YYYY-MM-DD ή κενό'),
      done: bool(''), billable: bool(''), visibility: { type: 'string', enum: ['internal', 'client'] }, confirm: CONFIRM }, ['task']),
    async run(env, a) {
      const p = a.project ? await findProject(env, a.project) : null;
      const t = await findTask(env, p, a.task);
      const becomesVisible = a.visibility === 'client' && t.visibility !== 'client';
      const alreadyVisible = t.visibility === 'client';
      if ((becomesVisible || alreadyVisible) && a.confirm !== true)
        return { needs_confirmation: true, note: CLIENT_VISIBLE_NOTE, task: `#${t.number} ${t.title}`,
          change: becomesVisible ? 'θα το βλέπει ο πελάτης, μαζί με τη συζήτησή του' : 'ο πελάτης βλέπει ήδη αυτό το task και θα δει την αλλαγή' };
      const row = {};
      for (const k of ['title', 'description', 'billable', 'visibility']) if (a[k] !== undefined) row[k] = a[k];
      if (a.due_date !== undefined) row.due_date = a.due_date || null;
      if (a.done !== undefined) { row.done = a.done; row.completed_at = a.done ? new Date().toISOString() : null; }
      if (a.list) row.list_id = (await findList(env, p || { id: t.project_id }, a.list)).id;
      const u = await patch(env, 'tasks', `id=eq.${t.id}`, row);
      return { updated: { id: u.id, number: u.number, title: u.title, done: u.done, visibility: u.visibility, due_date: u.due_date } };
    },
  },
  {
    name: 'log_time',
    description: 'Καταχώριση χρόνου σε έργο ή task. Διάρκεια σε λεπτά ή "1:30" ή "1.5h".',
    inputSchema: S({ project: PROJECT, task: str('Αριθμός (#3) ή id, προαιρετικό'), duration: { type: ['string', 'number'], description: 'π.χ. 90, "1:30", "1.5h"' },
      date: str('YYYY-MM-DD, προεπιλογή σήμερα'), note: str(''), billable: bool('Προεπιλογή: όπως το task, αλλιώς true') }, ['project', 'duration']),
    async run(env, a) {
      const p = await findProject(env, a.project);
      const t = await findTask(env, p, a.task);
      const minutes = parseMinutes(a.duration);
      if (!(minutes > 0 && minutes <= 1440)) throw new Error('Η διάρκεια πρέπει να είναι από 1 λεπτό έως 24 ώρες.');
      const e = await insert(env, 'time_entries', { project_id: p.id, task_id: t?.id || null, minutes, work_date: a.date || today(), note: a.note || '', billable: a.billable ?? t?.billable ?? true });
      return { logged: { project: p.name, task: t ? `#${t.number} ${t.title}` : null, duration: hm(e.minutes), date: e.work_date, billable: e.billable } };
    },
  },
  {
    name: 'time_report',
    description: 'Ώρες ανά έργο για διάστημα (προεπιλογή τρέχων μήνας), με χρεώσιμες ώρες και ποσό όπου υπάρχει χρέωση ανά ώρα.',
    inputSchema: S({ from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD'), project: PROJECT, entries: bool('Και αναλυτικές καταχωρίσεις') }),
    annotations: { readOnlyHint: true },
    async run(env, a) {
      const from = a.from || today().slice(0, 8) + '01', to = a.to || today();
      const p = a.project ? await findProject(env, a.project) : null;
      const rows = await get(env, `time_entries?work_date=gte.${from}&work_date=lte.${to}${p ? `&project_id=eq.${p.id}` : ''}&or=(ended_at.not.is.null,started_at.is.null)&order=work_date&select=minutes,billable,work_date,note,projects(name,project_rates(hourly_rate)),tasks(number,title)`);
      const by = {};
      for (const e of rows) {
        const k = e.projects?.name || '?';
        by[k] ??= { total_min: 0, billable_min: 0, rate: e.projects ? rateOf(e.projects) : null };
        by[k].total_min += e.minutes; if (e.billable) by[k].billable_min += e.minutes;
      }
      return { from, to, projects: Object.entries(by).map(([name, v]) => ({ name, total: hm(v.total_min), billable: hm(v.billable_min),
        amount_eur: v.rate ? Math.round((v.billable_min / 60) * v.rate * 100) / 100 : null })),
        entries: a.entries ? rows.map((e) => ({ date: e.work_date, project: e.projects?.name, task: e.tasks ? `#${e.tasks.number} ${e.tasks.title}` : null, duration: hm(e.minutes), billable: e.billable, note: e.note })) : undefined };
    },
  },
  {
    name: 'list_requests',
    description: 'Αιτήματα (tickets) πελατών που δεν έχουν κλείσει, από όλα τα έργα ή ένα.',
    inputSchema: S({ project: PROJECT, include_closed: bool('') }),
    annotations: { readOnlyHint: true },
    async run(env, a) {
      const p = a.project ? await findProject(env, a.project) : null;
      const rows = await get(env, `messages?kind=eq.request${a.include_closed ? '' : '&request_status=neq.closed'}${p ? `&project_id=eq.${p.id}` : ''}&order=created_at&select=id,body,request_status,author_email,created_at,linked_task_id,projects(name)`);
      return rows.map((m) => ({ id: m.id, project: m.projects?.name, from: m.author_email, at: m.created_at, status: m.request_status, text: m.body, became_task: !!m.linked_task_id }));
    },
  },
  {
    name: 'update_request',
    description: 'Αλλαγή κατάστασης αιτήματος (open, in_progress, closed) ή μετατροπή του σε task. Ο πελάτης βλέπει την κατάσταση, άρα θέλει confirm.',
    inputSchema: S({ request_id: str('id του αιτήματος'), status: { type: 'string', enum: ['open', 'in_progress', 'closed'] }, make_task: bool('Φτιάξε task (ορατό στον πελάτη) από το αίτημα'), confirm: CONFIRM }, ['request_id']),
    async run(env, a) {
      const [m] = await get(env, `messages?id=eq.${a.request_id}&kind=eq.request&select=*`);
      if (!m) throw new Error('Δε βρέθηκε αίτημα με αυτό το id.');
      if (a.confirm !== true) return { needs_confirmation: true, note: CLIENT_VISIBLE_NOTE, request: m.body.slice(0, 200), status: a.status, make_task: !!a.make_task };
      const row = {};
      if (a.make_task && !m.linked_task_id) {
        const p = await findProject(env, m.project_id);
        const l = await findList(env, p);
        const t = await insert(env, 'tasks', { project_id: p.id, list_id: l?.id || null, title: m.body.split('\n')[0].slice(0, 120), description: m.body, visibility: 'client', assignee: 'Μαρία Μπαρτζώκα' });
        row.linked_task_id = t.id; row.request_status = 'in_progress';
      }
      if (a.status) row.request_status = a.status;
      return { updated: await patch(env, 'messages', `id=eq.${m.id}`, row) };
    },
  },
  {
    name: 'read_channel',
    description: 'Τα τελευταία μηνύματα της συζήτησης ενός έργου (ή ενός task), μαζί με τις εσωτερικές σημειώσεις.',
    inputSchema: S({ project: PROJECT, task: str('Αριθμός ή id, για τη συζήτηση ενός task'), limit: { type: 'integer', minimum: 1, maximum: 100 } }, ['project']),
    annotations: { readOnlyHint: true },
    async run(env, a) {
      const p = await findProject(env, a.project);
      const t = await findTask(env, p, a.task);
      const rows = await get(env, `messages?project_id=eq.${p.id}&task_id=${t ? `eq.${t.id}` : 'is.null'}&order=created_at.desc&limit=${a.limit || 30}&select=id,author_email,author_name,body,kind,request_status,internal,created_at`);
      return rows.reverse();
    },
  },
  {
    name: 'post_message',
    description: 'Μήνυμα στη συζήτηση έργου ή task. Εσωτερική σημείωση (internal: true) γράφεται κατευθείαν. Μήνυμα που βλέπει ο πελάτης θέλει confirm.',
    inputSchema: S({ project: PROJECT, task: str('Αριθμός ή id, προαιρετικό'), body: str('Κείμενο'), internal: bool('Εσωτερική σημείωση, δεν τη βλέπει ο πελάτης'), confirm: CONFIRM }, ['project', 'body']),
    async run(env, a) {
      const p = await findProject(env, a.project);
      const t = await findTask(env, p, a.task);
      const clientSees = !a.internal && (!t || t.visibility === 'client');
      if (clientSees && a.confirm !== true) return { needs_confirmation: true, note: CLIENT_VISIBLE_NOTE, project: p.name, task: t ? `#${t.number}` : null, message: a.body };
      const m = await insert(env, 'messages', { project_id: p.id, task_id: t?.id || null, body: a.body, internal: !!a.internal, author_name: 'Claude για Μαρία Μπαρτζώκα' });
      return { posted: { id: m.id, internal: m.internal, client_sees: clientSees } };
    },
  },
  {
    name: 'invite_client',
    description: 'Στέλνει πρόσκληση σε πελάτη για ένα έργο, όπως η φόρμα «Ρυθμίσεις & πρόσβαση»: email από noreply@sphragisai.com με το κείμενο της Μαρίας και κουμπί αποδοχής. Ο πελάτης παίρνει πρόσβαση μόνο όταν αποδεχτεί. Θέλει confirm, αφού η Μαρία εγκρίνει παραλήπτη, θέμα και κείμενο.',
    inputSchema: S({ project: PROJECT, email: str('Email πελάτη'), name: str('Όνομα'), subject: str('Θέμα email'), body: str('Κείμενο πρόσκλησης, όπως το ενέκρινε η Μαρία'), confirm: CONFIRM }, ['project', 'email', 'name', 'body']),
    async run(env, a) {
      const p = await findProject(env, a.project);
      const email = String(a.email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Μη έγκυρο email.');
      const subject = a.subject || `${p.name}: ο χώρος του έργου στην πύλη της SphragisAI`;
      if (a.confirm !== true) return { needs_confirmation: true, note: CLIENT_VISIBLE_NOTE, project: p.name, to: email, subject, body: a.body, after_accept_sees: 'tasks «Βλέπει ο πελάτης», συζήτηση, αρχεία του έργου' };
      const r = await fetch(`${env.SUPABASE_URL}/functions/v1/portal-invite`, {
        method: 'POST',
        headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${await token(env)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'send', project_id: p.id, email, name: a.name, subject, body: a.body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Η πρόσκληση δεν εστάλη (${r.status}).`);
      return { invitation_sent: email, project: p.name, note: 'Πρόσβαση μόλις ο πελάτης πατήσει «Αποδοχή».' };
    },
  },
];

// ------------------------------------------------------------ MCP over HTTP (JSON responses)

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function handle(msg, env) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return rpcResult(id, {
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: 'sphragis-portal', version: '1.0.0' },
      instructions: 'Πύλη πελατών SphragisAI. Γράφε στα ελληνικά. Ό,τι φτάνει στον πελάτη θέλει ρητή έγκριση της Μαρίας πριν σταλεί confirm: true. Διαγραφές δε γίνονται από εδώ.',
    });
  }
  if (method === 'ping') return rpcResult(id, {});
  if (method === 'tools/list') return rpcResult(id, { tools: TOOLS.map(({ run, ...t }) => t) });
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params?.name);
    if (!tool) return rpcError(id, -32602, `Άγνωστο εργαλείο: ${params?.name}`);
    try {
      const out = await tool.run(env, params.arguments || {});
      return rpcResult(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: Array.isArray(out) ? { items: out } : out });
    } catch (e) {
      return rpcResult(id, { content: [{ type: 'text', text: String(e.message || e) }], isError: true });
    }
  }
  if (id === undefined) return null; // notification
  return rpcError(id, -32601, `Άγνωστη μέθοδος: ${method}`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/mcp\/([^/]+)\/?$/);
    if (!m || !env.MCP_PATH_TOKEN || !safeEqual(m[1], env.MCP_PATH_TOKEN)) return new Response('Not found', { status: 404 });
    if (request.method === 'GET') return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } });
    if (request.method === 'DELETE') return new Response(null, { status: 204 });
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    let body;
    try { body = await request.json(); } catch { return json(rpcError(null, -32700, 'Parse error'), 400); }
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((b) => handle(b, env)))).filter(Boolean);
      return out.length ? json(out) : new Response(null, { status: 202 });
    }
    const out = await handle(body, env);
    return out ? json(out) : new Response(null, { status: 202 });
  },
};

export { TOOLS, handle, parseMinutes }; // for tests

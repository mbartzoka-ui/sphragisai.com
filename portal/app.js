// SphragisAI portal: projects, tasks, client channel, files and time.
import { CONFIG } from './config.js';
import { demoStore } from './store-demo.js';

const useDemo = !CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey;
const store = useDemo ? demoStore() : (await import('./store-supabase.js')).supabaseStore(CONFIG);

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const root = $('#app');

// ------------------------------------------------------------ helpers
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmtMin = (m) => { m = Math.round(m || 0); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const fmtH = (m) => (Math.round(((m || 0) / 60) * 100) / 100).toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => { if (!d) return ''; const x = new Date(d.length === 10 ? d + 'T12:00:00' : d); return x.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
const fmtWhen = (d) => { const x = new Date(d); return x.toLocaleDateString('el-GR', { day: '2-digit', month: 'short' }) + ' ' + x.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }); };
const initials = (s) => (s || '?').replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const money = (v) => (v || 0).toLocaleString('el-GR', { style: 'currency', currency: 'EUR' });
const parseDuration = (s) => {
  // "1:30", "1,5", "90m", "2h"
  s = String(s || '').trim().toLowerCase().replace(',', '.');
  if (!s) return 0;
  if (/^\d+:\d{1,2}$/.test(s)) { const [h, m] = s.split(':').map(Number); return h * 60 + m; }
  if (/^\d+(\.\d+)?m$/.test(s)) return Math.round(parseFloat(s));
  if (/^\d+(\.\d+)?h?$/.test(s)) return Math.round(parseFloat(s) * 60);
  return NaN;
};
const weekStart = () => { const d = new Date(); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return d.toISOString().slice(0, 10); };
const monthStart = () => today().slice(0, 8) + '01';
const dueChip = (t) => {
  if (!t.due_date || t.done) return '';
  const diff = Math.round((new Date(t.due_date + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5);
  if (diff < 0) return `<span class="chip late">Εκπρόθεσμο ${esc(fmtDate(t.due_date))}</span>`;
  if (diff <= 2) return `<span class="chip warn">${diff === 0 ? 'Σήμερα' : esc(fmtDate(t.due_date))}</span>`;
  return `<span class="chip">${esc(fmtDate(t.due_date))}</span>`;
};
const visChip = (t) => (t.visibility === 'client' ? '<span class="chip client">Το βλέπει ο πελάτης</span>' : '<span class="chip internal">Εσωτερικό</span>');
const reqLabel = { open: 'Ανοιχτό', in_progress: 'Σε εξέλιξη', closed: 'Κλειστό' };

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}
async function guard(fn) { try { return await fn(); } catch (e) { console.error(e); toast(e.message || 'Κάτι πήγε στραβά.'); } }
function csv(rows, name) {
  const body = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const LOGO = '<span class="sx-logo"><span class="br"><i>{</i><span class="sig">Σ</span><i>}</i></span><span class="wm">sphragis<span class="ai2">AI</span></span><span class="cur" aria-hidden="true"></span></span>';

// ------------------------------------------------------------ state
let me = null;
let projects = [];
let timer = null;
let timerTick = null;

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean);
  if (parts[0] === 'p' && parts[1]) {
    if (parts[2] === 't') return { view: 'project', id: parts[1], tab: 'tasks', task: parts[3] };
    return { view: 'project', id: parts[1], tab: parts[2] || 'tasks' };
  }
  return { view: parts[0] || 'home' };
}

// ------------------------------------------------------------ boot
const inviteToken = () => (location.hash.match(/^#\/invite\/([\w-]{20,100})$/) || [])[1];

async function boot() {
  if (inviteToken()) return renderInvite(inviteToken());
  me = await guard(() => store.session());
  if (!me) return renderLogin();
  projects = (await guard(() => store.listProjects())) || [];
  timer = me.isStaff ? await guard(() => store.runningTimer()) : null;
  await render();
}
store.onAuthChange(() => boot());
addEventListener('hashchange', () => (inviteToken() ? renderInvite(inviteToken()) : me ? render() : boot()));

// ------------------------------------------------------------ invitation page (client)
async function renderInvite(token) {
  const shell = (inner) => `<div class="login"><div class="box">
    <span class="sx-logo dark" style="font-size:22px"><span class="br"><i>{</i><span class="sig">Σ</span><i>}</i></span><span class="wm">sphragis<span class="ai2">AI</span></span><span class="cur"></span></span>${inner}</div></div>`;
  root.innerHTML = shell('<p class="muted">Φόρτωση πρόσκλησης…</p>');
  let inv;
  try { inv = await store.peekInvite(token); }
  catch (e) { root.innerHTML = shell(`<h1>Η πρόσκληση δε βρέθηκε</h1><p class="muted" style="margin:0">${esc(e.message)}</p><a class="btn" href="#/">Σελίδα σύνδεσης</a>`); return; }
  const stop = { revoked: 'Η πρόσκληση ακυρώθηκε. Ζητήστε νέα από τη SphragisAI.', expired: 'Η πρόσκληση έληξε. Ζητήστε νέα από τη SphragisAI.' }[inv.state];
  if (stop) { root.innerHTML = shell(`<h1>${esc(inv.project)}</h1><p style="margin:0">${esc(stop)}</p>`); return; }
  if (inv.state === 'accepted') {
    root.innerHTML = shell(`<h1>${esc(inv.project)}</h1><p style="margin:0">Την πρόσκληση την έχετε ήδη αποδεχτεί. Συνδεθείτε με το <b>${esc(inv.email)}</b>.</p><a class="btn" href="#/">Σύνδεση</a>`);
    return;
  }
  root.innerHTML = shell(`<div class="label">Πρόσκληση</div>
    <h1 style="margin:0">${esc(inv.project)}</h1>
    <p style="margin:0">Η SphragisAI σας προσκαλεί στον χώρο του έργου στην πύλη πελατών. Εκεί βλέπετε την πρόοδο, στέλνετε μηνύματα και αιτήματα και ανταλλάσσετε αρχεία.</p>
    <p class="muted" style="margin:0;font-size:13px">Η πρόσβαση δίνεται στο <b>${esc(inv.email)}</b> και αφορά μόνο αυτό το έργο.</p>
    <button class="btn" id="acc">Αποδοχή και είσοδος</button>`);
  $('#acc').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = 'Μία στιγμή…';
    try {
      const r = await store.acceptInvite(token);
      if (store.demo) store.setRole('client');
      location.hash = r.project_id && !r.already ? `#/p/${r.project_id}` : '#/';
      await boot();
    } catch (err) { btn.disabled = false; btn.textContent = 'Αποδοχή και είσοδος'; toast(err.message || 'Κάτι πήγε στραβά.'); }
  };
}

function renderLogin(sent) {
  root.innerHTML = `<div class="login"><form class="box" id="login">
    <span class="sx-logo dark" style="font-size:22px"><span class="br"><i>{</i><span class="sig">Σ</span><i>}</i></span><span class="wm">sphragis<span class="ai2">AI</span></span><span class="cur"></span></span>
    <h1>Πύλη πελατών</h1>
    ${sent ? `<p>Σας στείλαμε σύνδεσμο σύνδεσης στο <b>${esc(sent)}</b>. Ανοίξτε τον από αυτή τη συσκευή.</p>`
      : `<p class="muted" style="margin:0">Γράψτε το email σας και θα λάβετε σύνδεσμο σύνδεσης. Δε χρειάζεται κωδικός.</p>
    <label class="f">Email<input type="email" name="email" required autocomplete="email"></label>
    <button class="btn">Αποστολή συνδέσμου</button>`}
  </form></div>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault();
    const email = e.target.email.value.trim();
    await guard(async () => { await store.signIn(email); renderLogin(email); });
  };
}

// ------------------------------------------------------------ shell
async function render() {
  if (!me) return;
  const r = route();
  const active = (k) => (r.view === k ? 'on' : '');
  const projLinks = projects.filter((p) => p.status !== 'done').slice(0, 12).map((p) =>
    `<a class="proj ${r.id === p.id ? 'on' : ''}" href="#/p/${p.id}"><span class="dot" style="${p.status === 'active' ? 'background:var(--seal)' : ''}"></span>${esc(p.name)}</a>`).join('');
  root.innerHTML = `
  ${store.demo ? `<div class="demo-bar"><b>Δοκιμαστική λειτουργία</b> με συνθετικά δεδομένα, αποθηκευμένα μόνο σε αυτόν τον browser.
    <span>Προβολή ως:</span><button data-role="staff">${store.role() === 'staff' ? '● ' : ''}SphragisAI</button><button data-role="client">${store.role() === 'client' ? '● ' : ''}Πελάτης</button><button data-reset>Επαναφορά δεδομένων</button></div>` : ''}
  <div class="app">
    <aside class="side">
      <a href="#/" style="text-decoration:none">${LOGO}</a>
      <nav class="nav">
        <a class="${active('home')}" href="#/">Αρχική</a>
        <a class="${active('projects')}" href="#/projects">Έργα</a>
        ${me.isStaff ? `<a class="${active('time')}" href="#/time">Χρόνος</a>` : ''}
        ${projLinks ? `<div class="sec">Ενεργά έργα</div>${projLinks}` : ''}
      </nav>
      <div class="me"><b>${esc(me.name || me.email)}</b><span class="muted">${me.isStaff ? 'SphragisAI' : 'Πελάτης'}</span><br><button id="logout">Αποσύνδεση</button></div>
    </aside>
    <main class="main" id="main"></main>
  </div>`;
  if (store.demo) {
    $$('[data-role]').forEach((b) => (b.onclick = () => { store.setRole(b.dataset.role); location.hash = '#/'; boot(); }));
    $('[data-reset]').onclick = () => { store.reset(); location.hash = '#/'; boot(); };
  }
  $('#logout').onclick = async () => { await store.signOut(); me = null; if (store.demo) return toast('Στη δοκιμαστική λειτουργία δε γίνεται αποσύνδεση.'), boot(); renderLogin(); };
  const main = $('#main');
  if (r.view === 'project') await viewProject(main, r);
  else if (r.view === 'projects') await viewProjects(main);
  else if (r.view === 'time' && me.isStaff) await viewTime(main);
  else await viewHome(main);
  startTick();
}

function topbar(title, crumb = '') {
  return `<div class="top"><div style="min-width:0">${crumb ? `<div class="crumb">${crumb}</div>` : ''}<h1>${title}</h1></div><div class="grow"></div>
    ${me.isStaff ? `<div id="timerbox">${timerHtml()}</div>` : ''}</div>`;
}
function timerHtml() {
  if (!timer) return '';
  const what = timer.tasks ? `#${timer.tasks.number} ${timer.tasks.title}` : timer.projects?.name || '';
  return `<div class="timer"><span class="pulse"></span><span class="t" id="tclock">0:00:00</span><span class="what" title="${esc(what)}">${esc(what)}</span>
    <button class="btn sm seal round" id="tstop">Διακοπή</button></div>`;
}
function startTick() {
  clearInterval(timerTick);
  const btn = $('#tstop');
  if (btn) btn.onclick = () => stopTimer();
  if (!timer) return;
  const upd = () => {
    const el = $('#tclock'); if (!el) return;
    const s = Math.max(0, Math.floor((Date.now() - new Date(timer.started_at)) / 1000));
    el.textContent = `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  };
  upd(); timerTick = setInterval(upd, 1000);
}
async function startTimer(pid, taskId, billable) {
  await guard(async () => { await store.startTimer(pid, taskId, billable); timer = await store.runningTimer(); toast('Το χρονόμετρο ξεκίνησε.'); });
  await render();
}
async function stopTimer() {
  await guard(async () => { const e = await store.stopTimer(); timer = null; if (e) toast(`Καταγράφηκαν ${fmtMin(e.minutes)} ώρες.`); });
  await render();
}

// ------------------------------------------------------------ home
async function viewHome(main) {
  if (!me.isStaff) return viewClientHome(main);
  const [open, reqs, recent, week] = await Promise.all([
    guard(() => store.listOpenTasks()), guard(() => store.openRequests()), guard(() => store.recentMessages(6)), guard(() => store.listTime({ from: weekStart() })),
  ]);
  const tasks = (open || []).sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  const late = tasks.filter((t) => t.due_date && t.due_date < today());
  const weekMin = (week || []).reduce((s, e) => s + e.minutes, 0);
  main.innerHTML = topbar('Αρχική') + `<div class="content">
    <div class="stats">
      <div class="card stat"><span class="label">Ανοιχτά tasks</span><b>${tasks.length}</b></div>
      <div class="card stat"><span class="label">Εκπρόθεσμα</span><b style="${late.length ? 'color:var(--seal)' : ''}">${late.length}</b></div>
      <div class="card stat"><span class="label">Αιτήματα πελατών</span><b>${(reqs || []).length}</b></div>
      <div class="card stat"><span class="label">Ώρες εβδομάδας</span><b>${fmtMin(weekMin)}</b></div>
    </div>
    <h2 class="sec">Τα tasks μου</h2>
    <div class="card">${tasks.length ? tasks.slice(0, 25).map((t) => `
      <div class="task" data-href="#/p/${t.project_id}/t/${t.id}">
        <span class="num">#${t.number}</span><span class="ttl">${esc(t.title)}</span>
        <span class="side-meta"><span class="muted">${esc(t.projects?.name)}</span>${dueChip(t)}</span>
      </div>`).join('') : '<div class="empty">Δεν υπάρχουν ανοιχτά tasks.</div>'}</div>
    <h2 class="sec">Αιτήματα πελατών</h2>
    <div class="card">${(reqs || []).length ? reqs.map((m) => `
      <div class="task" data-href="#/p/${m.project_id}/channel">
        <span class="chip req">${esc(reqLabel[m.request_status] || 'Ανοιχτό')}</span><span class="ttl">${esc(m.body)}</span>
        <span class="side-meta"><span class="muted">${esc(m.projects?.name)}</span><span>${esc(fmtWhen(m.created_at))}</span></span>
      </div>`).join('') : '<div class="empty">Κανένα ανοιχτό αίτημα.</div>'}</div>
    <h2 class="sec">Πρόσφατα μηνύματα</h2>
    <div class="card pad">${msgList(recent || [], true)}</div>
  </div>`;
  bindRows(main);
}

async function viewClientHome(main) {
  const recent = await guard(() => store.recentMessages(6));
  main.innerHTML = topbar(`Καλώς ήρθατε${me.name ? ', ' + esc(me.name.split(' ')[0]) : ''}`) + `<div class="content">
    <h2 class="sec">Τα έργα σας</h2>
    ${projectCards()}
    <h2 class="sec">Πρόσφατα μηνύματα</h2>
    <div class="card pad">${msgList(recent || [], true)}</div>
  </div>`;
}

function msgList(list, withProject) {
  if (!list.length) return '<div class="empty">Δεν υπάρχουν μηνύματα.</div>';
  return `<div class="thread">${list.map((m) => msgHtml(m, withProject)).join('')}</div>`;
}
function msgHtml(m, withProject) {
  const isMe = m.author_id === me.id;
  const isClient = !m.author_email?.endsWith('@sphragisai.com') && m.author_email !== (store.demo ? 'maria@sphragisai.com' : '');
  const name = m.author_name || m.author_email;
  return `<div class="msg ${m.internal ? 'internal' : ''}" data-mid="${m.id}">
    <div class="av ${isClient ? 'c' : ''}">${esc(initials(name))}</div>
    <div class="bubble"><div class="who"><b>${esc(name)}${isMe ? ' (εσείς)' : ''}</b><span class="muted">${esc(fmtWhen(m.created_at))}</span>
      ${withProject && m.projects ? `<a class="muted" href="#/p/${m.project_id}/channel">${esc(m.projects.name)}</a>` : ''}
      ${m.internal ? '<span class="chip warn">Εσωτερική σημείωση</span>' : ''}
      ${m.kind === 'request' ? `<span class="chip req">Αίτημα · ${esc(reqLabel[m.request_status] || '')}</span>` : ''}
      ${m.linked_task_id ? `<a class="chip client" href="#/p/${m.project_id}/t/${m.linked_task_id}">Έγινε task</a>` : ''}
    </div><div class="txt">${esc(m.body)}</div>
    ${me.isStaff && m.kind === 'request' && !withProject ? `<div class="row" style="margin-top:6px">
      <select class="reqstatus" data-id="${m.id}" style="width:auto">${Object.entries(reqLabel).map(([k, v]) => `<option value="${k}" ${m.request_status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      ${m.linked_task_id ? '' : `<button class="btn sm line totask" data-id="${m.id}">Δημιουργία task</button>`}</div>` : ''}
    </div></div>`;
}
function bindRows(scope) { $$('[data-href]', scope).forEach((el) => (el.onclick = (e) => { if (e.target.closest('button,a,input,select')) return; location.hash = el.dataset.href; })); }

// ------------------------------------------------------------ projects
function projectCards() {
  if (!projects.length) return `<div class="card empty">${me.isStaff ? 'Δεν υπάρχουν έργα ακόμα.' : 'Δεν έχετε πρόσβαση σε κάποιο έργο ακόμα.'}</div>`;
  const st = { active: '<span class="chip ok">Ενεργό</span>', paused: '<span class="chip warn">Σε παύση</span>', done: '<span class="chip">Ολοκληρώθηκε</span>' };
  return `<div class="cards">${projects.map((p) => `<a class="card pcard" href="#/p/${p.id}">
    <div class="row" style="justify-content:space-between"><span class="label">${esc(p.client_name || '')}</span>${st[p.status] || ''}</div>
    <h3>${esc(p.name)}</h3>${p.description ? `<div class="muted" style="font-size:13px">${esc(p.description)}</div>` : ''}</a>`).join('')}</div>`;
}
async function viewProjects(main) {
  main.innerHTML = topbar('Έργα') + `<div class="content">
    ${me.isStaff ? `<details class="card pad" style="margin-bottom:18px"><summary style="cursor:pointer;font-weight:600">+ Νέο έργο</summary>
      <form id="newp" style="margin-top:14px;display:flex;flex-direction:column;gap:12px">
        <div class="grid2"><label class="f">Όνομα έργου<input type="text" name="name" required></label>
        <label class="f">Πελάτης<input type="text" name="client_name"></label></div>
        <div class="grid2"><label class="f">Περιγραφή<input type="text" name="description"></label>
        <label class="f">Χρέωση ανά ώρα (€, προαιρετικό)<input type="number" step="0.01" min="0" name="hourly_rate"></label></div>
        <div><button class="btn">Δημιουργία</button></div></form></details>` : ''}
    ${projectCards()}</div>`;
  const f = $('#newp');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(f));
    await guard(async () => {
      const p = await store.saveProject({ name: d.name.trim(), client_name: d.client_name.trim(), description: d.description.trim(), hourly_rate: d.hourly_rate ? Number(d.hourly_rate) : null });
      projects = await store.listProjects(); location.hash = `#/p/${p.id}/settings`;
    });
  };
}

async function viewProject(main, r) {
  const p = await guard(() => store.getProject(r.id));
  if (!p) { main.innerHTML = topbar('Δε βρέθηκε') + '<div class="content"><div class="card empty">Το έργο δεν υπάρχει ή δεν έχετε πρόσβαση.</div></div>'; return; }
  const tabs = [['tasks', 'Tasks'], ['channel', me.isStaff ? 'Συζήτηση με πελάτη' : 'Συζήτηση'], ['files', 'Αρχεία']];
  if (me.isStaff) tabs.push(['time', 'Χρόνος'], ['settings', 'Ρυθμίσεις & πρόσβαση']);
  main.innerHTML = topbar(esc(p.name), `<a href="#/projects">Έργα</a> · ${esc(p.client_name || '')}`) +
    `<nav class="tabs">${tabs.map(([k, v]) => `<a class="${r.tab === k ? 'on' : ''}" href="#/p/${p.id}/${k}">${v}</a>`).join('')}</nav><div class="content" id="pc"></div>`;
  const pc = $('#pc');
  if (r.tab === 'channel') return tabChannel(pc, p);
  if (r.tab === 'files') return tabFiles(pc, p);
  if (r.tab === 'time' && me.isStaff) return tabTime(pc, p);
  if (r.tab === 'settings' && me.isStaff) return tabSettings(pc, p);
  await tabTasks(pc, p, r.task);
}

// ------------------------------------------------------------ tasks
async function tabTasks(pc, p, openTaskId) {
  const [lists, tasks] = await Promise.all([guard(() => store.listLists(p.id)), guard(() => store.listTasks(p.id))]);
  const groups = [...(lists || []), { id: null, name: 'Χωρίς λίστα' }];
  const showDone = sessionStorage.getItem('sx-showdone') === '1';
  const done = (tasks || []).filter((t) => t.done);
  pc.innerHTML = `
    ${me.isStaff ? `<div class="row" style="margin-bottom:14px"><button class="btn line sm" id="addlist">+ Νέα λίστα</button>
      <label class="check"><input type="checkbox" id="showdone" ${showDone ? 'checked' : ''}> Εμφάνιση ολοκληρωμένων (${done.length})</label></div>` : ''}
    ${groups.map((g) => {
      const ts = (tasks || []).filter((t) => (t.list_id || null) === g.id && (showDone || !t.done || !me.isStaff));
      if (g.id === null && !ts.length) return '';
      return `<section class="tlist"><div class="head">${esc(g.name)} <span class="n">${ts.length}</span>
        ${me.isStaff && g.id ? `<button class="btn ghost sm rnlist" data-id="${g.id}" data-name="${esc(g.name)}" title="Μετονομασία">✎</button>` : ''}</div>
        <div class="card">${ts.map(taskRow).join('') || (me.isStaff ? '' : '<div class="empty">Κανένα task.</div>')}
        ${me.isStaff ? `<form class="addrow addtask" data-list="${g.id || ''}"><input type="text" name="title" placeholder="Νέο task και Enter"><button class="btn sm">Προσθήκη</button></form>` : ''}
        </div></section>`;
    }).join('')}`;
  bindTaskRows(pc, p);
  const sd = $('#showdone', pc); if (sd) sd.onchange = () => { sessionStorage.setItem('sx-showdone', sd.checked ? '1' : '0'); render(); };
  const al = $('#addlist', pc);
  if (al) al.onclick = async () => { const name = prompt('Όνομα λίστας'); if (name?.trim()) { await guard(() => store.saveList({ project_id: p.id, name: name.trim(), position: (lists || []).length })); render(); } };
  $$('.rnlist', pc).forEach((b) => (b.onclick = async () => {
    const name = prompt('Νέο όνομα λίστας (άδειο για διαγραφή)', b.dataset.name);
    if (name === null) return;
    await guard(() => (name.trim() ? store.saveList({ id: b.dataset.id, name: name.trim() }) : store.deleteList(b.dataset.id)));
    render();
  }));
  $$('.addtask', pc).forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const title = f.title.value.trim(); if (!title) return;
    await guard(() => store.saveTask({ project_id: p.id, list_id: f.dataset.list || null, title }));
    render();
  }));
  if (openTaskId) await openTaskPanel(p, openTaskId, lists || []);
}
function taskRow(t) {
  return `<div class="task ${t.done ? 'done' : ''}" data-href="#/p/${t.project_id}/t/${t.id}">
    ${me.isStaff ? `<button class="tick ${t.done ? 'on' : ''}" data-tick="${t.id}" data-done="${t.done ? 1 : 0}" aria-label="Ολοκλήρωση"></button>` : `<span class="tick ${t.done ? 'on' : ''}"></span>`}
    <span class="num">#${t.number}</span><span class="ttl">${esc(t.title)}</span>
    <span class="side-meta">${me.isStaff ? visChip(t) : ''}${dueChip(t)}</span></div>`;
}
function bindTaskRows(scope) {
  bindRows(scope);
  $$('[data-tick]', scope).forEach((b) => (b.onclick = async (e) => {
    e.stopPropagation();
    const done = b.dataset.done !== '1';
    await guard(() => store.saveTask({ id: b.dataset.tick, done, completed_at: done ? new Date().toISOString() : null }));
    render();
  }));
}

async function openTaskPanel(p, taskId, lists) {
  const t = await guard(() => store.getTask(taskId));
  if (!t) return toast('Το task δε βρέθηκε.');
  const [msgs, time] = await Promise.all([guard(() => store.listMessages(p.id, t.id)), me.isStaff ? guard(() => store.listTime({ pid: p.id })) : []]);
  const tTime = (time || []).filter((e) => e.task_id === t.id);
  const total = tTime.reduce((s, e) => s + e.minutes, 0);
  const running = timer && timer.task_id === t.id;
  const S = me.isStaff;
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div class="scrim"></div><div class="panel" role="dialog" aria-label="Task">
    <button class="close" aria-label="Κλείσιμο">×</button>
    <div class="body">
      <div class="meta"><span class="mono">#${t.number}</span><span>${esc(p.name)}</span>${S ? visChip(t) : ''}${dueChip(t)}</div>
      ${S ? `<input class="titleinput" id="ttitle" value="${esc(t.title)}">` : `<h2>${esc(t.title)}</h2>`}
      ${S ? `<label class="f" style="margin-top:12px">Περιγραφή<textarea id="tdesc" rows="5">${esc(t.description)}</textarea></label>`
        : t.description ? `<div class="desc">${esc(t.description)}</div>` : ''}
      <h2 class="sec" style="margin-top:26px">Συζήτηση</h2>
      ${S && t.visibility === 'internal' ? '<p class="muted" style="font-size:12.5px;margin:0">Το task είναι εσωτερικό: ο πελάτης δε βλέπει ούτε το task ούτε τη συζήτησή του.</p>' : ''}
      <div id="tmsgs">${msgList(msgs || [])}</div>
      ${composeHtml(false)}
    </div>
    <aside class="aside">
      ${S ? `
      <label class="f">Λίστα<select id="tlist"><option value="">Χωρίς λίστα</option>${lists.map((l) => `<option value="${l.id}" ${l.id === t.list_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <div class="f"><span class="label">Ορατότητα</span><div class="vis"><button data-vis="internal" class="${t.visibility === 'internal' ? 'on' : ''}">Εσωτερικό</button><button data-vis="client" class="${t.visibility === 'client' ? 'on' : ''}">Βλέπει ο πελάτης</button></div></div>
      <label class="f">Υπεύθυνος<input type="text" id="tassignee" value="${esc(t.assignee)}"></label>
      <label class="f">Έναρξη<input type="date" id="tstart" value="${esc(t.start_date || '')}"></label>
      <label class="f">Προθεσμία<input type="date" id="tdue" value="${esc(t.due_date || '')}"></label>
      <label class="check"><input type="checkbox" id="tbill" ${t.billable ? 'checked' : ''}> Χρεώσιμο</label>
      <div class="card pad" style="padding:14px">
        <div class="row" style="justify-content:space-between"><span class="label">Χρόνος</span><b class="mono" style="font-size:18px">${fmtMin(total)} h</b></div>
        <button class="btn ${running ? 'seal' : ''} round" id="ttimer" style="width:100%;margin-top:10px">${running ? 'Διακοπή χρονομέτρου' : '▶ Έναρξη χρονομέτρου'}</button>
        <form id="tman" style="margin-top:10px;display:flex;flex-direction:column;gap:6px">
          <div class="row" style="flex-wrap:nowrap"><input type="text" name="dur" placeholder="1:30" aria-label="Διάρκεια" style="width:70px"><input type="date" name="d" value="${today()}" aria-label="Ημερομηνία"></div>
          <input type="text" name="note" placeholder="Σημείωση (προαιρετικό)"><button class="btn line sm">Καταχώριση χρόνου</button>
        </form>
        ${tTime.length ? `<div style="margin-top:10px;font-size:12.5px">${tTime.slice(0, 8).map((e) => `<div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span class="muted">${esc(fmtDate(e.work_date))} ${esc(e.note)}</span><span class="mono">${fmtMin(e.minutes)}</span></div>`).join('')}</div>` : ''}
      </div>
      <div style="margin-top:auto" class="row"><button class="btn ghost sm" id="tdel">Διαγραφή task</button></div>`
      : `<div class="f"><span class="label">Κατάσταση</span><div>${t.done ? '<span class="chip ok">Ολοκληρώθηκε</span>' : '<span class="chip">Σε εξέλιξη</span>'}</div></div>
      ${t.due_date ? `<div class="f"><span class="label">Προθεσμία</span><div>${esc(fmtDate(t.due_date))}</div></div>` : ''}`}
    </aside></div>`;
  document.body.append(wrap);
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); location.hash = `#/p/${p.id}`; };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  $('.scrim', wrap).onclick = close; $('.close', wrap).onclick = close;
  window.addEventListener('hashchange', () => wrap.remove(), { once: true });

  bindCompose(wrap, p, t.id, async () => { $('#tmsgs', wrap).innerHTML = msgList((await store.listMessages(p.id, t.id)) || []); });
  if (!S) return;
  const patch = async (o, rerender) => { await guard(() => store.saveTask({ id: t.id, ...o })); Object.assign(t, o); if (rerender) { wrap.remove(); render(); } };
  $('#ttitle', wrap).onchange = (e) => e.target.value.trim() && patch({ title: e.target.value.trim() });
  $('#tdesc', wrap).onchange = (e) => patch({ description: e.target.value });
  $('#tlist', wrap).onchange = (e) => patch({ list_id: e.target.value || null });
  $('#tassignee', wrap).onchange = (e) => patch({ assignee: e.target.value });
  $('#tstart', wrap).onchange = (e) => patch({ start_date: e.target.value || null });
  $('#tdue', wrap).onchange = (e) => patch({ due_date: e.target.value || null }, true);
  $('#tbill', wrap).onchange = (e) => patch({ billable: e.target.checked });
  $$('[data-vis]', wrap).forEach((b) => (b.onclick = () => patch({ visibility: b.dataset.vis }, true)));
  $('#ttimer', wrap).onclick = () => { wrap.remove(); running ? stopTimer() : startTimer(p.id, t.id, t.billable); };
  $('#tman', wrap).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, m = parseDuration(f.dur.value);
    if (!m || Number.isNaN(m)) return toast('Γράψτε διάρκεια, π.χ. 1:30 ή 1,5 ή 45m.');
    await guard(() => store.addTime({ project_id: p.id, task_id: t.id, minutes: m, work_date: f.d.value || today(), note: f.note.value.trim(), billable: t.billable }));
    wrap.remove(); render();
  };
  $('#tdel', wrap).onclick = async () => { if (confirm(`Διαγραφή του task #${t.number}; Δεν αναιρείται.`)) { await guard(() => store.deleteTask(t.id)); close(); } };
}

function composeHtml(channel) {
  return `<form class="compose" id="compose">
    <textarea name="body" rows="3" placeholder="${channel ? 'Γράψτε μήνυμα…' : 'Γράψτε σχόλιο…'}" required></textarea>
    <div class="row"><div class="row">
      ${me.isStaff ? '<label class="check"><input type="checkbox" name="internal"> Εσωτερική σημείωση (δεν τη βλέπει ο πελάτης)</label>' : ''}
      ${channel ? '<label class="check"><input type="checkbox" name="request"> Αίτημα (ticket)</label>' : ''}
    </div><button class="btn">Αποστολή</button></div></form>`;
}
function bindCompose(scope, p, taskId, after) {
  const f = $('#compose', scope);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = f.body.value.trim(); if (!body) return;
    const ok = await guard(() => store.postMessage({ project_id: p.id, task_id: taskId || null, body,
      internal: !!f.internal?.checked, kind: f.request?.checked ? 'request' : 'message' }));
    if (ok) { f.reset(); await after(); }
  };
}

// ------------------------------------------------------------ channel
async function tabChannel(pc, p) {
  const msgs = await guard(() => store.listMessages(p.id, null));
  pc.innerHTML = `<div class="card pad" style="max-width:820px">
    <p class="muted" style="margin:0 0 6px;font-size:13px">${me.isStaff ? 'Ένα κανάλι ανά έργο. Ό,τι γράφεται εδώ το βλέπει ο πελάτης, εκτός από τις εσωτερικές σημειώσεις. Τα αιτήματα (tickets) του πελάτη μπορούν να γίνουν task.'
      : 'Εδώ μπορείτε να στείλετε μηνύματα, ερωτήσεις ή αιτήματα για το έργο. Σημειώστε «Αίτημα» για κάτι που χρειάζεται ενέργεια.'}</p>
    <div id="cmsgs">${msgList(msgs || [])}</div>${composeHtml(true)}</div>`;
  const refresh = async () => { $('#cmsgs', pc).innerHTML = msgList((await store.listMessages(p.id, null)) || []); bindReq(); };
  const bindReq = () => {
    $$('.reqstatus', pc).forEach((s) => (s.onchange = () => guard(() => store.updateMessage(s.dataset.id, { request_status: s.value }))));
    $$('.totask', pc).forEach((b) => (b.onclick = async () => {
      const m = (msgs || []).find((x) => x.id === b.dataset.id) || (await store.listMessages(p.id, null)).find((x) => x.id === b.dataset.id);
      const lists = await store.listLists(p.id);
      await guard(async () => {
        const t = await store.saveTask({ project_id: p.id, list_id: lists[0]?.id || null, title: m.body.split('\n')[0].slice(0, 120), description: m.body, visibility: 'client' });
        await store.updateMessage(m.id, { linked_task_id: t.id, request_status: 'in_progress' });
        location.hash = `#/p/${p.id}/t/${t.id}`;
      });
    }));
  };
  bindReq();
  bindCompose(pc, p, null, refresh);
}

// ------------------------------------------------------------ files
async function tabFiles(pc, p) {
  const files = await guard(() => store.listFiles(p.id));
  const kb = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  pc.innerHTML = `<div class="card pad" style="max-width:820px">
    <form id="up" class="row" style="margin-bottom:14px"><input type="file" name="f" required><button class="btn sm">Ανέβασμα</button><span class="muted" style="font-size:12.5px">Έως 50 MB. Τα αρχεία τα βλέπουν όσοι έχουν πρόσβαση στο έργο.</span></form>
    ${(files || []).length ? `<table class="t"><thead><tr><th>Αρχείο</th><th>Από</th><th>Ημερομηνία</th><th class="r">Μέγεθος</th><th></th></tr></thead><tbody>
    ${files.map((f) => `<tr><td><a href="#" class="dl" data-id="${f.id}">${esc(f.name)}</a></td><td class="muted">${esc(f.uploaded_by_email)}</td><td>${esc(fmtDate(f.created_at))}</td><td class="r mono">${kb(f.size)}</td>
      <td class="r">${me.isStaff ? `<button class="btn ghost sm rm" data-id="${f.id}">Διαγραφή</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Δεν υπάρχουν αρχεία.</div>'}</div>`;
  $('#up', pc).onsubmit = async (e) => {
    e.preventDefault(); const file = e.target.f.files[0]; if (!file) return;
    if (file.size > 52428800) return toast('Το αρχείο ξεπερνά τα 50 MB.');
    await guard(() => store.uploadFile(p.id, file)); render();
  };
  $$('.dl', pc).forEach((a) => (a.onclick = async (e) => {
    e.preventDefault();
    const f = files.find((x) => x.id === a.dataset.id);
    const url = await guard(() => store.fileUrl(f));
    if (url) location.href = url; else toast('Στη δοκιμαστική λειτουργία τα αρχεία δεν αποθηκεύονται.');
  }));
  $$('.rm', pc).forEach((b) => (b.onclick = async () => {
    const f = files.find((x) => x.id === b.dataset.id);
    if (confirm(`Διαγραφή του «${f.name}»; Δεν αναιρείται.`)) { await guard(() => store.deleteFile(f)); render(); }
  }));
}

// ------------------------------------------------------------ time
function timeTable(entries, withProject, rate) {
  const total = entries.reduce((s, e) => s + e.minutes, 0);
  const bill = entries.filter((e) => e.billable).reduce((s, e) => s + e.minutes, 0);
  if (!entries.length) return '<div class="card empty">Δεν υπάρχουν καταχωρίσεις για αυτό το διάστημα.</div>';
  return `<div class="card"><table class="t"><thead><tr><th>Ημερομηνία</th>${withProject ? '<th>Έργο</th>' : ''}<th>Task</th><th>Σημείωση</th><th>Χρεώσιμο</th><th class="r">Ώρες</th><th></th></tr></thead><tbody>
    ${entries.map((e) => `<tr><td>${esc(fmtDate(e.work_date))}</td>${withProject ? `<td>${esc(e.projects?.name)}</td>` : ''}
      <td>${e.tasks ? `<a href="#/p/${e.project_id}/t/${e.task_id}">#${e.tasks.number} ${esc(e.tasks.title)}</a>` : '<span class="muted">Γενικά</span>'}</td>
      <td class="muted">${esc(e.note)}</td><td>${e.billable ? 'Ναι' : '<span class="muted">Όχι</span>'}</td><td class="r mono">${fmtMin(e.minutes)}</td>
      <td class="r"><button class="btn ghost sm deltime" data-id="${e.id}" aria-label="Διαγραφή">×</button></td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="${withProject ? 5 : 4}">Σύνολο · χρεώσιμες ${fmtMin(bill)}${rate ? ` · ${money((bill / 60) * rate)}` : ''}</td><td class="r mono">${fmtMin(total)}</td><td></td></tr></tfoot></table></div>`;
}
function bindTimeDeletes(scope) {
  $$('.deltime', scope).forEach((b) => (b.onclick = async () => { if (confirm('Διαγραφή καταχώρισης χρόνου;')) { await guard(() => store.deleteTime(b.dataset.id)); render(); } }));
}
function exportTime(entries, name) {
  csv([['Ημερομηνία', 'Έργο', 'Task', 'Σημείωση', 'Χρεώσιμο', 'Λεπτά', 'Ώρες'],
    ...entries.map((e) => [e.work_date, e.projects?.name || '', e.tasks ? `#${e.tasks.number} ${e.tasks.title}` : '', e.note, e.billable ? 'Ναι' : 'Όχι', e.minutes, fmtH(e.minutes)])], name);
}
async function tabTime(pc, p) {
  const entries = (await guard(() => store.listTime({ pid: p.id }))) || [];
  const tasks = (await guard(() => store.listTasks(p.id))) || [];
  pc.innerHTML = `<div class="row" style="margin-bottom:14px;justify-content:space-between">
      <button class="btn round ${timer?.project_id === p.id && !timer.task_id ? 'seal' : ''}" id="ptimer">${timer?.project_id === p.id && !timer.task_id ? 'Διακοπή χρονομέτρου' : '▶ Χρονόμετρο για το έργο'}</button>
      <button class="btn line sm" id="pcsv">Εξαγωγή CSV</button></div>
    <form id="pman" class="card pad row" style="margin-bottom:14px;align-items:flex-end">
      <label class="f" style="width:90px">Διάρκεια<input type="text" name="dur" placeholder="1:30" required></label>
      <label class="f" style="width:150px">Ημερομηνία<input type="date" name="d" value="${today()}"></label>
      <label class="f" style="flex:1;min-width:180px">Task<select name="task"><option value="">Γενικά για το έργο</option>${tasks.map((t) => `<option value="${t.id}">#${t.number} ${esc(t.title)}</option>`).join('')}</select></label>
      <label class="f" style="flex:1;min-width:160px">Σημείωση<input type="text" name="note"></label>
      <label class="check" style="padding-bottom:9px"><input type="checkbox" name="bill" checked> Χρεώσιμο</label>
      <button class="btn">Καταχώριση</button></form>
    ${timeTable(entries, false, p.hourly_rate)}`;
  $('#ptimer', pc).onclick = () => (timer?.project_id === p.id && !timer.task_id ? stopTimer() : startTimer(p.id, null, true));
  $('#pcsv', pc).onclick = () => exportTime(entries, `xronos-${p.name}.csv`);
  $('#pman', pc).onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const m = parseDuration(f.dur.value);
    if (!m || Number.isNaN(m)) return toast('Γράψτε διάρκεια, π.χ. 1:30 ή 1,5 ή 45m.');
    await guard(() => store.addTime({ project_id: p.id, task_id: f.task.value || null, minutes: m, work_date: f.d.value || today(), note: f.note.value.trim(), billable: f.bill.checked }));
    render();
  };
  bindTimeDeletes(pc);
}
async function viewTime(main) {
  const q = Object.fromEntries(new URLSearchParams(sessionStorage.getItem('sx-timeq') || ''));
  const from = q.from || monthStart(), to = q.to || today(), pid = q.pid || '';
  const entries = (await guard(() => store.listTime({ pid: pid || undefined, from, to }))) || [];
  const byProject = {};
  for (const e of entries) { const k = e.project_id; byProject[k] ??= { name: e.projects?.name, total: 0, bill: 0 }; byProject[k].total += e.minutes; if (e.billable) byProject[k].bill += e.minutes; }
  main.innerHTML = topbar('Χρόνος') + `<div class="content">
    <form id="tq" class="card pad row" style="margin-bottom:16px;align-items:flex-end">
      <label class="f" style="width:160px">Από<input type="date" name="from" value="${from}"></label>
      <label class="f" style="width:160px">Έως<input type="date" name="to" value="${to}"></label>
      <label class="f" style="flex:1;min-width:200px">Έργο<select name="pid"><option value="">Όλα</option>${projects.map((p) => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <button class="btn">Εφαρμογή</button><button class="btn line" type="button" id="tcsv">Εξαγωγή CSV</button></form>
    <div class="stats">${Object.entries(byProject).map(([id, v]) => {
      const rate = projects.find((p) => p.id === id)?.hourly_rate;
      return `<a class="card stat" style="text-decoration:none" href="#/p/${id}/time"><span class="label" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.name)}</span><b>${fmtMin(v.total)}</b>
        <span class="muted" style="font-size:12.5px">χρεώσιμες ${fmtMin(v.bill)}${rate ? ` · ${money((v.bill / 60) * rate)}` : ''}</span></a>`;
    }).join('')}</div>
    ${timeTable(entries, true)}</div>`;
  $('#tq').onsubmit = (e) => { e.preventDefault(); sessionStorage.setItem('sx-timeq', new URLSearchParams(new FormData(e.target)).toString()); render(); };
  $('#tcsv').onclick = () => exportTime(entries, `xronos-${from}-${to}.csv`);
  bindTimeDeletes(main);
}

// ------------------------------------------------------------ settings
// Greek vocative of a first name, for the greeting: Αρεταίος → Αρεταίε,
// Γιώργος → Γιώργο, Γιάννης → Γιάννη, Ηλίας → Ηλία. Women's names and
// names in Latin letters stay as typed. Maria can still edit the text.
function vocative(n) {
  if (!/^[Ͱ-Ͽἀ-῿]+$/.test(n)) return n;
  const low = n.toLowerCase();
  if (/(ης|ής)$/.test(low)) return n.slice(0, -1);
  if (/(ας|άς)$/.test(low)) return n.slice(0, -1);
  if (!/(ος|ός)$/.test(low)) return n;
  // syllables: diphthongs count once; an unaccented ι/υ before a vowel glides (Γιώργος = 2)
  const V = 'αεηιουωάέήίόύώϊϋΐΰ', plain = 'αεηιουω';
  let syl = 0;
  for (let i = 0; i < low.length; i++) {
    const c = low[i], d = low[i + 1] || '';
    if (!V.includes(c)) continue;
    if ('αεοη'.includes(c) && 'ιίυύ'.includes(d)) { syl++; i++; continue; }
    if (c === 'ο' && 'υύ'.includes(d)) { syl++; i++; continue; }
    if ('ιυ'.includes(c) && V.includes(d) && i > 0) continue;
    syl++;
  }
  return n.slice(0, -2) + (syl <= 2 ? (low.endsWith('ός') ? 'ό' : 'ο') : (low.endsWith('ός') ? 'έ' : 'ε'));
}

// Starting text for a client invitation; Maria edits it before sending.
// The first name goes in as typed: the Greek vocative (Αρεταίε) is hers to fix.
function inviteTemplate(tone, name, project) {
  const first = vocative((name || '').split(/\s+/)[0] || '');
  if (tone === 'plur') return {
    subject: `${project}: ο χώρος του έργου στην πύλη της SphragisAI`,
    body: `${first ? `${first}, καλησπέρα σας` : 'Καλησπέρα σας'},

σας άνοιξα χώρο για το έργο «${project}» στην πύλη πελατών της SphragisAI.

Από εδώ και πέρα, ό,τι επιπλέον χρειάζεστε για το έργο, μια αλλαγή, μια ιδέα ή κάτι που δε δουλεύει όπως περιμένατε, γράψτε το εκεί. Έτσι όλα μένουν σε ένα σημείο και δε χάνονται στα email.

Στη «Συζήτηση» γράφετε αυτό που θέλετε και σημειώνετε «Αίτημα», για να ξέρω ότι περιμένετε κάτι από μένα. Φωτογραφίες και έγγραφα τα ανεβάζετε στα «Αρχεία».

Αν κάτι είναι εκτός όσων έχουμε συμφωνήσει, θα σας πω πρώτα χρόνο και κόστος και μετά ξεκινώ.

Με εκτίμηση,
Μαρία Μπαρτζώκα
SphragisAI`,
  };
  return {
    subject: `${project}: εδώ θα μου γράφεις ό,τι χρειάζεσαι`,
    body: `${first ? `${first}, καλησπέρα` : 'Καλησπέρα'},

σου άνοιξα χώρο για το έργο «${project}» στην πύλη πελατών της SphragisAI.

Από εδώ και πέρα, ό,τι επιπλέον χρειάζεσαι, μια αλλαγή, μια ιδέα ή κάτι που δε δουλεύει όπως το περίμενες, γράψ' το μου εκεί. Έτσι όλα μένουν σε ένα σημείο και δε χάνονται στα email.

Στη «Συζήτηση» γράφεις αυτό που θέλεις και σημειώνεις «Αίτημα», για να ξέρω ότι περιμένεις κάτι από μένα. Φωτογραφίες και έγγραφα τα ανεβάζεις στα «Αρχεία».

Αν κάτι είναι εκτός όσων έχουμε συμφωνήσει, θα σου πω πρώτα χρόνο και κόστος και μετά ξεκινώ.

Μαρία
SphragisAI`,
  };
}
async function tabSettings(pc, p) {
  const [members, invites] = await Promise.all([guard(() => store.listMembers(p.id)), guard(() => store.listInvites(p.id))]).then((r) => r.map((x) => x || []));
  const link = location.origin + location.pathname;
  pc.innerHTML = `<div style="display:grid;gap:18px;max-width:820px">
    <form id="ps" class="card pad" style="display:flex;flex-direction:column;gap:12px">
      <h2 class="sec" style="margin:0">Στοιχεία έργου</h2>
      <div class="grid2"><label class="f">Όνομα έργου<input type="text" name="name" value="${esc(p.name)}" required></label>
      <label class="f">Πελάτης<input type="text" name="client_name" value="${esc(p.client_name)}"></label></div>
      <label class="f">Περιγραφή<input type="text" name="description" value="${esc(p.description)}"></label>
      <div class="grid2"><label class="f">Κατάσταση<select name="status">${[['active', 'Ενεργό'], ['paused', 'Σε παύση'], ['done', 'Ολοκληρώθηκε']].map(([k, v]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="f">Χρέωση ανά ώρα (€)<input type="number" step="0.01" min="0" name="hourly_rate" value="${p.hourly_rate ?? ''}"></label></div>
      <div><button class="btn">Αποθήκευση</button></div></form>
    <div class="card pad">
      <h2 class="sec" style="margin:0 0 4px">Πρόσβαση πελάτη</h2>
      <p class="muted" style="margin:0 0 12px;font-size:13px">Ο πελάτης μπαίνει με πρόσκληση από εδώ, χωρίς κωδικό, και βλέπει μόνο αυτό το έργο: τα tasks που σημειώνετε «Βλέπει ο πελάτης», τη συζήτηση και τα αρχεία. Δε βλέπει εσωτερικά tasks, εσωτερικές σημειώσεις ή χρόνο.</p>
      ${members.length ? `<table class="t" style="margin-bottom:12px"><tbody>${members.map((m) => `<tr><td><b>${esc(m.name || '')}</b> <span class="muted">${esc(m.email)}</span></td><td class="muted">από ${esc(fmtDate(m.invited_at))}</td>
        <td class="r"><button class="btn ghost sm rmm" data-email="${esc(m.email)}">Αφαίρεση</button></td></tr>`).join('')}</tbody></table>` : ''}
      ${invites.length ? `<div class="label" style="margin:4px 0 6px">Ιστορικό προσκλήσεων</div>
      <table class="t" style="margin-bottom:12px"><tbody>${invites.map((i) => {
        const st = i.accepted_at ? `Αποδέχτηκε ${fmtDate(i.accepted_at)}` : i.send_error ? 'Απέτυχε η αποστολή' : i.revoked_at ? 'Ακυρώθηκε, ο σύνδεσμος δεν ισχύει'
          : new Date(i.expires_at) < new Date() ? 'Έληξε' : 'Περιμένει αποδοχή';
        const open = !i.accepted_at;
        return `<tr><td><b>${esc(i.name || '')}</b> <span class="muted">${esc(i.email)}</span>
            <details style="margin-top:4px"><summary class="muted" style="cursor:pointer;font-size:12.5px">${esc(i.subject || 'Κείμενο')}</summary>
            <div style="white-space:pre-wrap;font-size:13px;margin-top:6px;padding:10px;background:var(--soft);border-radius:8px">${esc(i.body || '')}</div></details></td>
          <td class="muted" style="white-space:nowrap">Στάλθηκε ${esc(fmtWhen(i.sent_at))}<br><span class="${i.send_error ? 'late' : ''}">${esc(st)}</span></td>
          <td class="r" style="white-space:nowrap">${i.resend_id ? `<a class="btn ghost sm" target="_blank" rel="noopener" href="https://resend.com/emails/${encodeURIComponent(i.resend_id)}" title="Η κατάσταση παράδοσης στο Resend">Παράδοση ↗</a>` : ''}${open ? ` <button class="btn ghost sm rsi" data-id="${esc(i.id)}" title="Ανοίγει το κείμενο στη φόρμα για διόρθωση πριν σταλεί">Ξαναστείλε…</button>` : ''}${open && !i.revoked_at && !i.send_error ? ` <button class="btn ghost sm rvi" data-id="${esc(i.id)}" style="color:var(--seal)">Ακύρωση</button>` : ''}</td></tr>`;
      }).join('')}</tbody></table>` : ''}
      <form id="invf" style="display:flex;flex-direction:column;gap:10px;border-top:1px solid var(--line);padding-top:14px">
        <div class="label">Νέα πρόσκληση</div>
        <div class="grid2"><label class="f">Όνομα<input type="text" name="name" placeholder="π.χ. Αρεταίος Παππάς" required></label>
        <label class="f">Email<input type="email" name="email" placeholder="email πελάτη" required></label></div>
        <div class="row" style="gap:14px;font-size:13px"><span class="muted">Κείμενο:</span>
          <label class="check"><input type="radio" name="tone" value="sing" checked> στον ενικό</label>
          <label class="check"><input type="radio" name="tone" value="plur"> στον πληθυντικό</label></div>
        <label class="f">Θέμα<input type="text" name="subject" maxlength="200" required></label>
        <label class="f">Κείμενο πρόσκλησης<textarea name="body" rows="13" maxlength="5000" required></textarea></label>
        <p class="muted" style="margin:0;font-size:12.5px">Φεύγει από το noreply@sphragisai.com με κουμπί «Δείτε την πρόσκληση», και οι απαντήσεις έρχονται σε εσάς. Ο πελάτης παίρνει πρόσβαση μόλις πατήσει «Αποδοχή». Ο σύνδεσμος ισχύει 14 ημέρες.</p>
        <div><button class="btn" id="invsend">Αποστολή πρόσκλησης</button></div>
      </form>    </div>
    <div class="card pad"><h2 class="sec" style="margin:0 0 8px">Διαγραφή έργου</h2>
      <p class="muted" style="margin:0 0 10px;font-size:13px">Σβήνει μόνιμα tasks, μηνύματα, χρόνο και αρχεία του έργου.</p><button class="btn ghost" id="delp" style="color:var(--seal)">Διαγραφή έργου</button></div></div>`;
  $('#ps', pc).onsubmit = async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    await guard(async () => {
      await store.saveProject({ id: p.id, name: d.name.trim(), client_name: d.client_name.trim(), description: d.description.trim(), status: d.status, hourly_rate: d.hourly_rate ? Number(d.hourly_rate) : null });
      projects = await store.listProjects(); toast('Αποθηκεύτηκε.'); render();
    });
  };
  $$('.rmm', pc).forEach((b) => (b.onclick = async () => { if (confirm(`Αφαίρεση πρόσβασης για ${b.dataset.email};`)) { await guard(() => store.removeMember(p.id, b.dataset.email)); render(); } }));
  const f = $('#invf', pc);
  let edited = false;
  const fill = () => {
    if (edited) return;
    const t = inviteTemplate($('input[name=tone]:checked', f).value, f.elements.name.value.trim(), p.name);
    f.subject.value = t.subject; f.body.value = t.body;
  };
  fill();
  f.elements.name.oninput = fill;
  $$('input[name=tone]', f).forEach((r) => (r.onchange = () => { if (!edited || confirm('Να αντικατασταθεί το κείμενο που αλλάξατε;')) { edited = false; fill(); } }));
  f.body.oninput = f.subject.oninput = () => (edited = true);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#invsend', f); btn.disabled = true;
    await guard(async () => {
      const r = await store.sendInvite({ project_id: p.id, email: f.email.value.trim(), name: f.elements.name.value.trim(), subject: f.subject.value.trim(), body: f.body.value });
      toast(`Η πρόσκληση στάλθηκε στο ${r.sent}.`);
      if (r.demo_link) console.info('Δοκιμαστικός σύνδεσμος πρόσκλησης:', r.demo_link);
      render();
    });
    btn.disabled = false;
  };
  $$('.rsi', pc).forEach((b) => (b.onclick = () => {
    const i = invites.find((x) => x.id === b.dataset.id); if (!i) return;
    f.elements.name.value = i.name || ''; f.email.value = i.email; f.subject.value = i.subject || ''; f.body.value = i.body || '';
    edited = true;
    f.scrollIntoView({ behavior: 'smooth', block: 'start' }); f.body.focus();
    toast('Το κείμενο είναι στη φόρμα. Διορθώστε το και πατήστε «Αποστολή πρόσκλησης». Η παλιά πρόσκληση θα ακυρωθεί.');
  }));
  $$('.rvi', pc).forEach((b) => (b.onclick = async () => { const i = invites.find((x) => x.id === b.dataset.id); if (confirm(`Ακύρωση της πρόσκλησης προς ${i?.email || ''};\n\nΟ σύνδεσμος που έχει ήδη στο email του θα σταματήσει να ισχύει και δε θα μπορεί να μπει.`)) { await guard(() => store.revokeInvite(b.dataset.id)); render(); } }));
  $('#delp', pc).onclick = async () => {
    if (prompt(`Για διαγραφή γράψτε το όνομα του έργου: ${p.name}`) !== p.name) return;
    await guard(async () => { await store.deleteProject(p.id); projects = await store.listProjects(); location.hash = '#/projects'; });
  };
}

boot();

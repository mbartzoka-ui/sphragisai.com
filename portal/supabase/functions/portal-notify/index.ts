// Email alerts for new posts in the portal (Supabase Edge Function).
// A client writes or uploads: email to SphragisAI (NOTIFY_TO).
// SphragisAI writes (not internal; on a task only if the client sees it) or
// uploads: one email to each member of the project.
//
// Called by the database (trigger notify_new_post in migrate-004-notify.sql,
// via pg_net) with only { table, id } after a message or file is inserted.
// The function reads the row itself with the secret key and decides; a caller
// can therefore only trigger the one alert that a real, recent row is
// due, never send its own text. notified_at makes each alert go out once.
//
// Deploy with JWT verification off (the database calls it without a user).
// Secrets: RESEND_API_KEY (shared with portal-invite). Optional: NOTIFY_TO,
// PORTAL_URL, MAIL_FROM.
import { createClient } from 'npm:@supabase/supabase-js@2';

const PORTAL_URL = Deno.env.get('PORTAL_URL') || 'https://sphragisai.com/portal/';
const MAIL_FROM = Deno.env.get('MAIL_FROM') || 'SphragisAI portal <noreply@sphragisai.com>';
const NOTIFY_TO = (Deno.env.get('NOTIFY_TO') || 'maria@sphragisai.com').split(',').map((s) => s.trim()).filter(Boolean);
const MAX_AGE_MS = 15 * 60 * 1000;

function secretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) { try { const k = JSON.parse(keys); if (k.default) return k.default; } catch { /* fall through */ } }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!legacy) throw new Error('No secret key available to the function.');
  return legacy;
}
const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function isStaff(email: string) {
  const { data, error } = await admin.from('staff').select('email').eq('email', (email || '').toLowerCase()).maybeSingle();
  if (error) throw error;
  return !!data;
}

// Mark the row as notified; only the first caller gets true.
async function claim(table: string, id: string) {
  const { data, error } = await admin.from(table).update({ notified_at: new Date().toISOString() }).eq('id', id).is('notified_at', null).select('id');
  if (error) throw error;
  return !!data?.length;
}

// Keep a short code when sending fails (clients can read their own rows);
// the full reason goes to the function logs only.
class SendError extends Error { constructor(public code: string, detail: string) { super(detail); } }
async function fail(table: string, id: string, e: unknown) {
  console.error(e);
  const code = e instanceof SendError ? e.code : 'send failed';
  await admin.from(table).update({ notify_error: code }).eq('id', id);
}

function html(title: string, who: string, quote: string, link: string, linkText: string, footer: string) {
  const q = quote ? `<div style="margin:14px 0 0;padding:12px 14px;background:#EEF1F6;border-left:3px solid #C8323A;border-radius:6px;white-space:pre-wrap">${esc(quote)}</div>` : '';
  return `<!doctype html><html><body style="margin:0;background:#F4F6FA;padding:24px 12px;font-family:Inter,Segoe UI,Arial,sans-serif;color:#2A3149">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border:1px solid #D5DAE5;border-radius:10px">
<tr><td style="padding:18px 26px;border-bottom:1px solid #D5DAE5;font-weight:700;font-size:16px;color:#0B1020"><span style="color:#8892AB">{</span>Σ<span style="color:#8892AB">}</span> sphragis<span style="color:#8892AB">AI</span> · πύλη πελατών</td></tr>
<tr><td style="padding:20px 26px 6px;font-size:15px;line-height:1.55"><b>${esc(title)}</b><br><span style="color:#475069">${esc(who)}</span>${q}</td></tr>
<tr><td style="padding:14px 26px 24px"><a href="${esc(link)}" style="display:inline-block;background:#0B1020;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">${esc(linkText)}</a>
<p style="margin:12px 0 0;font-size:12px;color:#475069">${esc(footer)}</p></td></tr>
</table></td></tr></table></body></html>`;
}

type Mail = { to: string[]; subject: string; title: string; who: string; quote: string; link: string; linkText: string; footer: string };

async function send(m: Mail) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new SendError('no key', 'RESEND_API_KEY missing');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: MAIL_FROM, to: m.to, subject: m.subject,
      html: html(m.title, m.who, m.quote, m.link, m.linkText, m.footer),
      text: `${m.title}\n${m.who}\n\n${m.quote}\n\n${m.linkText}: ${m.link}\n\n${m.footer}`,
    }),
  });
  if (!r.ok) throw new SendError(`resend ${r.status}`, `Resend ${r.status}: ${(await r.text()).slice(0, 300)}`);
}

// One email per member, so clients never see each other's addresses.
// Tries every recipient; records the first error at the end.
async function sendAll(table: string, id: string, mails: Mail[]) {
  let first: unknown = null;
  for (const m of mails) {
    try { await send(m); } catch (e) { console.error(e); first ??= e; }
  }
  if (first) { await fail(table, id, first); throw first; }
}

async function members(projectId: string): Promise<string[]> {
  const { data, error } = await admin.from('project_members').select('email').eq('project_id', projectId);
  if (error) throw error;
  return (data || []).map((r: { email: string }) => r.email).filter((e: string) => !NOTIFY_TO.includes(e));
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const recent = (iso: string) => Date.now() - new Date(iso).getTime() < MAX_AGE_MS;
const TO_STAFF = 'Απάντησε από το portal, όχι σε αυτό το e-mail, για να μείνουν όλα στο ίδιο σημείο.';
const TO_CLIENT = 'Απαντήστε από το portal, όχι σε αυτό το e-mail, για να μείνουν όλα στο ίδιο σημείο.';

async function handle(a: { table?: string; id?: string }) {
  if (!a.id || !UUID.test(a.id)) return { skipped: 'bad id' };

  if (a.table === 'messages') {
    const { data: m, error: mErr } = await admin.from('messages').select('*, projects(name), tasks!messages_task_id_fkey(number,title,visibility)').eq('id', a.id).maybeSingle();
    if (mErr) throw mErr;
    if (!m) return { skipped: 'not found' };
    if (m.internal || m.notified_at || !recent(m.created_at)) return { skipped: 'internal, old or done' };
    const project = m.projects?.name || 'Έργο';
    const where = m.task_id && m.tasks ? ` στο #${m.tasks.number} ${m.tasks.title}` : '';
    const link = m.task_id ? `${PORTAL_URL}#/p/${m.project_id}/t/${m.task_id}` : `${PORTAL_URL}#/p/${m.project_id}/channel`;
    const quote = clip(m.body, 3000);

    if (await isStaff(m.author_email)) {
      // SphragisAI wrote: tell the clients of the project, if they can see it.
      if (m.task_id && m.tasks?.visibility !== 'client') return { skipped: 'task not visible to client' };
      const to = await members(m.project_id);
      if (!to.length) return { skipped: 'no members' };
      if (!await claim('messages', m.id)) return { skipped: 'already notified' };
      const what = m.task_id ? 'Νέο σχόλιο σε task' : 'Νέο μήνυμα';
      const who = m.author_name ? `${m.author_name} · SphragisAI` : 'SphragisAI';
      await sendAll('messages', m.id, to.map((e) => ({ to: [e], subject: `${project}: ${what.toLowerCase()} από SphragisAI`, title: `${what}${where} · ${project}`, who, quote, link, linkText: 'Άνοιγμα στο portal', footer: TO_CLIENT })));
      return { notified: 'members', count: to.length };
    }

    if (!await claim('messages', m.id)) return { skipped: 'already notified' };
    const who = m.author_name ? `${m.author_name} (${m.author_email})` : m.author_email;
    const what = m.kind === 'request' ? 'Νέο αίτημα' : m.task_id ? 'Νέο σχόλιο σε task' : 'Νέο μήνυμα';
    await sendAll('messages', m.id, [{ to: NOTIFY_TO, subject: `${m.author_name || m.author_email}: ${what.toLowerCase()} στο ${project}`, title: `${what}${where} · ${project}`, who, quote, link, linkText: 'Απάντησε στο portal', footer: TO_STAFF }]);
    return { notified: 'staff' };
  }

  if (a.table === 'files') {
    const { data: f, error: fErr } = await admin.from('files').select('*, projects(name)').eq('id', a.id).maybeSingle();
    if (fErr) throw fErr;
    if (!f) return { skipped: 'not found' };
    if (f.notified_at || !recent(f.created_at)) return { skipped: 'old or done' };
    const project = f.projects?.name || 'Έργο';
    const link = `${PORTAL_URL}#/p/${f.project_id}/files`;

    if (await isStaff(f.uploaded_by_email)) {
      const to = await members(f.project_id);
      if (!to.length) return { skipped: 'no members' };
      if (!await claim('files', f.id)) return { skipped: 'already notified' };
      await sendAll('files', f.id, to.map((e) => ({ to: [e], subject: `${project}: νέο αρχείο από SphragisAI`, title: `Νέο αρχείο · ${project}`, who: 'SphragisAI', quote: f.name, link, linkText: 'Άνοιγμα στα Αρχεία', footer: TO_CLIENT })));
      return { notified: 'members', count: to.length };
    }

    if (!await claim('files', f.id)) return { skipped: 'already notified' };
    await sendAll('files', f.id, [{ to: NOTIFY_TO, subject: `${f.uploaded_by_email}: νέο αρχείο στο ${project}`, title: `Νέο αρχείο · ${project}`, who: f.uploaded_by_email, quote: f.name, link, linkText: 'Άνοιγμα στα Αρχεία', footer: TO_STAFF }]);
    return { notified: 'staff' };
  }

  return { skipped: 'unknown table' };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  try { return reply(await handle(await req.json())); }
  catch (e) { console.error(e); return reply({ error: 'failed' }, 500); }
});

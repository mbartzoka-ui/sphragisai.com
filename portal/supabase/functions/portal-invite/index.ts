// Client invitations for the SphragisAI portal (Supabase Edge Function).
//
//   send    staff only: stores the invitation, emails the text through Resend
//   resend  staff only: new link for a pending invitation, emails it again
//   revoke  staff only: cancels a pending invitation
//   status  staff only: delivery status of the last email, from Resend
//   peek    anyone with the link: project name and who invited, for the page
//   accept  anyone with the link: grants access, returns a one-time sign-in
//
// The link carries a random token; only its SHA-256 hash is stored. Access is
// granted on accept (a POST from the button), never on opening the link, so
// mail scanners that open links cannot accept for the client.
//
// Deploy with JWT verification off (the portal's publishable key is not a
// JWT); send/resend/revoke check the caller's session here instead.
// Secrets: RESEND_API_KEY. Optional: PORTAL_URL, MAIL_FROM, REPLY_TO.
import { createClient } from 'npm:@supabase/supabase-js@2';

const PORTAL_URL = Deno.env.get('PORTAL_URL') || 'https://sphragisai.com/portal/';
const MAIL_FROM = Deno.env.get('MAIL_FROM') || 'SphragisAI <noreply@sphragisai.com>';
const DAYS = 14;
// Client replies go to Maria, also when Claude (the agent account) sends.
const REPLY_TO = Deno.env.get('REPLY_TO') || 'maria@sphragisai.com';

function secretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) { try { const k = JSON.parse(keys); if (k.default) return k.default; } catch { /* fall through */ } }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!legacy) throw new Error('No secret key available to the function.');
  return legacy;
}
const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
class Fail extends Error { constructor(msg: string, public status = 400) { super(msg); } }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const newToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function hash(token: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return [...d].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function staffCaller(req: Request) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) throw new Fail('Χρειάζεται σύνδεση.', 401);
  const { data, error } = await admin.auth.getUser(jwt);
  const email = data?.user?.email?.toLowerCase();
  if (error || !email) throw new Fail('Χρειάζεται σύνδεση.', 401);
  const { data: s } = await admin.from('staff').select('email').eq('email', email).maybeSingle();
  if (!s) throw new Fail('Μόνο η SphragisAI στέλνει προσκλήσεις.', 403);
  return { email, name: (data.user.user_metadata?.name as string) || '' };
}

async function byToken(token: unknown) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) throw new Fail('Μη έγκυρος σύνδεσμος.', 404);
  const { data } = await admin.from('invitations').select('*, projects(name)').eq('token_hash', await hash(token)).maybeSingle();
  if (!data) throw new Fail('Η πρόσκληση δε βρέθηκε.', 404);
  return data;
}
const stateOf = (inv: any) => inv.revoked_at || inv.send_error ? 'revoked' : inv.accepted_at ? 'accepted' : new Date(inv.expires_at) < new Date() ? 'expired' : 'pending';

function mailHtml(body: string, project: string, link: string) {
  const paras = body.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;background:#F4F6FA;padding:24px 12px;font-family:Inter,Segoe UI,Arial,sans-serif;color:#2A3149">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border:1px solid #D5DAE5;border-radius:10px">
<tr><td style="padding:22px 28px;border-bottom:1px solid #D5DAE5;font-weight:700;font-size:18px;color:#0B1020"><span style="color:#8892AB">{</span>Σ<span style="color:#8892AB">}</span> sphragis<span style="color:#8892AB">AI</span><span style="display:inline-block;width:8px;height:16px;background:#C8323A;margin-left:3px;vertical-align:-2px"></span></td></tr>
<tr><td style="padding:24px 28px 8px;font-size:15px;line-height:1.6">${paras}</td></tr>
<tr><td style="padding:4px 28px 26px"><a href="${esc(link)}" style="display:inline-block;background:#0B1020;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Δείτε την πρόσκληση</a>
<p style="margin:14px 0 0;font-size:12px;color:#475069">Έργο: ${esc(project)} · Ο σύνδεσμος ισχύει ${DAYS} ημέρες.</p></td></tr>
</table></td></tr></table></body></html>`;
}

async function mail(inv: any, project: string, token: string, replyTo: string) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) throw new Fail('Λείπει το κλειδί αποστολής (RESEND_API_KEY).', 500);
  const link = `${PORTAL_URL}#/invite/${token}`;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: MAIL_FROM, to: [inv.email], reply_to: replyTo, subject: inv.subject,
      html: mailHtml(inv.body, project, link),
      text: `${inv.body.trim()}\n\nΔείτε την πρόσκληση: ${link}\n(ισχύει ${DAYS} ημέρες)`,
    }),
  });
  if (!r.ok) throw new Fail(`Η αποστολή απέτυχε (${r.status}): ${(await r.text()).slice(0, 200)}`, 502);
  return ((await r.json().catch(() => ({}))) as { id?: string }).id || null;
}

// Send, and record the outcome on the invitation either way.
async function mailAndRecord(inv: any, project: string, token: string) {
  try {
    const id = await mail(inv, project, token, REPLY_TO);
    await admin.from('invitations').update({ resend_id: id, send_error: null }).eq('id', inv.id);
  } catch (e) {
    await admin.from('invitations').update({ send_error: (e as Error).message.slice(0, 500) }).eq('id', inv.id);
    throw e;
  }
}

async function handle(req: Request, a: any) {
  switch (a.action) {
    case 'send': {
      const who = await staffCaller(req);
      const email = String(a.email || '').trim().toLowerCase();
      const body = String(a.body || '');
      const subject = String(a.subject || '').trim() || 'Πρόσκληση στην πύλη πελατών της SphragisAI';
      if (!EMAIL.test(email)) throw new Fail('Μη έγκυρο email.');
      if (!body.trim() || body.length > 5000) throw new Fail('Το κείμενο πρέπει να έχει από 1 έως 5.000 χαρακτήρες.');
      if (subject.length > 200) throw new Fail('Το θέμα είναι πολύ μεγάλο.');
      const { data: p } = await admin.from('projects').select('id, name').eq('id', a.project_id).maybeSingle();
      if (!p) throw new Fail('Το έργο δε βρέθηκε.', 404);
      await admin.from('invitations').update({ revoked_at: new Date().toISOString() })
        .eq('project_id', p.id).eq('email', email).is('accepted_at', null).is('revoked_at', null).is('send_error', null);
      const token = newToken();
      const { data: inv, error } = await admin.from('invitations').insert({
        project_id: p.id, email, name: String(a.name || '').trim().slice(0, 200), subject, body,
        token_hash: await hash(token), invited_by: who.email,
        expires_at: new Date(Date.now() + DAYS * 864e5).toISOString(),
      }).select().single();
      if (error) throw new Fail(error.message, 500);
      await mailAndRecord(inv, p.name, token);
      return { sent: email, id: inv.id };
    }
    case 'resend': {
      const who = await staffCaller(req);
      const { data: inv } = await admin.from('invitations').select('*, projects(name)').eq('id', a.id).maybeSingle();
      if (!inv) throw new Fail('Η πρόσκληση δε βρέθηκε.', 404);
      if (inv.accepted_at) throw new Fail('Ο πελάτης την έχει ήδη αποδεχτεί.');
      const token = newToken();
      await admin.from('invitations').update({ token_hash: await hash(token), revoked_at: null, send_error: null, sent_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + DAYS * 864e5).toISOString() }).eq('id', inv.id);
      await mailAndRecord(inv, inv.projects?.name || '', token);
      return { sent: inv.email };
    }
    case 'revoke': {
      await staffCaller(req);
      await admin.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', a.id).is('accepted_at', null);
      return { revoked: true };
    }
    case 'status': {
      await staffCaller(req);
      const { data: inv } = await admin.from('invitations').select('resend_id, send_error').eq('id', a.id).maybeSingle();
      if (!inv) throw new Fail('Η πρόσκληση δε βρέθηκε.', 404);
      if (inv.send_error) return { status: 'failed', detail: inv.send_error };
      if (!inv.resend_id) return { status: 'unknown' };
      const r = await fetch(`https://api.resend.com/emails/${encodeURIComponent(inv.resend_id)}`, { headers: { authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}` } });
      if (!r.ok) return { status: 'unknown' };
      const j = await r.json();
      return { status: j.last_event || 'unknown' };
    }
    case 'peek': {
      const inv = await byToken(a.token);
      return { state: stateOf(inv), project: inv.projects?.name || '', name: inv.name, email: inv.email, expires_at: inv.expires_at };
    }
    case 'accept': {
      const inv = await byToken(a.token);
      const st = stateOf(inv);
      if (st === 'revoked') throw new Fail('Η πρόσκληση ακυρώθηκε. Ζητήστε νέα από τη SphragisAI.', 410);
      if (st === 'expired') throw new Fail('Η πρόσκληση έληξε. Ζητήστε νέα από τη SphragisAI.', 410);
      if (st === 'accepted') return { accepted: true, already: true, email: inv.email };
      // Claim the invitation first, so two clicks cannot both get a sign-in.
      const { data: claimed } = await admin.from('invitations').update({ accepted_at: new Date().toISOString() })
        .eq('id', inv.id).is('accepted_at', null).is('revoked_at', null).select('id');
      if (!claimed?.length) return { accepted: true, already: true, email: inv.email };
      const { error: memberErr } = await admin.from('project_members').upsert({ project_id: inv.project_id, email: inv.email, name: inv.name || '' }, { onConflict: 'project_id,email', ignoreDuplicates: true });
      if (memberErr) { await admin.from('invitations').update({ accepted_at: null }).eq('id', inv.id); throw new Fail(memberErr.message, 500); }
      // One-time sign-in for the invited address, so the client lands inside.
      // Only on the first accept: afterwards the link is not a login.
      const created = await admin.auth.admin.createUser({ email: inv.email, email_confirm: true, user_metadata: inv.name ? { name: inv.name } : {} });
      if (created.error && !/already|registered|exists/i.test(created.error.message)) throw new Fail(created.error.message, 500);
      const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: inv.email });
      if (error || !data?.properties?.hashed_token) throw new Fail('Η σύνδεση δεν ολοκληρώθηκε. Δοκιμάστε από τη σελίδα σύνδεσης.', 500);
      return { accepted: true, email: inv.email, token_hash: data.properties.hashed_token, project_id: inv.project_id };
    }
    default: throw new Fail('Άγνωστη ενέργεια.');
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  try { return reply(await handle(req, await req.json())); }
  catch (e) { const f = e instanceof Fail ? e : new Fail('Κάτι πήγε στραβά.', 500); if (!(e instanceof Fail)) console.error(e); return reply({ error: f.message }, f.status); }
});

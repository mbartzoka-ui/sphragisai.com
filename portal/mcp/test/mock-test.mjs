import w, { parseMinutes } from '../worker.js';
const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'k', AGENT_EMAIL: 'a@b', AGENT_PASSWORD: 'p', MCP_PATH_TOKEN: 'tok123' };
const calls = [];
const P = { id: '11111111-1111-1111-1111-111111111111', name: 'Εφαρμογή 42001', client_name: 'Α' };
globalThis.fetch = async (url, init = {}) => {
  calls.push([init.method || 'GET', url, init.body]);
  const u = String(url);
  const R = (o) => new Response(JSON.stringify(o), { status: 200 });
  if (u.includes('/auth/v1/token')) return R({ access_token: 'jwt', expires_in: 3600 });
  if (u.includes('/rest/v1/projects?')) return R([P]);
  if (u.includes('/rest/v1/tasks?') && (init.method||'GET')==='GET') return R([{ id: '22222222-2222-2222-2222-222222222222', number: 3, title: 'T3', visibility: 'internal', billable: true, project_id: P.id }]);
  if (u.includes('/rest/v1/time_entries') && init.method === 'POST') return R([{ ...JSON.parse(init.body), id: 'e1' }]);
  if (u.includes('/rest/v1/messages') && init.method === 'POST') return R([{ id: 'm1', ...JSON.parse(init.body) }]);
  return R([]);
};
const call = async (path, body) => { const r = await w.fetch(new Request('https://h' + path, { method: 'POST', body: JSON.stringify(body) }), env); return [r.status, r.status === 200 ? await r.json() : null]; };
console.log('wrong token', (await call('/mcp/nope', {}))[0]);
console.log('init', (await call('/mcp/tok123', { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }))[1].result.serverInfo);
const tl = (await call('/mcp/tok123', { jsonrpc: '2.0', id: 2, method: 'tools/list' }))[1].result.tools;
console.log('tools', tl.map(t => t.name).join(','));
const tc = async (name, args) => JSON.parse((await call('/mcp/tok123', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name, arguments: args } }))[1].result.content[0].text);
console.log('log_time', await tc('log_time', { project: '42001', task: '#3', duration: '1:30', note: 'x' }));
console.log('post client no confirm', (await tc('post_message', { project: '42001', body: 'Γεια' })).needs_confirmation);
console.log('post internal', await tc('post_message', { project: '42001', body: 'note', internal: true }));
console.log('task to client no confirm', (await tc('update_task', { project: '42001', task: '#3', visibility: 'client' })).needs_confirmation);
console.log('invite no confirm', (await tc('invite_client', { project: '42001', email: 'C@x.gr' })).needs_confirmation);
console.log('notif', (await w.fetch(new Request('https://h/mcp/tok123', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) }), env)).status);
console.log('minutes', parseMinutes('1.5h'), parseMinutes(90), parseMinutes('45m'), parseMinutes('2'));
console.log('writes', calls.filter(c => c[0] !== 'GET' && !c[1].includes('auth')).map(c => c[1].split('/rest/v1/')[1]));
// client-visible task edits and project edits with members need confirm
// hourly rate comes from project_rates (staff-only), not from projects
calls.length = 0;
await tc('update_project', { project: '42001', hourly_rate: 70 });
console.log('rate upsert', calls.filter(c => c[0] === 'POST' && c[1].includes('project_rates')).length === 1,
  calls.some(c => c[0] === 'PATCH' && c[1].includes('/projects?')) === false);

# Portal MCP server

Lets Claude work in the SphragisAI client portal on Maria's behalf: projects,
tasks, time, client requests and project messages. Cloudflare Worker,
MCP over HTTP (JSON responses), no dependencies.

## Safety

- Signs in as its own staff account (`claude-agent@sphragisai.com`), not with
  the service key. Row level security still applies, and messages show
  "Claude για Μαρία Μπαρτζώκα" as author.
- Anything a client would see needs `confirm: true`, which Claude sends only
  after Maria approves that exact action: a message in the client channel,
  a task made client-visible, changing a request, inviting a client. Without
  it the tool changes nothing and returns a preview. This also covers any
  edit to a task the client already sees, and edits to the name, client,
  description or status of a project that has client members.
- `confirm` is sent by Claude itself, so it is a guard, not a lock. In
  claude.ai, keep the write tools of this connector on "ask before use".
- No delete tools.
- Endpoint is `/mcp/<MCP_PATH_TOKEN>`; every other path returns 404. Treat
  the full URL as a secret. To revoke: set a new `MCP_PATH_TOKEN`, or remove
  the agent from `public.staff`.

## Tools

list_projects, get_project, create_project, update_project, create_tasks,
update_task, log_time, time_report, list_requests, update_request,
read_channel, post_message, invite_client (στέλνει πρόσκληση μέσω της Edge Function portal-invite· πρόσβαση μόνο με αποδοχή).

## Setup (once)

1. Supabase → Authentication → Users → Add user → Create new user:
   `claude-agent@sphragisai.com`, a long generated password, Auto Confirm on.
2. SQL Editor: `insert into public.staff(email) values ('claude-agent@sphragisai.com');`
3. In this folder:
   ```
   npx wrangler deploy
   npx wrangler secret put AGENT_PASSWORD      # paste the password from step 1
   npx wrangler secret put MCP_PATH_TOKEN      # a long random string
   ```
4. Keep the connector URL out of synced folders (e.g. not in Google Drive).
   claude.ai → Settings → Connectors → Add custom connector:
   `https://sphragis-portal-mcp.<account>.workers.dev/mcp/<MCP_PATH_TOKEN>`

## Test

`node test/mock-test.mjs` runs the protocol and confirmation checks against a
mocked Supabase.

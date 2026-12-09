# Ticket Manager
The server-side TicketManager registers implementations of TicketProvider (list/get). Each adapter normalizes remote tickets into the shared Ticket model. Linear is the initial provider; no Linear Agent, OAuth app, webhook or mutation is used.

## Setup
1. In Linear, Settings > Account > Security & Access, create a personal API key with Read permission and restrict teams as appropriate. Workspace policy may disable member key creation.
2. Set WORKTREEHUB_LINEAR_API_KEY in the WorktreeHub server's root .env (never in frontend config) and restart.
3. Install and authenticate Claude Code (claude) or Codex (codex) on the WorktreeHub host.
4. Register local Git projects and configure their default branches and finite setup scripts.

Open Tickets from the header. The default view lists assigned, non-completed/non-canceled issues, sorted by update time. Switch to all accessible issues or include closed ones; refresh queries Linear and Load more follows the upstream cursor. Search filters only the loaded pages. Select a ticket, local project and agent and start work. The original issue is not modified. No auto-PR, merge or deploy is performed.

A deterministic branch (provider, identifier and hash of provider/issue ID) isolates work per ticket and repository. Repeated launches reuse the worktree and its running ticket terminal; the mapping is persisted in SQLite. A stopped terminal can be relaunched. Setup runs before the agent in the same terminal, and a failing setup stops the launch. Setup scripts must terminate (do not use a foreground dev server). Setup runs again when explicitly relaunching a stopped task; existing dirty work is preserved. The base is the configured local default branch, not automatically fetched. Terminal process exit does not establish that the ticket was fixed. No automatic recovery or background polling is provided.

The selected ticket title, description and URL are sent to the installed coding agent as untrusted task context. Comments/attachments are not fetched by v1. The prompt is passed as argv to the PTY, not shell interpolation; keys stay server-side and are removed from child PTY environment. Only use company data with approved tools and credentials. Local terminal users have host-level access regardless.

## Browser session API
- GET /api/tickets/providers
- GET /api/tickets?provider=linear&scope=mine&includeClosed=false&cursor=...
- POST /api/tickets/start with provider, id, projectId, agent (claude or codex)

These use the existing session authentication and same-origin checks. No new public endpoint. For another provider implement TicketProvider, register it in app.ts, and supply server-side credentials. UI and launch service stay provider-neutral.

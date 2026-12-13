# Ordio MCP

**Ordio MCP — Model Context Protocol server exposing Ordio data and actions to AI assistants.**

Ordio MCP turns the [Ordio](https://getordio.com) restaurant operations platform into a set of structured tools, resources, and prompts that any AI assistant can use. Ask Claude (or any MCP-capable agent) to check inventory, draft a purchase order, schedule a shift, or run a variance report — and it can do so safely, scoped to your organization.

## What is MCP?

The [Model Context Protocol](https://modelcontextprotocol.io) is an open standard for connecting AI assistants to external systems. An MCP server exposes capabilities (tools, resources, prompts) over a simple JSON-RPC interface; an MCP client (such as Claude Desktop, Claude Code, or Windsurf) connects to the server and lets the model call those capabilities on the user's behalf.

## Highlights

- **Every tool ordio's assistant has** (about 240 today) across inventory, recipes, menu, purchase orders, invoices, vendors, scheduling, shift requests, availability, timesheets and the time clock, hiring, onboarding, training, SOPs, tasks, kitchen display and stations, counts, sales, labor, forecasts, reviews, team chat, alerts, Oracle and multi-location rollups
- **One catalog, no drift:** tools come from the ordio API's assistant catalog, the same permission-gated gateway the in-app assistant and voice use. A tool added to ordio appears here with no change to this repo
- **MCP tool annotations on every tool:** `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`, so ChatGPT, Claude, Meta and other clients can auto-run reads and ask before writes
- **Streamable HTTP** (MCP spec 2025-06-18) for hosted clients, plus **stdio** for local ones
- Per-caller scoping: each person sees only the tools their ordio role allows, in their own location
- 5 organization resources and 6 prompt workflows

## Available tools

The tool list is whatever the signed-in person's ordio role allows, served by `GET /api/v1/orgs/:orgId/assistant/tools?surface=mcp`. Each entry carries its MCP annotations, derived in ordio-api (`src/services/chat-tools/mcp-annotations.ts`):

| Hint | Rule |
|------|------|
| `readOnlyHint` | the tool does not write |
| `destructiveHint` | any write except a pure addition or a reversible flag (create, add, log, assign, mark read, snooze, clock in, restore…); money, bulk and removal tiers are always destructive |
| `idempotentHint` | reads, and writes that set a state (update, set, archive, approve, publish, dismiss…) |
| `openWorldHint` | only tools that reach outside ordio: `reply_to_review` (public Google reply), `sync_square_sales` |

What the catalog will not do, on purpose:

- **No deletes.** The assistant never destroys data; archive and restore tools are there instead.
- **Confirm-gated writes don't run from here.** Most writes need a person's confirmation in ordio. Over MCP such a call returns a preview of what would change and changes nothing; the API withholds the confirm token so a model can never approve its own write.

### Resources

| URI | Description |
|-----|-------------|
| `ordio://org/profile` | Organization profile and settings |
| `ordio://org/inventory-summary` | Total items, low stock, expiring |
| `ordio://org/active-alerts` | Currently active/unresolved alerts |
| `ordio://org/team-summary` | Team count and today's schedule |
| `ordio://org/daily-metrics` | Today's alerts, tasks, inventory health |

### Prompts

`inventory-audit`, `purchase-order-workflow`, `shift-scheduling`, `end-of-day-closing`, `recipe-costing`, `new-menu-item-setup`.

## Install and configure

```bash
git clone https://github.com/Abhilashachar/ordio-mcp.git
cd ordio-mcp
npm install
npm run build
```

### Remote (ChatGPT, Claude, Meta and other hosted clients)

Run the HTTP transport behind HTTPS:

```bash
ORDIO_MCP_TRANSPORT=http ORDIO_MCP_PORT=3100 \
ORDIO_MCP_PUBLIC_URL=https://<your-host> \
node dist/index.js
```

Clients connect to `https://<your-host>/mcp` and send `Authorization: Bearer <token>` on every request. The server keeps no keys: each request runs as the person whose token it carries, and the location comes from the token's `org_id` (or an `X-Ordio-Org-Id` header).

With a static token, for example in Claude Code:

```bash
claude mcp add --transport http ordio https://<your-host>/mcp \
  --header "Authorization: Bearer <clerk-session-token>"
```

**OAuth sign-in** (what the ChatGPT and Claude connector directories require) is prepared but not live: set `ORDIO_OAUTH_ISSUER` and the server publishes RFC 9728 metadata at `/.well-known/oauth-protected-resource` and answers 401 with a `resource_metadata` challenge. The ordio API does not accept OAuth access tokens yet; see [Status](#status).

### Local (stdio): Claude Desktop, Claude Code, Windsurf

```bash
claude mcp add ordio \
  --env ORDIO_API_KEY=<clerk-token> \
  --env ORDIO_ORG_ID=org_xxxxxxxxxx \
  -- node /absolute/path/to/ordio-mcp/dist/index.js
```

Claude Desktop: add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "ordio": {
      "command": "node",
      "args": ["/absolute/path/to/ordio-mcp/dist/index.js"],
      "env": { "ORDIO_API_KEY": "<clerk-token>", "ORDIO_ORG_ID": "org_xxxxxxxxxx" }
    }
  }
}
```

## Configuration

| Variable | Transport | Default | Description |
|----------|-----------|---------|-------------|
| `ORDIO_MCP_TRANSPORT` | both | `stdio` | `stdio` or `http` (`sse` is accepted and means `http`) |
| `ORDIO_API_BASE_URL` | both | `https://api.getordio.com` | ordio API origin |
| `ORDIO_API_KEY` | stdio, required | — | Clerk token sent as the Bearer |
| `ORDIO_ORG_ID` | stdio, required | — | Location every call is scoped to |
| `ORDIO_MCP_PORT` | http | `3100` | Listen port |
| `ORDIO_MCP_PUBLIC_URL` | http | — | Public origin, used in OAuth metadata |
| `ORDIO_OAUTH_ISSUER` | http | — | OAuth authorization server; enables protected-resource metadata |

Treat a token like a password: it acts as that person in that location.

## Endpoints (http)

| Path | Purpose |
|------|---------|
| `POST /mcp` | Streamable HTTP, stateless, JSON responses |
| `GET /.well-known/oauth-protected-resource` | RFC 9728 metadata (only with `ORDIO_OAUTH_ISSUER`) |
| `GET /health` | Liveness |

## Local development

```bash
npm install
npm run dev               # tsx watch
npm run typecheck
npm test                  # vitest, including an end-to-end HTTP test against a fake API
```

```
src/
  index.ts              entrypoint: stdio or http
  server.ts             builds one MCP server for one caller
  config.ts             environment loading
  client.ts             REST client (Bearer auth, org scoping)
  catalog/              manifest → MCP tools (schema conversion, annotations, result formatting)
  transports/http.ts    streamable HTTP + OAuth metadata
  resources/  prompts/  utils/
```

## Status

Version `0.3.0`. Tools, annotations and the streamable HTTP transport are done. Still to come before listing in the ChatGPT and Claude connector directories:

1. **OAuth sign-in:** ordio-api accepting Clerk OAuth access tokens (they carry no `org_id`, so a location picker is part of it), plus enabling Clerk's OAuth server with dynamic client registration.
2. **Confirm-gated writes from MCP:** today they preview only (see above). Running them needs a human-confirmation path the model cannot answer, such as MCP elicitation.
3. **Hosting** at a stable HTTPS origin.

## License

Released under the MIT License.

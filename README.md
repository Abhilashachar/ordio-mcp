# Ordio MCP

**Ordio MCP — Model Context Protocol server exposing Ordio data and actions to AI assistants.**

Ordio MCP turns the [Ordio](https://getordio.com) restaurant operations platform into a set of structured tools, resources, and prompts that any AI assistant can use. Ask Claude (or any MCP-capable agent) to check inventory, draft a purchase order, schedule a shift, or run a variance report — and it can do so safely, scoped to your organization.

## What is MCP?

The [Model Context Protocol](https://modelcontextprotocol.io) is an open standard for connecting AI assistants to external systems. An MCP server exposes capabilities (tools, resources, prompts) over a simple JSON-RPC interface; an MCP client (such as Claude Desktop, Claude Code, or Windsurf) connects to the server and lets the model call those capabilities on the user's behalf.

## Highlights

- **Every tool ordio's assistant has** (about 330 today) across inventory, recipes, menu, purchase orders, invoices, vendors, scheduling, shift requests, availability, timesheets and the time clock, hiring, onboarding, training, SOPs, tasks, kitchen display and stations, counts, sales, labor, owner reports, pay periods, forecasts, reviews, phone calls, table bookings, team chat, alerts, support tickets, Oracle and multi-location rollups
- **One catalog, no drift:** tools come from the ordio API's assistant catalog, the same permission-gated gateway the in-app assistant and voice use. A tool added to ordio appears here with no change to this repo
- **Links back into ordio:** answers and previews carry links to the record or screen they are about, and `get_ordio_link` opens any page by name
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
| `openWorldHint` | tools that reach outside ordio, such as `reply_to_review` (public Google reply), `invite_team_member` (email), `call_staff` (phone), `sync_square_sales` |

What the catalog will not do, on purpose:

- **No deletes.** The assistant never destroys data; archive and restore tools are there instead.
- **Confirm-gated writes don't run from here.** Nearly every write needs a person's confirmation. Over MCP, however the person signed in, the call returns a preview with links and changes nothing, and the person makes the change in ordio. The API withholds the confirm token so a model can never approve its own write.
- **A few quick actions do run:** clocking in, undoing the last change, and working the kitchen board (bump, recall, hold, fire, strike).

Not covered yet: screens that act on several locations at once (company-wide hiring, shift cover, transfers and people). `hq_rollup` reads across locations.

### Picking up new tools

The catalog is read from the API, so new tools need no code here, but a running process and a connected client both keep what they loaded. After merging a change to this repo, rebuild and restart: `npm ci && npm run build`, restart the process, then reconnect the client. After an ordio-api deploy that only adds tools, restarting and reconnecting is enough.

### Uploading invoices

> `upload_invoice` is a confirm-gated write, so with an API that previews for every caller it returns a preview and stores nothing. Upload the file in ordio until there is a confirmation path here.

`upload_invoice` puts a vendor invoice (PDF, JPEG, PNG, WebP or HEIC, up to 7 MB) into ordio the way the app's Upload button does: the file is stored, the invoice is created as *uploaded*, and ordio reads its lines, totals, number and date in the background. `get_invoice` shows the result (`processing` while it reads, `scanned` when done). It needs the `invoices:create` permission; the read also matches lines to inventory when the person can edit invoices.

- **Local (stdio):** pass `filePath`, a path on your computer; the server reads and sends the file. Only `.pdf`, `.jpg`, `.jpeg`, `.png`, `.webp` and `.heic` paths are read.
- **Remote (HTTP):** pass the file as base64 in `fileBase64` with its `mimeType`. Requests may be up to 10 MB.

The tool is MCP-only: the in-app assistant and voice can't send a file, so they never see it.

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

### OAuth sign-in (ChatGPT, Claude and other connector directories)

Clerk is the authorization server; ordio stays Clerk-only. With OAuth configured:

1. A client calls `POST /mcp` with no token and gets `401` with `WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource"`.
2. It reads that metadata, finds Clerk as the authorization server, registers itself there (dynamic client registration) and sends the person through Clerk sign-in and consent, where they pick the ordio location(s) to grant.
3. It calls the server with the Clerk OAuth access token. The server asks the API which locations the token was granted (`GET /api/v1/assistant/locations`):
   - **One location:** everything works at `/mcp`.
   - **Several locations at `/mcp`:** every tool, each with a required `location` argument listing the person's locations; the model is told to ask when the person has not said which. Nothing is guessed.
   - **`/mcp/<org_id>`:** that one location, every tool. Connect a client to this address to work in a specific location; its OAuth token is then bound to that location by audience.
4. The API checks every call itself: Clerk's signature or verify endpoint, `aud` = this server's `/mcp` (or `/mcp/<org_id>`) URL so a token issued to any other app is refused, not banned or locked in Clerk, the location granted on consent, and current membership. Permissions are the person's ordio role, as in the app.

OAuth tokens reach only the assistant tool routes, so the REST-backed resources are left out for OAuth callers; the tools cover the same data.

**To turn it on** (one time):

| Where | What |
|-------|------|
| Clerk dashboard → OAuth applications | Enable **dynamic client registration**, **Include audience** (the `aud` claim), and organization selection on the consent screen |
| ordio-api env | `MCP_OAUTH_AUDIENCE=https://<your-host>/mcp` (without it the API refuses every OAuth token) |
| this server's env | `ORDIO_MCP_TRANSPORT=http`, `ORDIO_MCP_PUBLIC_URL=https://<your-host>`, `ORDIO_OAUTH_ISSUER=https://<clerk-frontend-api>` |
| hosting | serve this process at `https://<your-host>` |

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
| `POST /mcp/<org_id>` | The same, pinned to one location |
| `GET /.well-known/oauth-protected-resource[/mcp[/<org_id>]]` | RFC 9728 metadata per resource (only with `ORDIO_OAUTH_ISSUER`) |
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

Version `0.4.0`: every assistant tool with MCP annotations, streamable HTTP, and Clerk OAuth sign-in (API + server sides built and tested). Still open:

1. **The one-time OAuth setup above:** the Clerk dashboard toggles, the two env values, and HTTPS hosting.
2. **Confirmation the model cannot answer:** confirm-gated changes, invoice uploads included, are preview-only here. Running them needs a confirmation path outside the model, such as MCP elicitation.

## License

Released under the MIT License.

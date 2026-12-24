/**
 * Streamable HTTP transport (MCP spec 2025-06-18) for hosted clients:
 * ChatGPT, Claude, Meta and anything else that speaks remote MCP.
 *
 * Stateless: every POST /mcp builds a server for THAT caller from THEIR bearer
 * token, so tools are filtered to their own permissions and scoped to their own
 * location. Nothing about one caller survives into the next request.
 */

import http from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Config } from '../config.js';
import { OrdioClient } from '../client.js';
import { OrdioApiError } from '../utils/errors.js';
import { buildServer } from '../server.js';
import type { CatalogTool, Manifest } from '../catalog/register.js';

/**
 * The SDK caps a request at 4 MiB. A file tool (upload_invoice) carries the
 * file as base64 in the call, and the API takes up to 7 MB of file (~9.3 MB of
 * base64), so the MCP request may be as large as the API's own 10 MB cap.
 */
export const MAX_MCP_BODY_BYTES = 10 * 1024 * 1024;

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, X-Ordio-Org-Id',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, WWW-Authenticate',
};

/** An ordio location id. Anything else is refused before it can reach a URL path (`..`, `#`, `/`). */
const ORG_ID = /^org_[A-Za-z0-9]+$/;
const validOrg = (id: unknown): string | undefined => (typeof id === 'string' && ORG_ID.test(id) ? id : undefined);

function jwtPart(token: string, index: number): Record<string, unknown> | undefined {
  try {
    return JSON.parse(Buffer.from(token.split('.')[index] ?? '', 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
}

/** A Clerk OAuth access token: opaque `oat_…`, or an RFC 9068 JWT (`typ: at+jwt`). */
/**
 * Clerk API key (`ak_`): a headless agent's read-only credential. The API
 * resolves its locations like an OAuth token's and lists only read tools for it.
 */
export function isClerkApiKey(token: string): boolean {
  return token.startsWith('ak_') && token.length > 3;
}

export function isOAuthAccessToken(token: string): boolean {
  if (token.startsWith('oat_')) return true;
  if (token.split('.').length !== 3) return false;
  const typ = jwtPart(token, 0)?.typ;
  return typ === 'at+jwt' || typ === 'application/at+jwt';
}

/**
 * For a session token, the organization a request acts in: an explicit
 * X-Ordio-Org-Id header, else the token's own org claim. Decoded, not verified:
 * the API verifies the token and rejects an org that does not match it, so
 * this only picks the URL. Either way the id must look like an ordio org id.
 */
export function orgIdFor(token: string, header: string | undefined): string | undefined {
  if (header !== undefined) return validOrg(header);
  const payload = jwtPart(token, 1) as { org_id?: unknown; active_org_id?: unknown; o?: { id?: unknown } } | undefined;
  return validOrg(payload?.org_id ?? payload?.active_org_id ?? payload?.o?.id);
}

/** `/mcp` or a per-location `/mcp/org_…`; undefined for any other path. */
const MCP_PATH = /^\/mcp(?:\/(org_[A-Za-z0-9]+))?\/?$/;

/**
 * A location name as it may appear in the model's instructions. Any org's
 * admins choose their org's name, so it is data: plain characters only, capped,
 * and quoted where it is used.
 */
export function safeName(name: unknown): string {
  const clean = String(name ?? '').replace(/[^\p{L}\p{N}\s&'.,()-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return clean || 'unnamed location';
}

/** Pass an API refusal through with its own status (502 only when the API itself failed). */
function upstreamStatus(err: unknown): number {
  if (err instanceof OrdioApiError && err.statusCode >= 400 && err.statusCode < 500) return err.statusCode;
  return 502;
}

function json(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

/**
 * The scopes a client should ask the authorization server for. Clerk advertises
 * `user:org:read` too, but refuses it to CIMD clients such as Claude
 * (invalid_scope), and the ordio API resolves locations itself, so it is never
 * requested. Sent in the metadata and the 401 challenge (MCP scope selection).
 */
export const OAUTH_SCOPES = ['openid', 'profile', 'email', 'offline_access'];

/** Public pages about this server, linked from its metadata (RFC 9728) and both directory listings. */
export const DOCS_URL = 'https://getordio.com/connect/';
export const PRIVACY_URL = 'https://getordio.com/privacy-policy/';
export const TERMS_URL = 'https://getordio.com/terms-of-service/';

export function createHttpHandler(config: Config) {
  /** RFC 9728: the metadata for resource `<origin><path>` lives at `/.well-known/oauth-protected-resource<path>`. */
  const metadataUrlFor = (path: string) => `${config.publicUrl}/.well-known/oauth-protected-resource${path}`;

  /** 401 that tells an OAuth-capable client where to sign in (RFC 9728 §5.1). */
  function unauthorized(res: http.ServerResponse, message: string, path: string) {
    const challenge = config.oauthIssuer && config.publicUrl ? `Bearer resource_metadata="${metadataUrlFor(path)}", scope="${OAUTH_SCOPES.join(' ')}"` : 'Bearer';
    json(res, 401, { error: message }, { 'WWW-Authenticate': challenge });
  }

  return async (req: http.IncomingMessage, res: http.ServerResponse) => {
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.setHeader(k, v);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const rawPath = new URL(req.url ?? '/', 'http://localhost').pathname;

    if (rawPath === '/health' && req.method === 'GET') {
      json(res, 200, { status: 'ok', transport: 'streamable-http' });
      return;
    }

    // OpenAI's domain check: the exact token, as plain text, and nothing else.
    if (rawPath === '/.well-known/openai-apps-challenge' && req.method === 'GET') {
      if (!config.openaiAppsChallenge) {
        json(res, 404, { error: 'Not found' });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(config.openaiAppsChallenge);
      return;
    }

    // RFC 9728 protected-resource metadata, one document per resource
    // (`/mcp`, or a per-location `/mcp/org_…`). Only once an issuer is configured.
    const WELL_KNOWN = '/.well-known/oauth-protected-resource';
    if (rawPath.startsWith(WELL_KNOWN) && req.method === 'GET') {
      const suffix = rawPath.slice(WELL_KNOWN.length) || '/mcp';
      if (!config.oauthIssuer || !config.publicUrl || !MCP_PATH.test(suffix)) {
        json(res, 404, { error: 'No OAuth metadata here' });
        return;
      }
      json(res, 200, {
        resource: `${config.publicUrl}${suffix.replace(/\/$/, '')}`,
        authorization_servers: [config.oauthIssuer],
        bearer_methods_supported: ['header'],
        resource_name: 'ordio',
        scopes_supported: OAUTH_SCOPES,
        resource_documentation: DOCS_URL,
        resource_policy_uri: PRIVACY_URL,
        resource_tos_uri: TERMS_URL,
      });
      return;
    }

    const match = MCP_PATH.exec(rawPath);
    if (!match) {
      json(res, 404, { error: 'Not found' });
      return;
    }
    const path = rawPath.replace(/\/$/, '');
    const pathOrg = match[1];

    // Stateless server: no session stream to resume or end.
    if (req.method !== 'POST') {
      json(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
      return;
    }

    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) {
      unauthorized(res, 'Missing bearer token', path);
      return;
    }
    const token = auth.slice(7);
    const rawHeader = req.headers['x-ordio-org-id'];
    const orgHeader = pathOrg ?? (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader);
    // OAuth tokens and Clerk API keys name no org: the API says which locations they may use.
    const oauth = isOAuthAccessToken(token) || isClerkApiKey(token);

    let orgId: string | undefined;
    let locationNote = '';
    let multiLocations: Array<{ id: string; name: string }> | undefined;
    try {
      if (oauth) {
        // The API says which locations this person's token may act in (all their
        // current ones, unless they chose some on consent or connected to a
        // per-location address). It re-checks on every call.
        const locations = await new OrdioClient({ apiBaseUrl: config.apiBaseUrl, apiKey: token, orgId: '' }).getOAuthLocations();
        const chosen = orgHeader !== undefined ? locations.find((l) => l.id === validOrg(orgHeader)) : locations[0];
        if (!chosen) {
          json(res, 403, {
            error: orgHeader !== undefined
              ? 'That location was not granted to this app'
              : 'This ordio account has no location this app may use.',
          });
          return;
        }
        if (orgHeader === undefined && locations.length > 1) {
          multiLocations = locations;
          const names = locations.map((l) => `"${safeName(l.name)}" (${l.id})`).join(', ');
          locationNote = `This person works in several ordio locations: ${names}. Every tool takes a required location; when the person has not said which one, ask rather than guess, and never make a change in a location they did not name.`;
        } else {
          locationNote = `You are working in the ordio location "${safeName(chosen.name)}".`;
        }
        orgId = chosen.id;
      } else {
        orgId = orgIdFor(token, orgHeader);
      }
    } catch (err) {
      if (err instanceof OrdioApiError && err.statusCode === 401) {
        unauthorized(res, 'Invalid or expired token', path);
        return;
      }
      json(res, upstreamStatus(err), { error: err instanceof Error ? err.message : String(err) });
      return;
    }
    if (!orgId) {
      json(res, 400, { error: 'No valid ordio location: use /mcp/<org_id> or send X-Ordio-Org-Id' });
      return;
    }

    const clientFor = (id: string) => new OrdioClient({ apiBaseUrl: config.apiBaseUrl, apiKey: token, orgId: id });
    const client = clientFor(orgId);

    // Fetched per request so tools always match the caller's current permissions.
    // Several locations: the union of their catalogs; the API still refuses a
    // tool in a location where the person's role does not allow it.
    // ponytail: one API round-trip per location per MCP request; cache per token for ~60s if latency matters.
    let manifest: Manifest;
    try {
      if (multiLocations) {
        const all = await Promise.all(multiLocations.map((l) => clientFor(l.id).getToolManifest()));
        const byName = new Map<string, unknown>();
        for (const m of all) for (const t of Array.isArray(m.tools) ? m.tools : []) {
          const name = (t as CatalogTool).name;
          if (!byName.has(name)) byName.set(name, t);
        }
        manifest = { tools: [...byName.values()] };
      } else {
        manifest = await client.getToolManifest();
      }
    } catch (err) {
      if (err instanceof OrdioApiError && err.statusCode === 401) {
        unauthorized(res, 'Invalid or expired token', path);
        return;
      }
      const status = upstreamStatus(err);
      json(res, status, { error: status === 502 ? `ordio API unavailable: ${err instanceof Error ? err.message : String(err)}` : err instanceof Error ? err.message : String(err) });
      return;
    }

    const server = buildServer(client, manifest, locationNote, {
      resources: !oauth,
      multi: multiLocations ? { locations: multiLocations, clientFor } : undefined,
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true, maxRequestBodySize: MAX_MCP_BODY_BYTES });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  };
}

export function startHttpServer(config: Config): http.Server {
  const handler = createHttpHandler(config);
  const httpServer = http.createServer((req, res) => {
    handler(req, res).catch((err) => {
      process.stderr.write(`[http] ${err instanceof Error ? err.stack : String(err)}\n`);
      if (!res.headersSent) json(res, 500, { error: 'Internal error' });
    });
  });
  httpServer.listen(config.port, () => {
    process.stderr.write(`ordio MCP listening on http://localhost:${config.port}/mcp (streamable HTTP)\n`);
  });
  return httpServer;
}

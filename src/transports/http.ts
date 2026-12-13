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

/** Pass an API refusal through with its own status (502 only when the API itself failed). */
function upstreamStatus(err: unknown): number {
  if (err instanceof OrdioApiError && err.statusCode >= 400 && err.statusCode < 500) return err.statusCode;
  return 502;
}

function json(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

export function createHttpHandler(config: Config) {
  const resourceUrl = config.publicUrl ? `${config.publicUrl}/mcp` : undefined;
  const metadataUrl = config.publicUrl ? `${config.publicUrl}/.well-known/oauth-protected-resource` : undefined;

  /** 401 that tells an OAuth-capable client where to sign in (RFC 9728 §5.1). */
  function unauthorized(res: http.ServerResponse, message: string) {
    const challenge = config.oauthIssuer && metadataUrl ? `Bearer resource_metadata="${metadataUrl}"` : 'Bearer';
    json(res, 401, { error: message }, { 'WWW-Authenticate': challenge });
  }

  return async (req: http.IncomingMessage, res: http.ServerResponse) => {
    for (const [k, v] of Object.entries(CORS_HEADERS)) res.setHeader(k, v);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const path = new URL(req.url ?? '/', 'http://localhost').pathname;

    if (path === '/health' && req.method === 'GET') {
      json(res, 200, { status: 'ok', transport: 'streamable-http' });
      return;
    }

    // RFC 9728 protected-resource metadata: only advertised once an issuer is configured.
    if (path.startsWith('/.well-known/oauth-protected-resource') && req.method === 'GET') {
      if (!config.oauthIssuer || !resourceUrl) {
        json(res, 404, { error: 'OAuth is not configured on this server' });
        return;
      }
      json(res, 200, {
        resource: resourceUrl,
        authorization_servers: [config.oauthIssuer],
        bearer_methods_supported: ['header'],
        resource_name: 'ordio',
      });
      return;
    }

    if (path !== '/mcp') {
      json(res, 404, { error: 'Not found' });
      return;
    }

    // Stateless server: no session stream to resume or end.
    if (req.method !== 'POST') {
      json(res, 405, { error: 'Method not allowed' }, { Allow: 'POST' });
      return;
    }

    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) {
      unauthorized(res, 'Missing bearer token');
      return;
    }
    const token = auth.slice(7);
    const rawHeader = req.headers['x-ordio-org-id'];
    const orgHeader = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    let orgId: string | undefined;
    let locationNote = '';
    try {
      if (isOAuthAccessToken(token)) {
        // An OAuth token names no active org; the API says which locations the
        // person granted this app, default first. The API checks the grant again
        // on every call, so this only chooses among them.
        const locations = await new OrdioClient({ apiBaseUrl: config.apiBaseUrl, apiKey: token, orgId: '' }).getOAuthLocations();
        const chosen = orgHeader !== undefined ? locations.find((l) => l.id === validOrg(orgHeader)) : locations[0];
        if (!chosen) {
          json(res, 403, { error: orgHeader !== undefined ? 'That location was not granted to this app' : 'No ordio location was granted to this app. Reconnect and choose a location.' });
          return;
        }
        orgId = chosen.id;
        const others = locations.filter((l) => l.id !== chosen.id).map((l) => l.name);
        locationNote = `You are working in the ordio location "${chosen.name}".` + (others.length ? ` The person also granted: ${others.join(', ')}.` : '');
      } else {
        orgId = orgIdFor(token, orgHeader);
      }
    } catch (err) {
      if (err instanceof OrdioApiError && err.statusCode === 401) {
        unauthorized(res, 'Invalid or expired token');
        return;
      }
      json(res, upstreamStatus(err), { error: err instanceof Error ? err.message : String(err) });
      return;
    }
    if (!orgId) {
      json(res, 400, { error: 'No valid ordio location: sign in with a location selected, or send X-Ordio-Org-Id (org_…)' });
      return;
    }

    const client = new OrdioClient({ apiBaseUrl: config.apiBaseUrl, apiKey: token, orgId });

    // Fetched per request so tools always match the caller's current permissions.
    // ponytail: one API round-trip per MCP request; cache per token for ~60s if latency matters.
    let manifest;
    try {
      manifest = await client.getToolManifest();
    } catch (err) {
      if (err instanceof OrdioApiError && err.statusCode === 401) {
        unauthorized(res, 'Invalid or expired token');
        return;
      }
      const status = upstreamStatus(err);
      json(res, status, { error: status === 502 ? `ordio API unavailable: ${err instanceof Error ? err.message : String(err)}` : err instanceof Error ? err.message : String(err) });
      return;
    }

    const server = buildServer(client, manifest, locationNote, { resources: !isOAuthAccessToken(token) });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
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

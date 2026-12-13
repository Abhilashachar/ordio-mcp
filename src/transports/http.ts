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

/**
 * The organization a request acts in: an explicit X-Ordio-Org-Id header, else
 * the token's own org claim. Decoded, not verified — the API verifies the
 * token and rejects an org that does not match it, so this only picks the URL.
 */
export function orgIdFor(token: string, header: string | undefined): string | undefined {
  if (header) return header;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
    const org = payload.org_id ?? payload.active_org_id ?? payload.o?.id;
    return typeof org === 'string' && org ? org : undefined;
  } catch {
    return undefined;
  }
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
    const orgHeader = req.headers['x-ordio-org-id'];
    const orgId = orgIdFor(token, Array.isArray(orgHeader) ? orgHeader[0] : orgHeader);
    if (!orgId) {
      json(res, 400, { error: 'No ordio location: sign in with a location selected, or send X-Ordio-Org-Id' });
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
      if (err instanceof OrdioApiError && err.statusCode === 403) {
        json(res, 403, { error: err.message });
        return;
      }
      json(res, 502, { error: `ordio API unavailable: ${err instanceof Error ? err.message : String(err)}` });
      return;
    }

    const server = buildServer(client, manifest);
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

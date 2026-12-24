/**
 * ordio MCP server configuration, read from environment variables at startup.
 *
 * Two transports:
 *  - stdio (default): one local user. ORDIO_API_KEY + ORDIO_ORG_ID are required
 *    because there is no request to carry them.
 *  - http: a hosted streamable-HTTP endpoint (ChatGPT, Claude, Meta clients).
 *    Every request carries its own `Authorization: Bearer`, so no key lives in
 *    the environment and one server serves every user and every location.
 */

export interface Config {
  /** Base URL of the ordio API, e.g. https://api.getordio.com */
  apiBaseUrl: string;
  transport: 'stdio' | 'http';
  /** stdio only: Clerk token used as the Bearer for every call. */
  apiKey?: string;
  /** stdio only: organization every call is scoped to. */
  orgId?: string;
  /** http only: port to listen on. */
  port: number;
  /** http only: public origin of this server (e.g. https://mcp.getordio.com), for OAuth metadata. */
  publicUrl?: string;
  /** http only: OAuth authorization server issuer. When set, the server advertises
   *  RFC 9728 protected-resource metadata so clients can run the OAuth flow. */
  oauthIssuer?: string;
  /** http only: the domain-verification token OpenAI issues when ordio is submitted to
   *  the ChatGPT directory. Public by design; served as plain text while it is set. */
  openaiAppsChallenge?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function loadConfig(): Config {
  const raw = process.env.ORDIO_MCP_TRANSPORT ?? 'stdio';
  // `sse` was the old HTTP transport; the deprecated SSE protocol is gone, so it now means http.
  const transport = raw === 'http' || raw === 'sse' ? 'http' : 'stdio';
  const base = {
    apiBaseUrl: process.env.ORDIO_API_BASE_URL ?? 'https://api.getordio.com',
    port: Number(process.env.ORDIO_MCP_PORT) || 3100,
  };
  if (transport === 'stdio') {
    return { ...base, transport, apiKey: requireEnv('ORDIO_API_KEY'), orgId: requireEnv('ORDIO_ORG_ID') };
  }
  return {
    ...base,
    transport,
    publicUrl: process.env.ORDIO_MCP_PUBLIC_URL?.replace(/\/$/, ''),
    oauthIssuer: process.env.ORDIO_OAUTH_ISSUER,
    openaiAppsChallenge: process.env.OPENAI_APPS_CHALLENGE?.trim() || undefined,
  };
}

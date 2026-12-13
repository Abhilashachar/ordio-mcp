import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('stdio (default) requires ORDIO_API_KEY and ORDIO_ORG_ID', () => {
    vi.stubEnv('ORDIO_MCP_TRANSPORT', undefined);
    vi.stubEnv('ORDIO_API_KEY', undefined);
    expect(() => loadConfig()).toThrow(/ORDIO_API_KEY/);
    vi.stubEnv('ORDIO_API_KEY', 'k');
    vi.stubEnv('ORDIO_ORG_ID', 'org_1');
    expect(loadConfig()).toMatchObject({ transport: 'stdio', apiKey: 'k', orgId: 'org_1' });
  });

  it('http needs no key or org in the environment: each request brings its own token', () => {
    vi.stubEnv('ORDIO_MCP_TRANSPORT', 'http');
    vi.stubEnv('ORDIO_API_KEY', undefined);
    vi.stubEnv('ORDIO_ORG_ID', undefined);
    vi.stubEnv('ORDIO_MCP_PUBLIC_URL', 'https://mcp.example.com/');
    vi.stubEnv('ORDIO_OAUTH_ISSUER', 'https://clerk.example.com');
    expect(loadConfig()).toMatchObject({
      transport: 'http',
      publicUrl: 'https://mcp.example.com',
      oauthIssuer: 'https://clerk.example.com',
    });
  });

  it('the old sse value now means http', () => {
    vi.stubEnv('ORDIO_MCP_TRANSPORT', 'sse');
    expect(loadConfig().transport).toBe('http');
  });
});

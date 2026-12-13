import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createHttpHandler, orgIdFor } from '../../src/transports/http.js';

// A JWT-shaped token whose payload carries org_id (signature irrelevant: the API verifies).
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const TOKEN = `${b64({ alg: 'none' })}.${b64({ sub: 'user_1', org_id: 'org_A' })}.sig`;

const seen: Array<{ method: string; url: string; auth?: string; body?: unknown }> = [];

/** Fake ordio API: the two assistant routes, as the real API answers them. */
const api = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined });
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== `Bearer ${TOKEN}`) {
      res.writeHead(401).end(JSON.stringify({ error: 'Invalid or expired token' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/v1/orgs/org_A/assistant/tools?surface=mcp') {
      res.end(JSON.stringify({ tools: [
        { name: 'list_shifts', description: 'List shifts', parameters: { type: 'object', properties: {} },
          annotations: { title: 'List shifts', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
        { name: 'update_shift', description: 'Update a shift', parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
          annotations: { title: 'Update shift', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } },
      ] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/v1/orgs/org_A/assistant/tools/list_shifts') {
      res.end(JSON.stringify({ kind: 'result', data: [{ id: 's1', name: 'Morning' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/v1/orgs/org_A/assistant/tools/update_shift') {
      res.end(JSON.stringify({ kind: 'confirm-required', preview: 'Morning shift moves to 9am', tier: 'mutation' }));
      return;
    }
    res.writeHead(404).end('{}');
  });
});

let mcp: http.Server;
let mcpUrl: string;

beforeAll(async () => {
  await new Promise<void>((r) => api.listen(0, r));
  const apiBaseUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port}`;
  const handler = createHttpHandler({
    transport: 'http', apiBaseUrl, port: 0,
    publicUrl: 'https://mcp.example.com', oauthIssuer: 'https://clerk.example.com',
  });
  mcp = http.createServer((q, s) => void handler(q, s));
  await new Promise<void>((r) => mcp.listen(0, r));
  mcpUrl = `http://127.0.0.1:${(mcp.address() as AddressInfo).port}`;
});

afterAll(() => {
  mcp.close();
  api.close();
});

async function connect(token = TOKEN) {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${mcpUrl}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  }));
  return client;
}

describe('streamable HTTP transport', () => {
  it('lists the caller\'s tools with titles and annotations', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['list_shifts', 'update_shift']);
    expect(tools[0].annotations).toMatchObject({ title: 'List shifts', readOnlyHint: true });
    expect(tools[1].annotations).toMatchObject({ destructiveHint: true, readOnlyHint: false });
    expect(tools[1].title).toBe('Update shift');
    await client.close();
  });

  it('runs a read through the gateway, scoped to the token\'s org, with the caller\'s token', async () => {
    const client = await connect();
    const out = await client.callTool({ name: 'list_shifts', arguments: {} });
    expect(JSON.stringify(out.content)).toContain('Morning');
    const exec = seen.find((s) => s.url.endsWith('/assistant/tools/list_shifts'));
    expect(exec?.auth).toBe(`Bearer ${TOKEN}`);
    expect(exec?.body).toEqual({ args: {} });
    await client.close();
  });

  it('a confirm-gated write reports nothing changed', async () => {
    const client = await connect();
    const out = await client.callTool({ name: 'update_shift', arguments: { id: 's1' } });
    const text = JSON.stringify(out.content);
    expect(text).toContain('Nothing has been changed');
    expect(text).toContain('Morning shift moves to 9am');
    await client.close();
  });

  it('401s with an OAuth resource_metadata challenge when the token is missing or rejected', async () => {
    const none = await fetch(`${mcpUrl}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(none.status).toBe(401);
    expect(none.headers.get('www-authenticate')).toBe('Bearer resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"');

    const bad = `${b64({})}.${b64({ org_id: 'org_A' })}.x`;
    const rejected = await fetch(`${mcpUrl}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${bad}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(rejected.status).toBe(401);
  });

  it('serves RFC 9728 protected-resource metadata', async () => {
    const res = await fetch(`${mcpUrl}/.well-known/oauth-protected-resource`);
    expect(await res.json()).toEqual({
      resource: 'https://mcp.example.com/mcp',
      authorization_servers: ['https://clerk.example.com'],
      bearer_methods_supported: ['header'],
      resource_name: 'ordio',
    });
  });

  it('400s when no location can be determined', async () => {
    const noOrg = `${b64({})}.${b64({ sub: 'u' })}.x`;
    const res = await fetch(`${mcpUrl}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${noOrg}` }, body: '{}' });
    expect(res.status).toBe(400);
  });
});

describe('orgIdFor', () => {
  it('prefers the X-Ordio-Org-Id header, then org_id, active_org_id, o.id', () => {
    expect(orgIdFor(TOKEN, 'org_H')).toBe('org_H');
    expect(orgIdFor(TOKEN, undefined)).toBe('org_A');
    expect(orgIdFor(`x.${b64({ active_org_id: 'org_B' })}.y`, undefined)).toBe('org_B');
    expect(orgIdFor(`x.${b64({ o: { id: 'org_C' } })}.y`, undefined)).toBe('org_C');
    expect(orgIdFor('not-a-jwt', undefined)).toBeUndefined();
  });
});

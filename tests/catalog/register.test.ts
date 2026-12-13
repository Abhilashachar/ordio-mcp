import { describe, it, expect, vi } from 'vitest';
import { registerCatalogTools, loadManifestOrEmpty } from '../../src/catalog/register.js';
import { formatExecResult } from '../../src/catalog/format.js';

interface Captured {
  name: string;
  config: { title?: string; description?: string; inputSchema: Record<string, unknown>; annotations?: Record<string, unknown> };
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}

function makeStubServer(throwOn?: string) {
  const calls: Captured[] = [];
  const server = {
    registerTool(name: string, config: Captured['config'], handler: Captured['handler']) {
      if (name === throwOn) throw new Error('duplicate tool name');
      calls.push({ name, config, handler });
    },
  };
  return { server, calls };
}

const ANN = { title: 'Create shift', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const MANIFEST = {
  tools: [
    { name: 'list_shifts', description: 'List all scheduled shifts.' },
    {
      name: 'create_shift',
      description: 'Create a new shift.',
      parameters: { type: 'object', properties: { date: { type: 'string' } }, required: ['date'] },
      annotations: ANN,
    },
  ],
};
const EXEC_RESULT = { kind: 'result', data: { id: 'sh_1', name: 'Morning shift' } };
const stubClient = () => ({ getToolManifest: vi.fn().mockResolvedValue(MANIFEST), execTool: vi.fn().mockResolvedValue(EXEC_RESULT) });

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('registerCatalogTools', () => {
  it('registers one tool per manifest entry with description, title and annotations', () => {
    const { server, calls } = makeStubServer();
    expect(registerCatalogTools(server as any, stubClient() as any, MANIFEST)).toBe(2);
    expect(calls.map((c) => c.name)).toEqual(['list_shifts', 'create_shift']);
    expect(calls[1].config.description).toBe('Create a new shift.');
    expect(calls[1].config.title).toBe('Create shift');
    expect(calls[1].config.annotations).toEqual(ANN);
    expect(calls[0].config.annotations).toBeUndefined();
  });

  it('exposes only the tool parameters: no confirmToken', () => {
    const { server, calls } = makeStubServer();
    registerCatalogTools(server as any, stubClient() as any, MANIFEST);
    expect(Object.keys(calls[0].config.inputSchema)).toEqual([]);
    expect(Object.keys(calls[1].config.inputSchema)).toEqual(['date']);
  });

  it('executes through the gateway with the args as given', async () => {
    const { server, calls } = makeStubServer();
    const client = stubClient();
    registerCatalogTools(server as any, client as any, MANIFEST);
    const out = await calls[1].handler({ date: '2026-07-03' });
    expect(client.execTool).toHaveBeenCalledWith('create_shift', { date: '2026-07-03' });
    expect(out).toEqual(formatExecResult(EXEC_RESULT));
  });

  it.each([[{}], [{ tools: 'not-an-array' }]])('registers zero tools for a malformed manifest %j', (m) => {
    const { server, calls } = makeStubServer();
    expect(registerCatalogTools(server as any, stubClient() as any, m as any)).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('skips a tool whose registration throws and still registers the rest', () => {
    const { server, calls } = makeStubServer('list_shifts');
    registerCatalogTools(server as any, stubClient() as any, MANIFEST);
    expect(calls.map((c) => c.name)).toEqual(['create_shift']);
  });
});

describe('loadManifestOrEmpty', () => {
  it('degrades to an empty manifest instead of throwing', async () => {
    const client = { getToolManifest: vi.fn().mockRejectedValue(new Error('down')) };
    await expect(loadManifestOrEmpty(client as any)).resolves.toEqual({ tools: [] });
  });
});

import { describe, it, expect, vi, beforeAll } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveLocalFile, withLocalFileParams, takesFile, LocalFileError, MAX_LOCAL_FILE_BYTES } from '../../src/catalog/local-files.js';
import { registerCatalogTools } from '../../src/catalog/register.js';

const PDF = Buffer.from('%PDF-1.7\n%test\n');
const UPLOAD = {
  name: 'upload_invoice',
  description: 'Upload an invoice.',
  parameters: {
    type: 'object',
    properties: { fileBase64: { type: 'string' }, mimeType: { type: 'string' }, fileName: { type: 'string' }, vendor: { type: 'string' } },
    required: ['fileBase64', 'mimeType'],
  },
};

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ordio-mcp-'));
  await writeFile(join(dir, 'sysco.PDF'), PDF);
  await writeFile(join(dir, 'id_rsa'), 'secret');
  await writeFile(join(dir, 'big.pdf'), Buffer.alloc(MAX_LOCAL_FILE_BYTES + 1));
});

describe('local files', () => {
  it('adds filePath and drops the bytes and type from required', () => {
    expect(takesFile(UPLOAD.parameters)).toBe(true);
    expect(takesFile({ properties: { date: { type: 'string' } } })).toBe(false);
    const p = withLocalFileParams(UPLOAD.parameters);
    expect(Object.keys(p.properties!)).toEqual(['filePath', 'fileBase64', 'mimeType', 'fileName', 'vendor']);
    expect(p.required).toEqual([]);
  });

  it('reads the file into base64 with its type and name', async () => {
    const out = await resolveLocalFile({ filePath: join(dir, 'sysco.PDF'), vendor: 'Sysco' });
    expect(out).toEqual({ vendor: 'Sysco', fileBase64: PDF.toString('base64'), mimeType: 'application/pdf', fileName: 'sysco.PDF' });
  });

  it('passes base64 args through untouched', async () => {
    const args = { fileBase64: 'JVBERi0=', mimeType: 'application/pdf' };
    await expect(resolveLocalFile(args)).resolves.toEqual(args);
  });

  it.each([
    ['neither path nor bytes', {}, /Give filePath/],
    ['both', { filePath: 'x.pdf', fileBase64: 'AA==' }, /not both/],
    ['a type it does not send', { filePath: 'id_rsa' }, /Only \.pdf/],
    ['a missing file', { filePath: 'nope.pdf' }, /ENOENT/],
    ['a file over the cap', { filePath: 'big.pdf' }, /up to 7 MB/],
  ])('refuses %s', async (_l, args, msg) => {
    const a = { ...args } as Record<string, unknown>;
    if (typeof a.filePath === 'string' && a.filePath !== 'x.pdf') a.filePath = join(dir, a.filePath);
    await expect(resolveLocalFile(a)).rejects.toThrow(LocalFileError);
    await expect(resolveLocalFile(a)).rejects.toThrow(msg);
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('registerCatalogTools with localFiles', () => {
  function register(localFiles: boolean) {
    const calls: Array<{ name: string; config: any; handler: (a: Record<string, unknown>) => Promise<any> }> = [];
    const server = { registerTool: (name: string, config: any, handler: any) => calls.push({ name, config, handler }) };
    const client = { execTool: vi.fn().mockResolvedValue({ kind: 'result', data: { id: 'inv_1' } }) };
    registerCatalogTools(server as any, client as any, { tools: [UPLOAD] }, undefined, { localFiles });
    return { tool: calls[0], client };
  }

  it('on stdio, sends a local file as base64', async () => {
    const { tool, client } = register(true);
    expect(Object.keys(tool.config.inputSchema)).toContain('filePath');
    await tool.handler({ filePath: join(dir, 'sysco.PDF') });
    expect(client.execTool).toHaveBeenCalledWith('upload_invoice', {
      fileBase64: PDF.toString('base64'), mimeType: 'application/pdf', fileName: 'sysco.PDF',
    });
  });

  it('a refused path is a tool error and never reaches the API', async () => {
    const { tool, client } = register(true);
    const out = await tool.handler({ filePath: join(dir, 'id_rsa') });
    expect(out.isError).toBe(true);
    expect(client.execTool).not.toHaveBeenCalled();
  });

  it('over HTTP, no filePath', () => {
    const { tool } = register(false);
    expect(Object.keys(tool.config.inputSchema)).not.toContain('filePath');
  });
});

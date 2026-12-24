#!/usr/bin/env node
/**
 * ordio MCP server.
 *
 * Every tool comes from the ordio API's assistant catalog — the same
 * permission-gated gateway the in-app assistant and voice use — so MCP clients
 * get everything ordio's assistant can do, with MCP annotations, and nothing
 * it can't (no deletes, writes run with the caller's own permissions).
 *
 *   stdio (default): ORDIO_API_KEY + ORDIO_ORG_ID, one local user.
 *   http:            ORDIO_MCP_TRANSPORT=http — streamable HTTP at /mcp; each
 *                    request authenticates with its own bearer token.
 */

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { OrdioClient } from './client.js';
import { loadManifestOrEmpty } from './catalog/register.js';
import { buildServer } from './server.js';
import { startHttpServer } from './transports/http.js';

async function main() {
  const config = loadConfig();

  if (config.transport === 'http') {
    startHttpServer(config);
    return;
  }

  const client = new OrdioClient({ apiBaseUrl: config.apiBaseUrl, apiKey: config.apiKey!, orgId: config.orgId! });
  // stdio runs on the person's computer: file tools (upload_invoice) may read a local filePath.
  const server = buildServer(client, await loadManifestOrEmpty(client), '', { localFiles: true });
  await server.connect(new StdioServerTransport());
  process.stderr.write(`ordio MCP server started (stdio, org: ${config.orgId}, api: ${config.apiBaseUrl})\n`);
}

main().catch((err) => {
  process.stderr.write(`Fatal error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});

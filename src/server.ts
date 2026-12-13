import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { OrdioClient } from './client.js';
import { registerCatalogTools, type Manifest } from './catalog/register.js';
import { registerOrganizationResources } from './resources/index.js';
import { registerWorkflowPrompts } from './prompts/index.js';

export const SERVER_INFO = { name: 'ordio', version: '0.3.0' };

const INSTRUCTIONS = [
  'ordio runs a restaurant: inventory, recipes, menu, ordering, invoices, scheduling, timesheets, hiring, training, SOPs, kitchen display, sales and reviews.',
  'Tools are limited to what the signed-in person may do in ordio. Read tools run freely.',
  "Many changes need a person's confirmation, which cannot be given from here: those calls return a preview, change nothing, and the person can make the change in the ordio app.",
  'Nothing can be deleted from here.',
].join(' ');

/** One MCP server bound to one caller's client and manifest. */
export function buildServer(client: OrdioClient, manifest: Manifest): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
  registerCatalogTools(server, client, manifest);
  registerOrganizationResources(server, client);
  registerWorkflowPrompts(server);
  return server;
}

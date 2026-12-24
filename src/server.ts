import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { OrdioClient } from './client.js';
import { registerCatalogTools, type Manifest, type MultiLocation } from './catalog/register.js';
import { registerOrganizationResources } from './resources/index.js';
import { registerWorkflowPrompts } from './prompts/index.js';

export const SERVER_INFO = { name: 'ordio', version: '0.4.0' };

export const INSTRUCTIONS = [
  'ordio runs a restaurant: inventory, recipes, menu, ordering, invoices, scheduling, timesheets, pay periods, hiring, training, SOPs, tasks, equipment, kitchen display, sales, reports, reviews, phone calls, table bookings and team chat.',
  'Tools are limited to what the signed-in person may do in ordio. Read tools run freely.',
  "Changes are real: depending on how the person signed in, a change may be made as soon as you call the tool, so tell them what will change and get their yes first. Never call a tool expecting only a preview.",
  "Some changes always need the person to confirm in ordio: those calls return a preview and links and change nothing. Say it is not done yet and give them the link.",
  'When a screen would help, or no tool does what they ask, use get_ordio_link to give them the page.',
  'Nothing can be deleted from here.',
].join(' ');

/** One MCP server bound to one caller's client and manifest. */
/**
 * `resources: false` for OAuth callers: the resources read general REST routes,
 * which accept only session tokens (OAuth is confined to the assistant tool
 * routes). The tools cover the same data.
 */
export function buildServer(client: OrdioClient, manifest: Manifest, locationNote = '', opts: { resources?: boolean; multi?: MultiLocation; localFiles?: boolean } = {}): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: locationNote ? `${INSTRUCTIONS} ${locationNote}` : INSTRUCTIONS });
  registerCatalogTools(server, client, manifest, opts.multi, { localFiles: opts.localFiles });
  if (opts.resources !== false) registerOrganizationResources(server, client);
  registerWorkflowPrompts(server);
  return server;
}

/**
 * Register one MCP tool per entry in the ordio assistant tool manifest.
 *
 * This is the whole tool surface: the API's permission-filtered manifest
 * (`GET /orgs/:orgId/assistant/tools?surface=mcp`) is the single catalog the
 * in-app assistant and voice also use, so every tool ordio adds reaches MCP
 * clients with no change here. Each entry's JSON-Schema `parameters` becomes a
 * Zod shape; its `annotations` (title, read-only / destructive / idempotent /
 * open-world hints) pass straight through for the client's approval UI.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import type { OrdioClient } from '../client.js';
import { z } from 'zod';
import { withErrorHandling } from '../utils/errors.js';
import { parametersToZodShape, type JsonSchemaObject } from './schema.js';
import { formatExecResult } from './format.js';
import { LocalFileError, resolveLocalFile, takesFile, withLocalFileParams } from './local-files.js';
import { mcpError } from '../utils/errors.js';

export interface CatalogTool {
  name: string;
  description?: string;
  parameters?: JsonSchemaObject;
  annotations?: ToolAnnotations & { title?: string };
}

export interface Manifest {
  tools?: unknown[];
  version?: string;
}

/**
 * Fetch the manifest, degrading to an empty one on failure. For stdio, where a
 * thrown error would reject main() and the server would not boot at all; a
 * manifest outage becomes a reachable-but-empty server instead.
 */
export async function loadManifestOrEmpty(client: OrdioClient): Promise<Manifest> {
  try {
    return await client.getToolManifest();
  } catch (err) {
    process.stderr.write(
      `[catalog] manifest fetch failed; registering 0 tools: ${err instanceof Error ? err.message : String(err)}\n`,
    );
    return { tools: [] };
  }
}

/**
 * Several locations on one connection: every tool takes a required `location`,
 * and each call goes to the client for exactly that location. Nothing is
 * guessed, so a change can never land somewhere the model did not name.
 */
export interface MultiLocation {
  locations: Array<{ id: string; name: string }>;
  clientFor: (orgId: string) => OrdioClient;
}

/**
 * `localFiles`: the server runs on the person's computer (stdio), so a tool that
 * takes a file's bytes also takes a `filePath` it reads here (local-files.ts).
 */
export function registerCatalogTools(server: McpServer, client: OrdioClient, manifest: Manifest, multi?: MultiLocation, opts: { localFiles?: boolean } = {}): number {
  // A malformed body (`tools` not an array) degrades to zero tools instead of throwing.
  const tools = (Array.isArray(manifest?.tools) ? manifest.tools : []) as CatalogTool[];
  let registered = 0;

  for (const tool of tools) {
    // Guard each registration: one bad entry (e.g. a duplicate name) is skipped,
    // the rest still register.
    try {
      const { title, ...hints } = tool.annotations ?? {};
      const localFile = opts.localFiles === true && takesFile(tool.parameters);
      const parameters = localFile ? withLocalFileParams(tool.parameters!) : tool.parameters;
      server.registerTool(
        tool.name,
        {
          title,
          description: tool.description ?? '',
          inputSchema: multi
            ? {
                ...parametersToZodShape(parameters),
                location: z
                  .enum(multi.locations.map((l) => l.id) as [string, ...string[]])
                  .describe(`The ordio location to act in: ${multi.locations.map((l) => `${l.id} = ${l.name}`).join('; ')}`),
              }
            : parametersToZodShape(parameters),
          ...(tool.annotations ? { annotations: { title, ...hints } } : {}),
        },
        async (rawArgs: Record<string, unknown>) =>
          withErrorHandling(async () => {
            let args = rawArgs;
            if (localFile) {
              try {
                args = await resolveLocalFile(rawArgs);
              } catch (err) {
                if (err instanceof LocalFileError) return mcpError(err.message);
                throw err;
              }
            }
            if (!multi) return formatExecResult(await client.execTool(tool.name, args));
            const { location, ...rest } = args;
            return formatExecResult(await multi.clientFor(String(location)).execTool(tool.name, rest));
          }),
      );
      registered++;
    } catch (err) {
      process.stderr.write(
        `[catalog] skipped tool ${tool?.name ?? '<unknown>'}: ${err instanceof Error ? err.message : String(err)}\n`,
      );
    }
  }
  return registered;
}

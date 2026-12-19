/**
 * Local files for catalog tools that take a file's bytes (`fileBase64`, e.g.
 * `upload_invoice`).
 *
 * A model can't reliably write megabytes of base64 into a tool call, but on
 * stdio this server runs on the person's own computer and can read the file
 * itself. So on stdio such a tool also takes `filePath`: the server reads the
 * file, encodes it and fills in `fileBase64`, `mimeType` and `fileName`.
 *
 * Only document and photo types are read (the extension decides), so a path to
 * a key or a config file is refused before anything is read. Over HTTP there is
 * no local disk here, so the tool keeps `fileBase64` only.
 */

import { readFile, stat } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { homedir } from 'node:os';
import type { JsonSchemaObject } from './schema.js';

export const FILE_ARG = 'fileBase64';

/** Extension → MIME type: what a catalog file tool accepts today. */
const TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
};

/** A JSON request to the API is capped at 10 MB; base64 adds a third. */
export const MAX_LOCAL_FILE_BYTES = 7 * 1024 * 1024;

export function takesFile(parameters?: JsonSchemaObject): boolean {
  return Boolean(parameters?.properties && FILE_ARG in parameters.properties);
}

/** The tool's parameters with `filePath` added, and the bytes and type no longer required. */
export function withLocalFileParams(parameters: JsonSchemaObject): JsonSchemaObject {
  return {
    ...parameters,
    properties: {
      filePath: {
        type: 'string',
        description: `Path to the file on this computer (${Object.keys(TYPES).join(', ')}). Use this instead of ${FILE_ARG}; the server reads and sends the file.`,
      },
      ...parameters.properties,
    },
    required: (parameters.required ?? []).filter((r) => r !== FILE_ARG && r !== 'mimeType'),
  };
}

export class LocalFileError extends Error {}

/** Turn `filePath` into the bytes, type and name the API tool takes. Args without it pass through. */
export async function resolveLocalFile(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { filePath, ...rest } = args;
  if (filePath === undefined || filePath === '') {
    if (typeof rest[FILE_ARG] !== 'string') throw new LocalFileError(`Give filePath (a file on this computer) or ${FILE_ARG}.`);
    return rest;
  }
  if (typeof filePath !== 'string') throw new LocalFileError('filePath must be a path.');
  if (typeof rest[FILE_ARG] === 'string') throw new LocalFileError(`Give filePath or ${FILE_ARG}, not both.`);

  const path = resolve(filePath.replace(/^~(?=$|[\\/])/, homedir()));
  const mimeType = TYPES[extname(path).toLowerCase()];
  if (!mimeType) throw new LocalFileError(`Only ${Object.keys(TYPES).join(', ')} files can be sent.`);

  let size: number;
  try {
    const s = await stat(path);
    if (!s.isFile()) throw new LocalFileError(`${filePath} is not a file.`);
    size = s.size;
  } catch (err) {
    if (err instanceof LocalFileError) throw err;
    throw new LocalFileError(`Can't read ${filePath}: ${(err as NodeJS.ErrnoException).code ?? 'unreadable'}.`);
  }
  if (size > MAX_LOCAL_FILE_BYTES) {
    throw new LocalFileError(`${basename(path)} is ${(size / 1048576).toFixed(1)} MB; files sent from here can be up to 7 MB.`);
  }

  const bytes = await readFile(path);
  return {
    ...rest,
    [FILE_ARG]: bytes.toString('base64'),
    mimeType,
    fileName: typeof rest.fileName === 'string' && rest.fileName ? rest.fileName : basename(path),
  };
}

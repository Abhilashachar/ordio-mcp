/**
 * Convert a JSON-Schema `parameters` object (as served by the ordio assistant
 * tool manifest) into a Zod "raw shape" — the `{ key: ZodType }` record that
 * `server.tool(name, desc, shape, handler)` expects.
 *
 * The manifest uses lowercase JSON-Schema type strings
 * (`string | number | integer | boolean | array | object`). Nested objects and
 * lists keep their shape, so a client sees what each item takes. Anything this
 * converter does not understand degrades to `z.any()` so registration can
 * NEVER throw on an unexpected shape.
 */

import { z } from 'zod';
import type { ZodRawShape, ZodTypeAny } from 'zod';

export interface JsonSchemaProperty {
  type?: string;
  description?: string;
  enum?: string[];
  items?: JsonSchemaProperty;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

export interface JsonSchemaObject {
  type?: string;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

/** Nesting past this is served as "anything" rather than followed. */
const MAX_DEPTH = 6;

/** Map a single JSON-Schema property to its Zod type (no optional/describe). */
function baseSchemaFor(prop: JsonSchemaProperty, depth = 0): ZodTypeAny {
  if (depth > MAX_DEPTH) return z.any();
  switch (prop.type) {
    case 'string':
      if (Array.isArray(prop.enum) && prop.enum.length > 0) {
        // The tuple cast is required for z.enum's type signature.
        return z.enum(prop.enum as [string, ...string[]]);
      }
      return z.string();
    case 'number':
    case 'integer':
      return z.number();
    case 'boolean':
      return z.boolean();
    case 'array':
      return prop.items ? z.array(baseSchemaFor(prop.items, depth + 1)) : z.array(z.any());
    case 'object': {
      const fields = parametersToZodShape(prop, depth + 1);
      // Unknown keys pass through: the API validates, and its error is better than a silently dropped field.
      return Object.keys(fields).length > 0 ? z.object(fields).passthrough() : z.any();
    }
    default:
      return z.any();
  }
}

export function parametersToZodShape(parameters?: JsonSchemaObject, depth = 0): ZodRawShape {
  const properties = parameters?.properties;
  if (!properties) return {};

  const required = new Set(parameters?.required ?? []);
  const shape: ZodRawShape = {};

  for (const [name, prop] of Object.entries(properties)) {
    let schema: ZodTypeAny;
    try {
      schema = baseSchemaFor(prop ?? {}, depth);
    } catch {
      // Never let a malformed property break registration.
      schema = z.any();
    }
    if (!required.has(name)) schema = schema.optional();
    if (prop?.description) schema = schema.describe(prop.description);
    shape[name] = schema;
  }

  return shape;
}

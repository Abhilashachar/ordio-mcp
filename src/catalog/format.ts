/**
 * Format a raw `ToolExecutionResult` (from `POST .../assistant/tools/:name`,
 * returned verbatim by `OrdioClient.execTool`) into an MCP tool response.
 *
 * The gateway returns one of four `kind`s:
 *   - `result`              → the operation ran; surface `data`.
 *   - `confirm-required`    → a person must confirm in the ordio app; nothing ran.
 *   - `needs-clarification` → ambiguous input; surface candidates + prompt.
 *   - `denied`              → policy/permission refusal; surface as an MCP error.
 */

import { formatItem, formatList } from '../utils/format.js';
import { mcpError } from '../utils/errors.js';

/** Structurally compatible with the (unexported) MCP tool-result types. */
type TextResult = {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
};

/** Loose shape matching `OrdioClient.execTool`'s raw return. */
type ExecResult = { kind: string; [key: string]: unknown };

function textResult(text: string): TextResult {
  return { content: [{ type: 'text', text }] };
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function candidateLabel(candidate: unknown): string {
  if (typeof candidate === 'string') return candidate;
  if (candidate && typeof candidate === 'object') {
    const c = candidate as Record<string, unknown>;
    const label = c.name ?? c.title ?? c.displayName ?? c.label ?? c.id;
    if (label !== undefined) return String(label);
  }
  return stringify(candidate);
}

/**
 * The API's `links` (absolute ordio URLs for what the call made or read, e.g.
 * the drafted order) as a text block the model can hand to the person.
 * Only http(s) URLs with a label are kept; anything else is dropped.
 */
function linksBlock(links: unknown): string | null {
  if (!Array.isArray(links)) return null;
  const lines = links.flatMap((l) => {
    if (!l || typeof l !== 'object') return [];
    const { label, url } = l as Record<string, unknown>;
    if (typeof label !== 'string' || typeof url !== 'string' || !/^https?:\/\//.test(url)) return [];
    return [`- ${label}: ${url}`];
  });
  if (lines.length === 0) return null;
  return ['Open in ordio (give the user these links):', ...lines].join('\n');
}

function withLinks(base: TextResult, links: unknown): TextResult {
  const block = linksBlock(links);
  return block ? { ...base, content: [...base.content, { type: 'text', text: block }] } : base;
}

export function formatExecResult(result: ExecResult): TextResult {
  switch (result.kind) {
    case 'result': {
      const data = result.data;
      let base: TextResult;
      if (data === null || data === undefined) base = textResult('Done.');
      else if (Array.isArray(data)) base = formatList(data);
      else if (typeof data === 'object') base = formatItem(data);
      else base = textResult(String(data));
      return withLinks(base, result.links);
    }

    case 'confirm-required': {
      // The API withholds the confirm token from agents on purpose (BE-AI-TOOL-001):
      // a model must not mint and redeem its own confirmation. Nothing has changed.
      const preview = stringify(result.preview);
      const parts = [
        'Not done: ordio only makes this kind of change after a person confirms it, and that confirmation cannot be given from here. Nothing has been changed.',
      ];
      if (preview) parts.push(`What would change:\n${preview}`);
      parts.push('Tell the user what would change and that they can make the change themselves in the ordio app. Do not retry this call.');
      // The links go to the record or screen where the person makes the change.
      return withLinks(textResult(parts.join('\n\n')), result.links);
    }

    case 'needs-clarification': {
      const candidates = Array.isArray(result.candidates) ? result.candidates : [];
      const prompt = typeof result.prompt === 'string' ? result.prompt : '';
      const parts = ['Clarification needed to continue.'];
      if (prompt) parts.push(prompt);
      if (candidates.length > 0) {
        parts.push(
          ['Candidates:', ...candidates.map((c) => `- ${candidateLabel(c)}`)].join('\n'),
        );
      }
      return textResult(parts.join('\n\n'));
    }

    case 'denied': {
      const reason = typeof result.reason === 'string' ? result.reason : 'no reason given';
      return mcpError(`Denied: ${reason}`);
    }

    default:
      return textResult(stringify(result));
  }
}

import { describe, it, expect } from 'vitest';
import { formatExecResult } from '../../src/catalog/format.js';

function text(result: { content: { type: string; text: string }[] }): string {
  return result.content.map((c) => c.text).join('\n');
}

describe('formatExecResult', () => {
  it("formats kind:'result' with object data", () => {
    const out = formatExecResult({ kind: 'result', data: { id: 'sh_1', name: 'Morning shift' } });
    expect(out.isError).toBeFalsy();
    const t = text(out);
    expect(t).toContain('sh_1');
    expect(t).toContain('Morning shift');
  });

  it("formats kind:'result' with array data as a list", () => {
    const out = formatExecResult({
      kind: 'result',
      data: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
    });
    const t = text(out);
    expect(t).toContain('2');
    expect(t).toContain('A');
    expect(t).toContain('B');
  });

  it("formats kind:'result' with scalar/string data", () => {
    const out = formatExecResult({ kind: 'result', data: 'Shift published.' });
    expect(text(out)).toContain('Shift published.');
    expect(out.isError).toBeFalsy();
  });

  it("formats kind:'confirm-required' as not-done, with the preview and no token or retry", () => {
    const out = formatExecResult({ kind: 'confirm-required', preview: 'Move 3 shifts to Friday', args: {} });
    const t = text(out);
    expect(t).toContain('Nothing has been changed');
    expect(t).toContain('Move 3 shifts to Friday');
    expect(t).toContain('Do not retry');
    expect(t).not.toContain('confirmToken');
    expect(out.isError).toBeFalsy();
  });

  it("formats kind:'confirm-required' with an object preview", () => {
    const t = text(formatExecResult({ kind: 'confirm-required', preview: { action: 'update', count: 3 } }));
    expect(t).toContain('update');
  });

  it("formats kind:'needs-clarification' listing candidates and prompt", () => {
    const out = formatExecResult({
      kind: 'needs-clarification',
      prompt: 'Which station did you mean?',
      candidates: [
        { id: 's1', name: 'Grill' },
        { id: 's2', name: 'Fry' },
      ],
    });
    const t = text(out);
    expect(t).toContain('Which station did you mean?');
    expect(t).toContain('Grill');
    expect(t).toContain('Fry');
    expect(out.isError).toBeFalsy();
  });

  it("formats kind:'needs-clarification' with string candidates", () => {
    const out = formatExecResult({
      kind: 'needs-clarification',
      prompt: 'Pick one',
      candidates: ['Alpha', 'Beta'],
    });
    const t = text(out);
    expect(t).toContain('Alpha');
    expect(t).toContain('Beta');
  });

  it("formats kind:'denied' as an error via mcpError", () => {
    const out = formatExecResult({ kind: 'denied', reason: 'insufficient permissions' });
    expect(out.isError).toBe(true);
    expect(text(out)).toContain('Denied: insufficient permissions');
  });

  it('does not throw on an unknown kind', () => {
    expect(() => formatExecResult({ kind: 'mystery', foo: 'bar' })).not.toThrow();
  });
});

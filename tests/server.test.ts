import { describe, it, expect } from 'vitest';
import { INSTRUCTIONS } from '../src/server.js';

// The API makes many changes straight away for an OAuth caller. A model told "those calls only preview"
// would call one to see what happens, and it would happen.
describe('server instructions', () => {
  it('never promise that a change is only previewed', () => {
    expect(INSTRUCTIONS).toMatch(/get their yes first/);
    expect(INSTRUCTIONS).toMatch(/Never call a tool expecting only a preview/);
  });
  it('point to get_ordio_link', () => {
    expect(INSTRUCTIONS).toContain('get_ordio_link');
  });
});

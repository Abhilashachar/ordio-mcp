import { describe, it, expect } from 'vitest';
import { INSTRUCTIONS } from '../src/server.js';

// A model that thinks a call only previews makes a change nobody asked for.
describe('server instructions', () => {
  it('say changes run at once and never promise a preview', () => {
    expect(INSTRUCTIONS).toMatch(/run at once/);
    expect(INSTRUCTIONS).not.toMatch(/return a preview/);
    expect(INSTRUCTIONS).toMatch(/only when the person asked/);
  });
  it('point to get_ordio_link', () => {
    expect(INSTRUCTIONS).toContain('get_ordio_link');
  });
});

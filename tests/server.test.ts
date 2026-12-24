import { describe, it, expect } from 'vitest';
import { INSTRUCTIONS } from '../src/server.js';

// A model that thinks a preview was a change tells the person it is done; one that thinks every
// call only previews runs a quick action nobody asked for.
describe('server instructions', () => {
  it('say confirm-gated changes only preview, and that some actions run', () => {
    expect(INSTRUCTIONS).toMatch(/return a preview and links and change nothing/);
    expect(INSTRUCTIONS).toMatch(/run at once/);
  });
  it('point to get_ordio_link', () => {
    expect(INSTRUCTIONS).toContain('get_ordio_link');
  });
});

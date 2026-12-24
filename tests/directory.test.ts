import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { DOCS_URL, OAUTH_SCOPES, PRIVACY_URL, TERMS_URL } from '../src/transports/http.js';

// Both directories refuse a listing that is over a limit, and only at upload.
const PLUGIN = 'directory/openai/plugin';
const read = (p: string) => readFileSync(p, 'utf8');
const plugin = JSON.parse(read(`${PLUGIN}/plugin.json`));
const openai = plugin.extensions['com.openai'];
const ui = openai.interface;

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('ChatGPT plugin package', () => {
  it('keeps the listing inside OpenAI\'s limits', () => {
    expect(plugin.name).toMatch(/^[a-z0-9-]{1,64}$/);
    expect(plugin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(plugin.description.length).toBeLessThanOrEqual(1024);
    expect(plugin.keywords.length).toBeLessThanOrEqual(25);
    expect(ui.displayName.length).toBeLessThanOrEqual(30);
    expect(ui.shortDescription.length).toBeLessThanOrEqual(30);
    expect(ui.longDescription.length).toBeLessThanOrEqual(4000);
    expect(ui.developerName.length).toBeLessThanOrEqual(80);
    expect(ui.category).toBe('Business & Operations');
    expect(ui.capabilities.length).toBeLessThanOrEqual(20);
    for (const c of ui.capabilities) expect(c.length).toBeLessThanOrEqual(120);
    expect(ui.defaultPrompt.length).toBeLessThanOrEqual(3);
    for (const p of ui.defaultPrompt) expect(p.length).toBeLessThanOrEqual(128);
    expect(contrast(ui.brandColor, '#ffffff')).toBeGreaterThanOrEqual(2);
    expect(contrast(ui.brandColorDark, '#212121')).toBeGreaterThanOrEqual(2);
  });

  it('links the same public pages as the server metadata', () => {
    expect(ui.supportURL).toBe(DOCS_URL);
    expect(ui.privacyPolicyURL).toBe(PRIVACY_URL);
    expect(ui.termsOfServiceURL).toBe(TERMS_URL);
  });

  it('does not sell anything', () => {
    expect(JSON.stringify(ui)).not.toMatch(/\$\d|free trial|pricing|upgrade|subscribe/i);
  });

  it('has exactly five positive and three negative review cases, and no credentials', () => {
    const { positive, negative } = openai.review.test_cases;
    expect(positive).toHaveLength(5);
    expect(negative).toHaveLength(3);
    for (const c of positive) expect(c.description && c.prompt && c.tools_triggered && c.expected_behavior).toBeTruthy();
    for (const c of negative) expect(c.description && c.prompt).toBeTruthy();
    expect(openai.review).not.toHaveProperty('test_credentials');
    expect(openai.review).not.toHaveProperty('reviewer_instructions');
    expect(openai.publication.release_notes).toBeTruthy();
  });

  it('ships square PNG icons in the allowed size', () => {
    for (const p of [ui.composerIcon, ui.logo]) {
      const png = readFileSync(`${PLUGIN}/${p}`);
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
      expect(w).toBe(h);
      expect(w).toBeGreaterThanOrEqual(48);
      expect(w).toBeLessThanOrEqual(4096);
    }
  });

  it('points at the live server and asks Clerk only for scopes it grants', () => {
    const { ordio } = JSON.parse(read(`${PLUGIN}/mcp.json`)).mcpServers;
    const { auth } = ordio.extensions['com.openai'];
    expect(ordio.url).toBe('https://api.getordio.com/mcp');
    expect(auth.resource).toBe(ordio.url);
    expect(auth.client).toEqual({ mode: 'cimd' });
    expect(auth.baseScopes).toEqual(OAUTH_SCOPES);
    expect(auth.defaultScopes).toEqual(OAUTH_SCOPES);
  });

  it('has a valid skill, also used for onboarding', () => {
    const path = `${PLUGIN}/${openai.onboardingSkill}`;
    expect(existsSync(path)).toBe(true);
    const [, front, body] = /^---\n([\s\S]*?)\n---\n([\s\S]+)$/.exec(read(path))!;
    const name = /^name: (.+)$/m.exec(front)![1];
    expect(`${plugin.name}:${name}`.length).toBeLessThanOrEqual(64);
    expect(/^description: (.+)$/m.exec(front)![1].length).toBeLessThanOrEqual(1024);
    expect(body.trim()).toBeTruthy();
  });
});

describe('Claude listing', () => {
  const md = read('directory/anthropic.md');
  const field = (name: string) => new RegExp(`\\*\\*${name}\\*\\*[^\\n]*\\n\\n([\\s\\S]*?)\\n\\n(?=\\*\\*|## )`).exec(md)![1];

  it('keeps the text inside the portal\'s limits', () => {
    expect(field('Name').length).toBeLessThanOrEqual(100);
    expect(field('One-liner').length).toBeLessThanOrEqual(200);
    const description = field('Description');
    expect(description).toContain('You need an ordio account to connect.');
    expect(description.length).toBeLessThanOrEqual(2000);
  });

  it('links the same public pages as the server metadata', () => {
    expect(field('Documentation URL')).toBe(DOCS_URL);
    expect(field('Privacy policy URL')).toBe(PRIVACY_URL);
  });
});

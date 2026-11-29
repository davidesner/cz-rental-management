import type { Client } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { skillFile, SkillsUnavailable, type SkillsPort } from '../core/skills/catalog.js';
import { buildApp } from '../server/app.js';
import { freshDb } from './helpers/db.js';
import { registerUser } from './helpers/fixtures.js';
import { APP, appFetch, mcpClient, obtainMcpToken, resultJson } from './helpers/mcp-oauth.js';

const C1 = 'c'.repeat(40);
const C2 = 'd'.repeat(40);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const MAIN = '---\nname: rocni-vyuctovani\ndescription: Roční vyúčtování pro nájemníka.\n---\n\n# Roční vyúčtování';

const state = { available: true, commit: C1 };
const source = () => ({ repo: 'owner/repo', ref: 'main', commit: state.commit });
const text = (s: string) => skillFile(new TextEncoder().encode(s));
const files = new Map([
  ['rocni-vyuctovani/SKILL.md', text(MAIN)],
  ['rocni-vyuctovani/scripts/generate.py', text('print("pdf")')],
  ['rocni-vyuctovani/scripts/vzor.png', skillFile(PNG)],
]);
const skills: SkillsPort = {
  async snapshot() {
    if (!state.available) throw new SkillsUnavailable('the skills could not be loaded from GitHub right now, try again in a moment');
    return { source: source(), files };
  },
};

type Boot = Awaited<ReturnType<typeof boot>>;
async function boot() {
  const { db, client: dbClient } = await freshDb();
  const app = buildApp({ db, skills });
  await registerUser(app, 'alice@example.test', 'alice-password-1', 'Alice');
  const { accessToken } = await obtainMcpToken(app, 'alice@example.test', 'alice-password-1');
  const client = await mcpClient(app, accessToken);
  return { db, dbClient, app, client };
}

let t: Boot;
let client: Client;
beforeAll(async () => {
  t = await boot();
  client = t.client;
});
afterAll(async () => {
  await client?.close();
  await t?.dbClient.close();
});

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args });
  return { ok: !r.isError, data: resultJson(r) as Record<string, unknown> };
}

describe('skills tools (fallback for clients without the skills extension)', () => {
  it('the instructions point the agent at list_skills', () => {
    expect(client.getInstructions()).toContain('list_skills');
  });

  it('list_skills lists the skills with their source commit', async () => {
    const r = await call('list_skills', {});
    expect(r.ok).toBe(true);
    expect(r.data).toEqual({
      source: source(),
      skills: [
        {
          name: 'rocni-vyuctovani',
          description: 'Roční vyúčtování pro nájemníka.',
          files: ['SKILL.md', 'scripts/generate.py', 'scripts/vzor.png'],
        },
      ],
    });
  });

  it('read_skill returns SKILL.md or a listed file as text, with its skill:// uri', async () => {
    const main = await call('read_skill', { name: 'rocni-vyuctovani' });
    expect(main.data).toMatchObject({
      file: 'SKILL.md',
      commit: C1,
      uri: 'skill://rocni-vyuctovani/SKILL.md',
      text: expect.stringContaining('# Roční vyúčtování'),
    });
    const script = await call('read_skill', { name: 'rocni-vyuctovani', file: 'scripts/generate.py' });
    expect(script.data.text).toBe('print("pdf")');
  });

  it('read_skill gives a binary file as its uri and a signed link that downloads it', async () => {
    const r = await call('read_skill', { name: 'rocni-vyuctovani', file: 'scripts/vzor.png' });
    const data = r.data as Record<string, string | number>;
    expect(data).toMatchObject({ uri: 'skill://rocni-vyuctovani/scripts/vzor.png', mimeType: 'image/png', size: PNG.length });
    expect(data).not.toHaveProperty('text');
    expect(Date.parse(data.expiresAt as string)).toBeGreaterThan(Date.now());
    expect(String(data.url).startsWith(`${APP}/api/skill-files?`)).toBe(true);

    const fetchApp = appFetch(t.app);
    const res = await fetchApp(data.url as string);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);

    const tampered = String(data.url).replace('vzor.png', 'SKILL.md');
    expect((await fetchApp(tampered)).status).toBe(403);
    expect((await fetchApp(`${APP}/api/skill-files`)).status).toBe(403);

    state.commit = C2;
    try {
      expect((await fetchApp(data.url as string)).status).toBe(410);
    } finally {
      state.commit = C1;
    }
  });

  it('read_skill refuses an unknown skill or file with not_found', async () => {
    const unknown = await call('read_skill', { name: 'neexistuje' });
    expect(unknown.ok).toBe(false);
    expect(unknown.data).toMatchObject({ error: { kind: 'not_found' } });
    const escape = await call('read_skill', { name: 'rocni-vyuctovani', file: '../../README.md' });
    expect(escape.data).toMatchObject({ error: { kind: 'not_found' } });
  });

  it('a source that cannot load is an unavailable error, not an internal one', async () => {
    state.available = false;
    try {
      const r = await call('list_skills', {});
      expect(r.ok).toBe(false);
      expect(r.data).toEqual({ error: { kind: 'unavailable', message: expect.stringContaining('GitHub') } });
    } finally {
      state.available = true;
    }
  });
});

describe('MCP skills extension (SEP-2640)', () => {
  it('is declared, lists the skill with digests and serves verified files, binaries as blobs', async () => {
    const sc = new SkillsClient(client);
    expect(sc.supported).toBe(true);
    const listing = await sc.list();
    expect(listing.ttlMs).toBe(300_000);
    expect(listing.skills.map((s) => s.uri)).toEqual(['skill://rocni-vyuctovani/SKILL.md']);
    const skill = listing.skills[0]!;
    expect(skill.frontmatter).toMatchObject({ name: 'rocni-vyuctovani', description: 'Roční vyúčtování pro nájemníka.' });

    const main = await sc.read(skill);
    expect(main.verified).toBe(true);
    expect(main.body).toContain('# Roční vyúčtování');

    const png = await sc.read(skill, 'scripts/vzor.png');
    expect(png.verified).toBe(true);
    expect(png.mimeType).toBe('image/png');
    expect(png.bytes).toEqual(PNG);

    expect((await sc.get('skill://rocni-vyuctovani/SKILL.md')).skill.uri).toBe(skill.uri);
  });

  it('refuses a file the skill does not list', async () => {
    await expect(client.readResource({ uri: 'skill://rocni-vyuctovani/README.md' })).rejects.toThrow();
  });
});

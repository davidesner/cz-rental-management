import { describe, expect, it } from 'vitest';
import { SkillsUnavailable } from '../core/skills/catalog.js';
import { skillsConfigFromEnv } from '../server/skills/config.js';
import { createGithubSkills } from '../server/skills/github.js';

const C1 = '1'.repeat(40);
const C2 = '2'.repeat(40);
const REPO = 'owner/skills-repo';

type Repo = { commit: string; files: Record<string, string | Buffer> };

/** A fake GitHub API over one repository state; `down` makes every call fail. */
function fakeGithub(initial: Repo) {
  const state = { repo: initial, down: false };
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const blobSha = (path: string) => `blob:${state.repo.commit}:${path}`;
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const headers = init.headers as Record<string, string>;
    calls.push({ url, headers });
    if (state.down) throw new Error('network down');
    const path = url.replace(`https://api.github.com/repos/${REPO}`, '');
    if (path === '/commits/main') {
      const etag = `"${state.repo.commit}"`;
      if (headers['If-None-Match'] === etag) return new Response(null, { status: 304 });
      return new Response(state.repo.commit, { headers: { etag } });
    }
    if (path === `/git/trees/${state.repo.commit}?recursive=1`) {
      const tree = Object.entries(state.repo.files).map(([p, v]) => ({ path: p, type: 'blob', sha: blobSha(p), size: Buffer.byteLength(v) }));
      return Response.json({ tree: [{ path: 'plugins', type: 'tree', sha: 't' }, ...tree], truncated: false });
    }
    const blob = Object.keys(state.repo.files).find((p) => path === `/git/blobs/${blobSha(p)}`);
    if (blob) {
      const v = state.repo.files[blob]!;
      return new Response(typeof v === 'string' ? v : new Uint8Array(v));
    }
    return new Response('not found', { status: 404 });
  };
  return { state, calls, fetch };
}

const files = {
  'plugins/p/skills/a/SKILL.md': '---\ndescription: A\n---\n',
  'plugins/p/skills/a/scripts/r.py': 'print(1)',
  'plugins/p/skills/a/icon.png': Buffer.from([0x89, 0x50, 0x00, 0x01]),
  'plugins/p/README.md': 'outside the skills dir',
  'README.md': 'repository root',
};

function setup(over: { token?: string | null } = {}) {
  const gh = fakeGithub({ commit: C1, files });
  let t = 0;
  const port = createGithubSkills(
    { repo: REPO, ref: 'main', dir: 'plugins/p/skills', token: over.token === undefined ? 'tok' : over.token },
    { fetch: gh.fetch, now: () => t, ttlMs: 1000, retryMs: 100 },
  );
  return { gh, port, advance: (ms: number) => (t += ms) };
}

describe('skillsConfigFromEnv', () => {
  it('defaults to the plugin repository, main and its skills folder, without a token', () => {
    expect(skillsConfigFromEnv({})).toEqual({
      repo: 'davidesner/cz-rental-management-plugins', ref: 'main', dir: 'plugins/rental-management/skills', token: null,
    });
  });
  it('takes the escape hatches, trimming slashes off the directory', () => {
    expect(skillsConfigFromEnv({ SKILLS_REPO: 'x/y', SKILLS_REF: 'preview', SKILLS_DIR: '/skills/', SKILLS_GITHUB_TOKEN: ' t ' })).toEqual({
      repo: 'x/y', ref: 'preview', dir: 'skills', token: 't',
    });
  });
});

describe('GitHub skills source', () => {
  it('loads the files under the skills directory of the resolved commit, binaries included, with the token', async () => {
    const { gh, port } = setup();
    const s = await port.snapshot();
    expect(s.source).toEqual({ repo: REPO, ref: 'main', commit: C1 });
    expect([...s.files.keys()].sort()).toEqual(['a/SKILL.md', 'a/icon.png', 'a/scripts/r.py']);
    expect(s.files.get('a/scripts/r.py')!.text).toBe('print(1)');
    expect(s.files.get('a/icon.png')).toEqual({ bytes: new Uint8Array([0x89, 0x50, 0x00, 0x01]), text: null });
    expect(gh.calls.every((c) => c.headers.Authorization === 'Bearer tok')).toBe(true);
  });

  it('sends no Authorization header without a token', async () => {
    const { gh, port } = setup({ token: null });
    await port.snapshot();
    expect(gh.calls.some((c) => 'Authorization' in c.headers)).toBe(false);
  });

  it('serves from memory within the TTL, then checks with the ETag and keeps the snapshot on 304', async () => {
    const { gh, port, advance } = setup();
    const first = await port.snapshot();
    const n = gh.calls.length;
    await port.snapshot();
    expect(gh.calls.length).toBe(n);
    advance(1001);
    expect(await port.snapshot()).toBe(first);
    expect(gh.calls.length).toBe(n + 1);
    expect(gh.calls.at(-1)!.headers['If-None-Match']).toBe(`"${C1}"`);
  });

  it('picks up a new commit after the TTL', async () => {
    const { gh, port, advance } = setup();
    await port.snapshot();
    gh.state.repo = { commit: C2, files: { 'plugins/p/skills/b/SKILL.md': '---\ndescription: B\n---\n' } };
    advance(1001);
    const s = await port.snapshot();
    expect(s.source.commit).toBe(C2);
    expect([...s.files.keys()]).toEqual(['b/SKILL.md']);
  });

  it('keeps serving the last snapshot when GitHub fails, and retries after retryMs', async () => {
    const { gh, port, advance } = setup();
    const first = await port.snapshot();
    gh.state.down = true;
    advance(1001);
    expect(await port.snapshot()).toBe(first);
    const n = gh.calls.length;
    advance(50);
    await port.snapshot();
    expect(gh.calls.length).toBe(n);
    gh.state.down = false;
    gh.state.repo = { commit: C2, files };
    advance(100);
    expect((await port.snapshot()).source.commit).toBe(C2);
  });

  it('fails with SkillsUnavailable when nothing was ever loaded', async () => {
    const { gh, port } = setup();
    gh.state.down = true;
    await expect(port.snapshot()).rejects.toBeInstanceOf(SkillsUnavailable);
  });

  it('shares one refresh between concurrent calls', async () => {
    const { gh, port } = setup();
    await Promise.all([port.snapshot(), port.snapshot(), port.snapshot()]);
    expect(gh.calls.filter((c) => c.url.endsWith('/commits/main'))).toHaveLength(1);
  });
});

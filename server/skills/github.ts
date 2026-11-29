import { skillFile, SkillsUnavailable, type SkillFile, type SkillsPort, type SkillsSnapshot } from '../../core/skills/catalog.js';
import type { SkillsConfig } from './config.js';

/**
 * Reads the skills directory of a GitHub repository at run time and keeps it in memory.
 *
 * Every `ttlMs` the ref is resolved again with a conditional request (an unchanged ref answers
 * 304, which GitHub does not count against the rate limit); only a new commit loads the tree and
 * the files again. When GitHub fails, the last good snapshot keeps being served and the next try
 * comes after `retryMs`; with no snapshot yet the call fails with `SkillsUnavailable`.
 */

const API = 'https://api.github.com';
const MAX_FILES = 200;
/** Per file and in total; skills with images or PDFs fit, the snapshot stays small in memory. */
const MAX_FILE_BYTES = 5_000_000;
const MAX_TOTAL_BYTES = 16_000_000;

type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

export type GithubSkillsOptions = {
  fetch?: FetchFn;
  now?: () => number;
  /** How long a snapshot is used before the ref is checked again. */
  ttlMs?: number;
  /** After a failed check with a snapshot in hand, how long until the next try. */
  retryMs?: number;
  timeoutMs?: number;
};

type TreeEntry = { path: string; type: string; sha: string; size?: number };

export function createGithubSkills(config: SkillsConfig, opts: GithubSkillsOptions = {}): SkillsPort {
  const doFetch: FetchFn = opts.fetch ?? ((url, init) => fetch(url, init));
  const now = opts.now ?? Date.now;
  const ttlMs = opts.ttlMs ?? 5 * 60_000;
  const retryMs = opts.retryMs ?? 30_000;
  const timeoutMs = opts.timeoutMs ?? 8_000;
  const dir = `${config.dir}/`;

  let current: SkillsSnapshot | null = null;
  let etag: string | null = null;
  let nextCheck = 0;
  let inFlight: Promise<SkillsSnapshot> | null = null;

  async function get(path: string, accept: string, extra: Record<string, string> = {}): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: accept,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'rental-management',
      ...extra,
    };
    if (config.token) headers.Authorization = `Bearer ${config.token}`;
    return doFetch(`${API}/repos/${config.repo}${path}`, { headers, signal: AbortSignal.timeout(timeoutMs) });
  }

  function failed(res: Response, what: string): never {
    throw new Error(`GitHub ${what}: HTTP ${res.status}`);
  }

  async function load(commit: string): Promise<SkillsSnapshot> {
    const treeRes = await get(`/git/trees/${commit}?recursive=1`, 'application/vnd.github+json');
    if (!treeRes.ok) failed(treeRes, 'tree');
    const tree = (await treeRes.json()) as { tree: TreeEntry[]; truncated?: boolean };
    if (tree.truncated) console.warn('[skills] GitHub tree truncated', { repo: config.repo, commit });
    const blobs = tree.tree.filter((e) => e.type === 'blob' && e.path.startsWith(dir) && !e.path.endsWith('.DS_Store'));
    if (blobs.length > MAX_FILES) throw new Error(`skills: ${blobs.length} files, at most ${MAX_FILES}`);
    const files = new Map<string, SkillFile>();
    let total = 0;
    const skipped: string[] = blobs.filter((b) => (b.size ?? 0) > MAX_FILE_BYTES).map((b) => b.path);
    const wanted = blobs.filter((b) => (b.size ?? 0) <= MAX_FILE_BYTES);
    if (wanted.reduce((s, b) => s + (b.size ?? 0), 0) > MAX_TOTAL_BYTES) throw new Error(`skills: more than ${MAX_TOTAL_BYTES} bytes`);
    // A few at a time: a cold start waits for these.
    for (let i = 0; i < wanted.length; i += 8) {
      const batch = wanted.slice(i, i + 8);
      const loaded = await Promise.all(
        batch.map(async (b) => {
          const res = await get(`/git/blobs/${b.sha}`, 'application/vnd.github.raw');
          if (!res.ok) failed(res, `blob ${b.path}`);
          return { path: b.path, data: new Uint8Array(await res.arrayBuffer()) };
        }),
      );
      for (const { path, data } of loaded) {
        if (data.length > MAX_FILE_BYTES) {
          skipped.push(path);
          continue;
        }
        total += data.length;
        if (total > MAX_TOTAL_BYTES) throw new Error(`skills: more than ${MAX_TOTAL_BYTES} bytes`);
        files.set(path.slice(dir.length), skillFile(data));
      }
    }
    if (skipped.length) console.warn('[skills] files left out (too large)', { files: skipped });
    return { source: { repo: config.repo, ref: config.ref, commit }, files };
  }

  async function refresh(): Promise<SkillsSnapshot> {
    try {
      const res = await get(
        `/commits/${encodeURIComponent(config.ref)}`,
        'application/vnd.github.sha',
        etag && current ? { 'If-None-Match': etag } : {},
      );
      if (res.status === 304 && current) {
        nextCheck = now() + ttlMs;
        return current;
      }
      if (!res.ok) failed(res, `ref ${config.ref}`);
      const commit = (await res.text()).trim();
      if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('GitHub ref: not a commit sha');
      const next = commit === current?.source.commit ? current : await load(commit);
      current = next;
      etag = res.headers.get('etag');
      nextCheck = now() + ttlMs;
      return next;
    } catch (e) {
      if (current) {
        console.warn('[skills] refresh failed, serving the last snapshot', { err: e, commit: current.source.commit });
        nextCheck = now() + retryMs;
        return current;
      }
      console.error('[skills] cannot load', { err: e, repo: config.repo, ref: config.ref });
      throw new SkillsUnavailable('the skills could not be loaded from GitHub right now, try again in a moment', { cause: e });
    }
  }

  return {
    async snapshot() {
      if (current && now() < nextCheck) return current;
      inFlight ??= refresh().finally(() => {
        inFlight = null;
      });
      return inFlight;
    },
  };
}

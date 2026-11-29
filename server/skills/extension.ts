import { skillEntry, SkillsExtension, type Skill, type SkillSource } from '@modelcontextprotocol/server/ext/skills';
import { skillFolders, skillMimeType, type SkillsPort, type SkillsSnapshot } from '../../core/skills/catalog.js';

/**
 * The MCP skills extension (SEP-2640, `io.modelcontextprotocol/skills`) over the same snapshot
 * the `list_skills` / `read_skill` tools use. Clients that support the extension get
 * `skills/list`, `skills/get` and the files as `skill://<name>/<file>` resources, binaries as
 * base64 blobs; the tools stay as the fallback for the rest.
 */

const PREFIX = 'skill://';
/** Matches the GitHub snapshot's check interval; private, as every request is authenticated. */
const CACHE_HINT = { ttlMs: 5 * 60_000, cacheScope: 'private' } as const;

/** Entries (with digests) are built once per snapshot. */
const entriesBySnapshot = new WeakMap<SkillsSnapshot, Promise<Skill[]>>();

async function buildEntries(snapshot: SkillsSnapshot): Promise<Skill[]> {
  const entries: Skill[] = [];
  for (const [name, files] of skillFolders(snapshot)) {
    const record = Object.fromEntries(files.map((f) => [f, snapshot.files.get(`${name}/${f}`)!.bytes]));
    try {
      entries.push(await skillEntry(name, record));
    } catch (e) {
      // E.g. a frontmatter `name` that differs from the folder: the tools still serve it.
      console.warn('[skills] left out of the skills extension', { skill: name, err: e });
    }
  }
  return entries;
}

function entries(snapshot: SkillsSnapshot): Promise<Skill[]> {
  let p = entriesBySnapshot.get(snapshot);
  if (!p) {
    p = buildEntries(snapshot);
    entriesBySnapshot.set(snapshot, p);
  }
  return p;
}

/** `skill://<name>/<file>` to its parts; null for anything else. */
function parseUri(uri: string): { name: string; file: string } | null {
  if (!uri.startsWith(PREFIX)) return null;
  let parts: string[];
  try {
    parts = uri.slice(PREFIX.length).split('/').map(decodeURIComponent);
  } catch {
    return null;
  }
  if (parts.length < 2) return null;
  return { name: parts[0]!, file: parts.slice(1).join('/') };
}

export function createSkillsExtension(port: SkillsPort): SkillsExtension {
  const source: SkillSource = {
    async list() {
      return { skills: await entries(await port.snapshot()) };
    },
    async get(uri) {
      return (await entries(await port.snapshot())).find((s) => s.uri === uri);
    },
    async read(uri) {
      const parsed = parseUri(uri);
      if (!parsed) return undefined;
      const snapshot = await port.snapshot();
      // Only files of a listed skill are served, so no path is built from the URI.
      if (!skillFolders(snapshot).get(parsed.name)?.includes(parsed.file)) return undefined;
      const f = snapshot.files.get(`${parsed.name}/${parsed.file}`)!;
      const mimeType = skillMimeType(parsed.file, f.text !== null);
      return f.text === null ? { bytes: f.bytes, mimeType } : { text: f.text, mimeType };
    },
  };
  return new SkillsExtension({ source, cacheHint: CACHE_HINT });
}

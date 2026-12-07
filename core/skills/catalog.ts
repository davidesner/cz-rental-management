import { AppError } from '../errors.js';

/**
 * Agent skills (procedures) served over MCP. They are the plugin's skills
 * (`davidesner/cz-rental-management-plugins`, `plugins/rental-management/skills/<name>/`,
 * `SKILL.md` plus scripts and templates), read
 * at run time through a `SkillsPort`, so a merged change reaches agents the
 * moment it lands on `main`, deploy or not.
 */

export const MAIN_FILE = 'SKILL.md';
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** One file of a skill: its bytes, and its text when it is UTF-8 text (null for images and other binaries). */
export type SkillFile = { bytes: Uint8Array; text: string | null };

/** One version of the skills directory, as the port read it. */
export type SkillsSnapshot = {
  /** Where it came from: repository, the configured ref and the commit it resolved to. */
  source: { repo: string; ref: string; commit: string };
  /** Files by path relative to the skills directory (`rocni-vyuctovani/SKILL.md`). */
  files: ReadonlyMap<string, SkillFile>;
};

// ignoreBOM keeps a BOM in the text, so the text encodes back to exactly these bytes (digests).
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** A file from its bytes: text when they are valid UTF-8 without NUL bytes. */
export function skillFile(bytes: Uint8Array): SkillFile {
  if (bytes.includes(0)) return { bytes, text: null };
  try {
    return { bytes, text: utf8.decode(bytes) };
  } catch {
    return { bytes, text: null };
  }
}

/** The URI of a skill file in the MCP skills extension (SEP-2640): `skill://<name>/<file>`. */
export function skillUri(name: string, file: string = MAIN_FILE): string {
  return `skill://${name}/${file}`;
}

const MIME: Record<string, string> = {
  md: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  html: 'text/html',
  py: 'text/x-python',
  typ: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
};

/** MIME type from the file extension; `application/octet-stream` (binary) or `text/plain` (text) when unknown. */
export function skillMimeType(file: string, isText: boolean): string {
  const slash = file.lastIndexOf('/');
  const base = file.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  return MIME[ext] ?? (isText ? 'text/plain' : 'application/octet-stream');
}

export type SkillsPort = {
  /** The current snapshot; throws `SkillsUnavailable` when there is none to give. */
  snapshot(): Promise<SkillsSnapshot>;
};

export class SkillsUnavailable extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SkillsUnavailable';
  }
}

export type SkillSummary = { name: string; description: string; files: string[] };

export type SkillsList = { source: SkillsSnapshot['source']; skills: SkillSummary[] };

/** One file of a skill as `read_skill` gives it: the text, or for a binary file only what it is. */
export type SkillFileRead = {
  name: string;
  file: string;
  commit: string;
  /** The file as an MCP resource (skills extension). */
  uri: string;
  mimeType: string;
  size: number;
  /** The content of a text file; absent for a binary one. */
  text?: string;
};

/** The frontmatter value of `key`: a plain or quoted scalar, or a folded / literal block (`>`, `|`). */
export function frontmatterValue(markdown: string, key: string): string | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(markdown);
  if (!m) return null;
  const lines = m[1]!.split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (i < 0) return null;
  const raw = lines[i]!.slice(key.length + 1).trim();
  if (/^[>|][+-]?$/.test(raw)) {
    const block: string[] = [];
    for (const l of lines.slice(i + 1)) {
      if (l.trim() && !/^\s/.test(l)) break;
      block.push(l.trim());
    }
    return raw.startsWith('>') ? block.filter(Boolean).join(' ') : block.join('\n').trim();
  }
  const quoted = /^(['"])([\s\S]*)\1$/.exec(raw);
  if (!quoted) return raw;
  return quoted[1] === "'" ? quoted[2]!.replace(/''/g, "'") : quoted[2]!.replace(/\\"/g, '"');
}

/** `SKILL.md` first, the rest in path order. */
function byMainFirst(a: string, b: string): number {
  if (a === MAIN_FILE) return -1;
  if (b === MAIN_FILE) return 1;
  return a.localeCompare(b, 'en');
}

/** The files of each skill folder with a `SKILL.md`, paths relative to that folder. */
export function skillFolders(snapshot: SkillsSnapshot): Map<string, string[]> {
  const folders = new Map<string, string[]>();
  for (const path of snapshot.files.keys()) {
    const slash = path.indexOf('/');
    if (slash < 1) continue;
    const name = path.slice(0, slash);
    if (!NAME.test(name)) continue;
    const list = folders.get(name) ?? [];
    list.push(path.slice(slash + 1));
    folders.set(name, list);
  }
  for (const [name, files] of folders) {
    // A skill needs its SKILL.md as text: that is where its name and description are.
    if (!files.includes(MAIN_FILE) || snapshot.files.get(`${name}/${MAIN_FILE}`)!.text === null) folders.delete(name);
    else files.sort(byMainFirst);
  }
  return folders;
}

export function listSkills(snapshot: SkillsSnapshot): SkillsList {
  const skills = [...skillFolders(snapshot)]
    .map(([name, files]) => ({
      name,
      description: frontmatterValue(snapshot.files.get(`${name}/${MAIN_FILE}`)!.text!, 'description') ?? '',
      files,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return { source: snapshot.source, skills };
}

/** One file of a skill. `file` must be one the skill lists, so no path is built from free input. */
export function readSkill(snapshot: SkillsSnapshot, name: string, file: string = MAIN_FILE): SkillFileRead {
  const files = NAME.test(name) ? skillFolders(snapshot).get(name) : undefined;
  if (!files) throw new AppError('not_found', `skill ${name} does not exist; list_skills lists the skills`);
  if (!files.includes(file)) {
    throw new AppError('not_found', `skill ${name} has no file ${file}; its files: ${files.join(', ')}`);
  }
  const f = snapshot.files.get(`${name}/${file}`)!;
  const base = {
    name,
    file,
    commit: snapshot.source.commit,
    uri: skillUri(name, file),
    mimeType: skillMimeType(file, f.text !== null),
    size: f.bytes.length,
  };
  return f.text === null ? base : { ...base, text: f.text };
}

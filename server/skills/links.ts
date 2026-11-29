import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Signed download links for skill files, for agents whose client cannot read MCP resources
 * (`read_skill` on a binary file). The HMAC over skill, file, commit and expiry is the
 * authentication of `GET /api/skill-files`; the key is HMAC-SHA256(BETTER_AUTH_SECRET, 'skill-files').
 */

export const SKILL_LINK_TTL_SECONDS = 5 * 60;

export type SkillFileRef = { name: string; file: string; commit: string };

export type LinkConfig = { baseURL: string; secret: string };

function signature(config: LinkConfig, ref: SkillFileRef, exp: number): string {
  const key = createHmac('sha256', config.secret).update('skill-files').digest();
  return createHmac('sha256', key).update(JSON.stringify([ref.name, ref.file, ref.commit, exp])).digest('base64url');
}

function secretEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function signSkillFileUrl(config: LinkConfig, ref: SkillFileRef, now: Date = new Date()): { url: string; expiresAt: string } {
  const exp = Math.floor(now.getTime() / 1000) + SKILL_LINK_TTL_SECONDS;
  const q = new URLSearchParams({ name: ref.name, file: ref.file, commit: ref.commit, exp: String(exp), sig: signature(config, ref, exp) });
  return { url: `${config.baseURL.replace(/\/+$/, '')}/api/skill-files?${q}`, expiresAt: new Date(exp * 1000).toISOString() };
}

/** The file a link names when its signature holds and it has not expired; null otherwise. */
export function verifySkillFileUrl(config: LinkConfig, query: Record<string, string | undefined>, now: Date = new Date()): SkillFileRef | null {
  const { name, file, commit, exp, sig } = query;
  if (!name || !file || !commit || !exp || !sig || !/^\d{1,12}$/.test(exp)) return null;
  const expSec = Number(exp);
  if (expSec < Math.floor(now.getTime() / 1000)) return null;
  const ref = { name, file, commit };
  return secretEqual(sig, signature(config, ref, expSec)) ? ref : null;
}

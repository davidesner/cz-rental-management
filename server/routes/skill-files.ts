import { Hono } from 'hono';
import { SkillsUnavailable, skillFolders, skillMimeType, type SkillsPort } from '../../core/skills/catalog.js';
import { verifySkillFileUrl, type LinkConfig } from '../skills/links.js';

const fail = (kind: string, message: string) => ({ error: { kind, message } });

/**
 * `GET /api/skill-files`: one skill file behind a signed link from `read_skill` (server/skills/links.ts).
 * No session: the signature is the authentication, so this mounts before the auth middleware.
 * The link pins the commit, so a link made before the skills changed answers 410 and the agent
 * asks `read_skill` again.
 */
export function skillFileRoutes(skills: SkillsPort, config: LinkConfig) {
  return new Hono().get('/skill-files', async (c) => {
    const ref = verifySkillFileUrl(config, c.req.query());
    if (!ref) return c.json(fail('forbidden', 'invalid or expired link'), 403);
    let snapshot;
    try {
      snapshot = await skills.snapshot();
    } catch (e) {
      if (e instanceof SkillsUnavailable) return c.json(fail('unavailable', e.message), 503);
      throw e;
    }
    if (snapshot.source.commit !== ref.commit) {
      return c.json(fail('gone', 'the skills changed since this link was made; call read_skill again'), 410);
    }
    if (!skillFolders(snapshot).get(ref.name)?.includes(ref.file)) return c.json(fail('not_found', 'not found'), 404);
    const f = snapshot.files.get(`${ref.name}/${ref.file}`)!;
    return c.body(f.bytes as Uint8Array<ArrayBuffer>, 200, {
      'content-type': skillMimeType(ref.file, f.text !== null),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
      // Files come from the skills repository: an SVG or HTML must not run as this origin.
      'content-security-policy': "sandbox; default-src 'none'",
    });
  });
}

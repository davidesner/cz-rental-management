import { z } from 'zod';
import { AppError } from '../../core/errors.js';
import { listSkills, MAIN_FILE, readSkill, SkillsUnavailable, type SkillsPort, type SkillsSnapshot } from '../../core/skills/catalog.js';
import type { ToolDefinition } from '../../mcp/tools/sink.js';
import { signSkillFileUrl, type LinkConfig } from '../skills/links.js';

export interface SkillsToolDeps {
  skills: SkillsPort;
  links: LinkConfig;
}

/** The snapshot of the skills, with a failing source as an `unavailable` tool error. */
async function snapshot(port: SkillsPort): Promise<SkillsSnapshot> {
  try {
    return await port.snapshot();
  } catch (e) {
    if (e instanceof SkillsUnavailable) throw new AppError('unavailable', e.message);
    throw e;
  }
}

/**
 * `list_skills` and `read_skill`: the plugin's skills for clients without the
 * MCP skills extension (ChatGPT). Served only on the remote `/mcp` endpoint;
 * the stdio package has the skills beside it in the plugin.
 */
export function skillsTools(deps: SkillsToolDeps): ToolDefinition[] {
  const list: ToolDefinition<z.ZodObject<Record<string, never>>> = {
    name: 'list_skills',
    description: [
      'Lists the procedures (skills) of this app: how to do a task end to end with these tools',
      '(the annual reconciliation from the source documents, a lease or an amendment, setting up the working folder).',
      'Call it before such a task, pick the skill whose description matches, then load it with read_skill and follow it.',
      'Returns { source: { repo, ref, commit }, skills: [{ name, description, files }] }.',
      'Clients with MCP skills support also get them as skill:// resources.',
    ].join(' '),
    parameters: z.object({}),
    execute: async () => JSON.stringify(listSkills(await snapshot(deps.skills)), null, 2),
  };
  const readParams = z.object({
    name: z.string().min(1).max(80).describe('Skill name from list_skills.'),
    file: z.string().min(1).max(200).optional().describe(`A file of the skill as listed in files; default ${MAIN_FILE}.`),
  });
  const read: ToolDefinition<typeof readParams> = {
    name: 'read_skill',
    description: [
      `Returns one file of a skill from list_skills: \`file\` defaults to ${MAIN_FILE};`,
      "other files (scripts, templates) are listed in the skill's `files` and named in its text. Follow the skill as written.",
      'A text file comes as `text`. A binary file (image, PDF) has no text: open its `uri` as an MCP resource,',
      'or download it from `url`, a signed link valid for 5 minutes (`expiresAt`).',
    ].join(' '),
    parameters: readParams,
    execute: async (args) => {
      const r = readSkill(await snapshot(deps.skills), args.name, args.file);
      return JSON.stringify(r.text === undefined ? { ...r, ...signSkillFileUrl(deps.links, r) } : r, null, 2);
    },
  };
  return [list as unknown as ToolDefinition, read as unknown as ToolDefinition];
}

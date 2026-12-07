/** Where the skills are read from (server/skills/github.ts). */
export interface SkillsConfig {
  /** `owner/name` of the GitHub repository. */
  repo: string;
  /** Branch, tag or commit; every environment reads `main` unless `SKILLS_REF` says otherwise. */
  ref: string;
  /** Directory of the repository that holds `<skill>/SKILL.md` folders, no trailing slash. */
  dir: string;
  /** Fine-grained token with read-only Contents on that repository; optional for a public one. */
  token: string | null;
}

/** The plugin's own repository (the marketplace for Claude and ChatGPT) and its skills folder. */
export const DEFAULT_SKILLS_REPO = 'davidesner/cz-rental-management-plugins';
export const DEFAULT_SKILLS_DIR = 'plugins/rental-management/skills';

/**
 * From the environment. `SKILLS_REPO`, `SKILLS_REF` and `SKILLS_DIR` are
 * escape hatches (a fork, a preview of a skills branch); the defaults are what
 * production runs.
 */
export function skillsConfigFromEnv(env: NodeJS.ProcessEnv = process.env): SkillsConfig {
  return {
    repo: env.SKILLS_REPO?.trim() || DEFAULT_SKILLS_REPO,
    ref: env.SKILLS_REF?.trim() || 'main',
    dir: (env.SKILLS_DIR?.trim() || DEFAULT_SKILLS_DIR).replace(/^\/+|\/+$/g, ''),
    token: env.SKILLS_GITHUB_TOKEN?.trim() || null,
  };
}

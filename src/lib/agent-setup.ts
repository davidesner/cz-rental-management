/** The plugin's GitHub repository: the marketplace for Claude and ChatGPT / Codex. */
export const PLUGIN_MARKETPLACE = 'davidesner/cz-rental-management-plugins';
export const PLUGIN_NAME = 'rental-management';
export const PLUGIN_README_URL = `https://github.com/${PLUGIN_MARKETPLACE}/blob/main/plugins/${PLUGIN_NAME}/README.md`;

/** The remote MCP endpoint of this deployment. */
export function mcpUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/mcp`;
}

/**
 * One prompt for any agent: it decides itself whether its client takes the
 * plugin or only the connector, so there is nothing Claude- or Codex-specific
 * here. The connector address is this deployment's own, which also covers a
 * self-hosted instance whose plugin would point elsewhere.
 */
export function agentSetupPrompt(origin: string): string {
  const url = mcpUrl(origin);
  return [
    `Připoj se k mé aplikaci Správa pronájmu přes MCP konektor ${url} (streamable HTTP, OAuth).`,
    '',
    `1. Pokud tvoje aplikace umí pluginy z marketplace na GitHubu, přidej marketplace ${PLUGIN_MARKETPLACE} a nainstaluj plugin ${PLUGIN_NAME}. Konektor z pluginu nastav na adresu výše. Jinak přidej jen konektor.`,
    '2. Přihlášení v prohlížeči dokončím já.',
    '3. Ověř spojení nástrojem me_get a napiš mi e-mail a organizaci, pod kterou jsem přihlášený.',
    '4. Nabídni mi založení pracovní složky podle postupu init.',
  ].join('\n');
}

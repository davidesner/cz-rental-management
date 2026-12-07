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
    'Propoj se prosím s mou aplikací na správu pronájmu (Správa pronájmu, rental-management).',
    '',
    `Adresa konektoru: ${url} (MCP server, streamable HTTP, přihlášení přes OAuth).`,
    '',
    `1. Pokud tvoje aplikace umí instalovat pluginy z marketplace na GitHubu, přidej marketplace ${PLUGIN_MARKETPLACE} a nainstaluj z něj plugin ${PLUGIN_NAME}. Obsahuje konektor i postupy pro roční vyúčtování, smlouvy a založení pracovní složky s dokumenty. Když plugin přinese konektor s jinou adresou, nastav ho na tu výše.`,
    '2. Pokud pluginy neumíš, přidej jen konektor na adrese výše. Postupy pak najdeš přímo v konektoru přes nástroje list_skills a read_skill.',
    '3. Přihlášení dokončím v prohlížeči. Nechtěj po mně do chatu heslo, API token ani žádný kód.',
    '4. Spojení ověř nástrojem me_get a napiš mi, pod jakým e-mailem a v jaké organizaci jsem přihlášený.',
    '5. Nakonec mi nabídni založení pracovní složky s dokumenty podle postupu init.',
    '',
    'Když nějaký krok nemůžeš udělat sám, napiš mi přesně, kde mám co kliknout nebo jaký příkaz spustit.',
  ].join('\n');
}

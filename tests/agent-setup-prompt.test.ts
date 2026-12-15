import { describe, expect, it } from 'vitest';
import { agentSetupPrompt, mcpUrl, PLUGIN_MARKETPLACE } from '../src/lib/agent-setup.js';

describe('agent setup prompt', () => {
  it('points the connector at this deployment, whatever origin it runs on', () => {
    expect(mcpUrl('https://rent.example.test/')).toBe('https://rent.example.test/mcp');
    expect(agentSetupPrompt('https://rent.example.test')).toContain('https://rent.example.test/mcp');
  });

  it('names the plugin marketplace and the tools it relies on, nothing client-specific', () => {
    const p = agentSetupPrompt('http://localhost:5173');
    expect(p).toContain(PLUGIN_MARKETPLACE);
    expect(p).toContain('me_get');
    expect(p).not.toMatch(/claude|codex|chatgpt|\/plugin install|codex plugin/i);
  });
});

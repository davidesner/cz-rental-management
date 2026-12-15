import { ExternalLink } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import { agentSetupPrompt, mcpUrl, PLUGIN_MARKETPLACE, PLUGIN_README_URL } from '@/lib/agent-setup';

function Value({ children }: { children: string }) {
  return <code className="block min-w-0 flex-1 select-all break-all rounded-md border border-line bg-side px-3 py-2 font-mono text-[13px] leading-snug">{children}</code>;
}

export function AgentSetupPage() {
  const origin = window.location.origin;
  const prompt = agentSetupPrompt(origin);
  const url = mcpUrl(origin);

  return (
    <>
      <PageHeader
        title="AI asistent"
        sub="Propoj aplikaci s Claude, ChatGPT nebo jiným agentem. Agent pak za tebe zapisuje platby, počítá roční vyúčtování a připravuje smlouvy."
      />

      <Card>
        <CardHeader className="flex-row items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Nastavení přes agenta</CardTitle>
            <CardDescription>
              Zkopíruj tenhle text a vlož ho agentovi do chatu. Agent sám pozná, jestli jeho aplikace umí plugin, nebo jen konektor, nastaví si ho a pak tě pošle se přihlásit.
            </CardDescription>
          </div>
          <CopyButton text={prompt} label="Kopírovat prompt" className="flex-none" />
        </CardHeader>
        <CardContent>
          <pre className="m-0 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-side px-4 py-3 font-mono text-[13px] leading-relaxed">{prompt}</pre>
        </CardContent>
      </Card>

      <div className="grid gap-5 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Plugin</CardTitle>
            <CardDescription>
              Konektor a postupy pro roční vyúčtování, smlouvy a založení složky s dokumenty v jednom balíčku pro Claude a ChatGPT. Instaluje se z marketplace na GitHubu:
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Value>{PLUGIN_MARKETPLACE}</Value>
              <CopyButton text={PLUGIN_MARKETPLACE} />
            </div>
            <a href={PLUGIN_README_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline">
              Návod k instalaci pluginu
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
            </a>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Konektor (MCP)</CardTitle>
            <CardDescription>
              Pro agenta bez podpory pluginů, nebo když chceš jen konektor. Přihlašuješ se svým účtem v prohlížeči, žádný token se nekopíruje.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <Value>{url}</Value>
              <CopyButton text={url} />
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

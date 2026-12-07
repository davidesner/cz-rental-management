import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button, type ButtonProps } from './button';

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // No clipboard API (insecure origin) or permission denied: select-and-copy fallback.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

/** Copies `text`; the label turns into a confirmation for two seconds. */
export function CopyButton({ text, label = 'Kopírovat', copiedLabel = 'Zkopírováno', ...props }: { text: string; label?: string; copiedLabel?: string } & Omit<ButtonProps, 'onClick'>) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <Button size="sm" variant="outline" {...props} onClick={async () => setState((await writeClipboard(text)) ? 'copied' : 'failed')}>
      {state === 'copied' ? <Check className="h-3.5 w-3.5" strokeWidth={2.2} /> : <Copy className="h-3.5 w-3.5" strokeWidth={2} />}
      <span aria-live="polite">{state === 'copied' ? copiedLabel : state === 'failed' ? 'Zkopíruj ručně' : label}</span>
    </Button>
  );
}

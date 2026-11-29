'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';

export function CopyReference({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch { /* clipboard blocked (insecure page or denied): the reference stays on screen to read out */ }
  }
  return (
    <IconButton label={copied ? 'Copied' : 'Copy reference'} onClick={copy} tone={copied ? 'success' : 'default'}>
      {copied ? <Check /> : <Copy />}
    </IconButton>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { Bot, Building2 } from 'lucide-react';
import { api } from '@/lib/api';
import { brandInitials } from '@/lib/color';
import type { Studio } from '@/lib/types';
import { StudioAIAccessToggle } from '../studios/StudioAIAccessToggle';

interface ListResp {
  studios: Studio[];
}

// Per-studio AI-replies master switch, moved here from the Studios list
// card (which just shows the current on/off state as a read-only badge
// now) — this is its one home instead of a control duplicated on every card.
export function AIAccessManager() {
  const [studios, setStudios] = useState<Studio[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ListResp>('/api/v1/admin/studios')
      .then((res) => setStudios(res.studios))
      .catch(() => setError('Could not load studios.'));
  }, []);

  return (
    <div className="rounded-3xl border border-[var(--border-default)] bg-[var(--bg-card)] p-6 [.glass_&]:border-white/10 [.glass_&]:bg-[var(--glass-fill)] [.glass_&]:backdrop-blur-xl">
      <div className="mb-6 flex items-center gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: 'var(--accent-soft, rgba(124,58,237,0.12))' }}>
          <Bot className="h-5 w-5" style={{ color: 'var(--accent, #7c3aed)' }} />
        </div>
        <div>
          <h2 className="text-lg font-bold text-[var(--text-primary)]">AI Replies per Studio</h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Master switch for whether a studio's conversations get AI replies at all.
          </p>
        </div>
      </div>

      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      {studios === null && !error ? (
        <p className="text-sm text-[var(--text-secondary)]">Loading…</p>
      ) : studios && studios.length === 0 ? (
        <p className="text-sm text-[var(--text-secondary)]">No studios yet.</p>
      ) : (
        <div className="divide-y divide-[var(--border-default)]">
          {studios?.map((s) => (
            <div key={s.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <div
                className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg text-xs font-black text-white"
                style={{ background: s.brandColor }}
              >
                {s.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={s.logoUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                  brandInitials(s.name)
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-[var(--text-primary)]">{s.name}</div>
                <div className="flex items-center gap-1 truncate font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Building2 className="h-3 w-3" /> /{s.slug}
                </div>
              </div>
              <StudioAIAccessToggle studioId={s.id} initialEnabled={s.aiAccessEnabled !== false} studioName={s.name} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

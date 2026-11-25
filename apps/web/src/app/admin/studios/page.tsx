import Link from 'next/link';
import {
  Building2, Plus, Megaphone,
  Users, Activity, CheckCircle2, Bot
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { brandInitials } from '@/lib/color';
import { requireSession, serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import { Pagination } from '@/components/ui/Pagination';
import { HeaderActions } from '@/components/HeaderActions';
import { StudioFilters } from './StudioFilters';
import { StudioStatusToggle } from './StudioStatusToggle';

interface ListResp {
  studios: Studio[];
}

interface SearchParams {
  page?: string;
  search?: string;
  status?: string;
  aiReplies?: string;
}

export default async function StudiosListPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const PAGE_SIZE = 9;
  const offset = (page - 1) * PAGE_SIZE;

  const me = await requireSession();
  const { studios } = await serverFetch<ListResp>('/api/v1/admin/studios');

  const displayName = me.username || me.email.split('@')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  // Filter studios
  let filtered = studios;
  if (sp.search) {
    const sLower = sp.search.toLowerCase();
    filtered = filtered.filter(s =>
      s.name.toLowerCase().includes(sLower) ||
      s.slug.toLowerCase().includes(sLower) ||
      (s.contactEmail && s.contactEmail.toLowerCase().includes(sLower))
    );
  }
  if (sp.status) {
    const active = sp.status === 'active';
    filtered = filtered.filter(s => s.active === active);
  }
  if (sp.aiReplies) {
    const wantsOn = sp.aiReplies === 'on';
    filtered = filtered.filter(s => (s.aiAccessEnabled !== false) === wantsOn);
  }

  const paginatedStudios = filtered.slice(offset, offset + PAGE_SIZE);

  const totalCampaigns = studios.reduce((sum, s) => sum + (s.campaignCount ?? 0), 0);
  const totalLeads     = studios.reduce((sum, s) => sum + (s.leadCount ?? 0), 0);
  const activeCount    = studios.filter((s) => s.active).length;
  const inactiveCount  = studios.length - activeCount;

  return (
    <div className="space-y-8 pb-12">

      {/* The title now shows in the top bar's own row (same row as the
          profile menu, on the right) — see Topbar in AppShell.tsx, which
          maps this route to the Building2 icon + "Studios" label. This
          button portals into that row's actions slot instead of a second,
          duplicate header block here. */}
      <HeaderActions>
        <StudioFilters status={sp.status} aiReplies={sp.aiReplies} />
        <Link href="/admin/studios/new">
          <Button
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            className="rounded-full px-4 shadow-md"
            style={{ boxShadow: '0 6px 16px -6px var(--accent-soft, rgba(124,58,237,0.4))' }}
            suppressHydrationWarning
          >
            Add Studio
          </Button>
        </Link>
      </HeaderActions>

      {/* Attio's own Home page leads with a personal greeting above
          everything else, not straight into stat tiles — this mirrors
          that instead of starting cold with numbers. */}
      <h2 className="-mb-2 text-lg font-semibold capitalize text-[var(--text-primary)]">
        {greeting}, {displayName}
      </h2>

      {studios.length === 0 ? (
        <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] [.glass_&]:border-white/10 [.glass_&]:bg-[var(--glass-fill)] [.glass_&]:backdrop-blur-2xl">
          <EmptyState
            icon={<Building2 className="h-8 w-8" />}
            title="No studios yet"
            description="Create the first studio to onboard a vendor onto the platform."
            action={
              <Link href="/admin/studios/new">
                <Button leftIcon={<Plus className="h-4 w-4" />}>Create studio</Button>
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {/* ── Summary stat cards ─────────────── */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <SummaryCard
              label="Total Studios"
              value={studios.length}
              icon={<Building2 className="h-4 w-4" />}
              color="violet"
              hint={`${activeCount} active`}
            />
            <SummaryCard
              label="Active Studios"
              value={activeCount}
              icon={<CheckCircle2 className="h-4 w-4" />}
              color="emerald"
              hint={inactiveCount > 0 ? `${inactiveCount} inactive` : 'All online'}
            />
            <SummaryCard
              label="Campaigns"
              value={totalCampaigns}
              icon={<Megaphone className="h-4 w-4" />}
              color="sky"
              hint="Across all studios"
            />
            <SummaryCard
              label="Total Leads"
              value={totalLeads}
              icon={<Users className="h-4 w-4" />}
              color="amber"
              hint="All-time submissions"
            />
          </div>

          {/* ── Studio cards grid ─────────────── */}
          {filtered.length === 0 ? (
            <div className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] p-8 [.glass_&]:border-white/10 [.glass_&]:bg-[var(--glass-fill)] [.glass_&]:backdrop-blur-2xl">
              <EmptyState
                icon={<Building2 className="h-8 w-8 text-zinc-400" />}
                title="No studios match your search"
                description="Try clearing the status or AI-replies filter to see all studios."
              />
            </div>
          ) : (
            <>
              {/* flex-wrap instead of a fixed grid — with few studios a
                  grid reserves empty equal-width cells next to them (looked
                  like a big dead gap with just 1 studio); cards now just
                  flow left-to-right at a bounded width and leave ordinary
                  trailing whitespace instead. */}
              <div className="flex flex-wrap gap-5">
                {paginatedStudios.map((s, idx) => (
                  <div key={s.id} className="w-full md:w-[calc(50%-10px)] xl:w-[calc(33.333%-14px)]">
                    <StudioCard studio={s} idx={idx} />
                  </div>
                ))}
              </div>

              {/* Pagination */}
              <Pagination total={filtered.length} pageSize={PAGE_SIZE} page={page} />
            </>
          )}
        </>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────
// Summary stat card
// ─────────────────────────────────────────────────────

type CardColor = 'violet' | 'emerald' | 'sky' | 'amber';

// One neutral slate treatment for every card, regardless of the `color`
// prop callers still pass — pinned to Attio's own restrained chrome, where
// stat-card icons stay grayscale and color is reserved for primary actions.
const colorClasses: Record<CardColor, { iconBg: string; iconText: string }> = {
  violet: { iconBg: 'bg-slate-100 dark:bg-white/10', iconText: 'text-slate-500 dark:text-slate-400' },
  emerald: { iconBg: 'bg-slate-100 dark:bg-white/10', iconText: 'text-slate-500 dark:text-slate-400' },
  sky: { iconBg: 'bg-slate-100 dark:bg-white/10', iconText: 'text-slate-500 dark:text-slate-400' },
  amber: { iconBg: 'bg-slate-100 dark:bg-white/10', iconText: 'text-slate-500 dark:text-slate-400' },
};

function SummaryCard({
  label, value, icon, color, hint,
}: {
  label: string; value: number; icon: React.ReactNode; color: CardColor; hint?: string;
}) {
  const c = colorClasses[color];
  return (
    // Compact Attio-style stat tile: 8px radius (their measured button/
    // input radius, not the 16-24px "card" radius — these are small info
    // tiles, not containers), tighter padding, icon+label sharing the top
    // row instead of a large icon badge floated beside an oversized number.
    <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-card)] p-4 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.02),0_0_0_1px_rgba(28,40,64,0.04),0_4px_8px_-4px_rgba(28,40,64,0.08),0_4px_12px_-2px_rgba(24,41,75,0.08)] dark:shadow-[inset_0_0_0_1px_rgba(255,255,255,0.09),0_0_0_1px_rgba(0,0,0,0.3),0_4px_8px_-4px_rgba(0,0,0,0.3),0_4px_12px_-2px_rgba(0,0,0,0.35)] [.glass_&]:border-white/10 [.glass_&]:bg-[var(--glass-fill)] [.glass_&]:backdrop-blur-2xl">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--text-secondary)]">
          {label}
        </div>
        <div className={`grid h-7 w-7 shrink-0 place-items-center rounded-md ${c.iconBg} ${c.iconText}`}>
          {icon}
        </div>
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <div className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          {value}
        </div>
        {hint && (
          <div className="truncate text-[11px] font-medium text-[var(--text-secondary)]">
            {hint}
          </div>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────
// Studio card
// ─────────────────────────────────────────────────────
// Studio card — non-navigable, super-admin management only
// ─────────────────────────────────────────────────────

function StudioCard({ studio: s, idx }: { studio: Studio; idx: number }) {
  const isDisabled = !s.managedBy1Hero;

  const cardDiv = (
    <div
      className={`relative h-full overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] transition-all [.glass_&]:border-white/10 [.glass_&]:bg-[var(--glass-fill)] [.glass_&]:backdrop-blur-2xl ${
        isDisabled
          ? 'opacity-50 cursor-not-allowed'
          : 'cursor-pointer hover:-translate-y-0.5 hover:shadow-md'
      }`}
    >
      <div className="relative h-24 w-full overflow-hidden bg-slate-100 dark:bg-white/5">
        <div className="absolute right-4 top-4 flex items-center gap-2 pointer-events-auto">
          <StudioStatusToggle studioId={s.id} initialActive={s.active} studioName={s.name} />
        </div>
      </div>

      <div className="relative px-5 pb-5 pointer-events-none">
        <div className="-mt-7 mb-3 flex items-end justify-between">
          <div className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[16px] bg-slate-900 text-lg font-bold text-white shadow-lg ring-4 ring-[var(--bg-card)]">
            {s.logoUrl ? <img src={s.logoUrl} alt="" className="h-full w-full object-cover" /> : brandInitials(s.name)}
          </div>
          <div className="grid h-9 w-9 place-items-center rounded-2xl bg-slate-100 dark:bg-white/10">
            <Building2 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </div>
        </div>

        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-[var(--text-primary)]">{s.name}</h3>
          <div className="mt-0.5 flex items-center gap-1 font-mono text-[10px] font-medium text-[var(--text-secondary)]"><Building2 className="h-3 w-3" /> /{s.slug}</div>
          <p className="mt-1 text-[11px] font-medium leading-relaxed text-[var(--text-secondary)] truncate">{s.contactEmail ?? 'No contact email set'}</p>
        </div>

        <div className="my-4 h-px bg-[var(--border-default)]" />

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 flex-1">
            <div className="grid h-8 w-8 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400"><Megaphone className="h-3.5 w-3.5" /></div>
            <div><div className="text-sm font-semibold text-[var(--text-primary)] leading-none">{s.campaignCount ?? 0}</div><div className="text-[10px] font-medium text-[var(--text-secondary)] mt-0.5">Campaigns</div></div>
          </div>
          <div className="h-8 w-px bg-[var(--border-default)]" />
          <div className="flex items-center gap-2 flex-1">
            <div className="grid h-8 w-8 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400"><Users className="h-3.5 w-3.5" /></div>
            <div><div className="text-sm font-semibold text-[var(--text-primary)] leading-none">{s.leadCount ?? 0}</div><div className="text-[10px] font-medium text-[var(--text-secondary)] mt-0.5">Leads</div></div>
          </div>
          <div className="h-8 w-px bg-[var(--border-default)]" />
          <div className="flex items-center gap-2 flex-1">
            <div className="grid h-8 w-8 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-400"><Activity className="h-3.5 w-3.5" /></div>
            <div><div className="text-[10px] font-medium text-[var(--text-secondary)] mt-0.5">Status</div><div className="text-[10px] font-semibold mt-0.5" style={{ color: s.active ? '#10b981' : '#94a3b8' }}>{s.active ? 'Live' : 'Paused'}</div></div>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-secondary)]">
            <Bot className="h-3 w-3" />
            <span>
              AI replies {s.aiAccessEnabled !== false ? 'on' : 'off'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  return isDisabled ? cardDiv : <Link href={`/admin/studios/${s.id}`} className="block h-full">{cardDiv}</Link>;
}


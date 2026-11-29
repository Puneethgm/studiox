'use client';

// "The switchboard": CRM adapter cards on the left, businesses on the right, one SVG layer of cables between them
// (d3-shape linkHorizontal). Two modes:
//   individual  (8 or fewer active businesses; 4 or fewer at 1024–1279px): one chip and one cable per business;
//   grouped     (more): one group node per CRM, ONE cable per CRM (thickness on a log scale, count on its middle),
//               and a dashed "Not connected" node. Clicking a node or cable opens the "Businesses on {CRM}" sheet.
// Below 1024px it is a plain list (each CRM with its businesses underneath) and nothing is drawn.

import { linkHorizontal } from 'd3-shape';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import type { Studio } from '@/lib/types';
import { Panel } from '../llm-monitoring/ui';
import { ConnectionsSheet, type SheetTarget } from './ConnectionsSheet';
import { cableWidth, fmt, plural, readiness } from './crm-data';
import { opsOf, useCrm, useSummary } from './store';
import { InitialsTile, Meter, StatusPill, focusConnectCard } from './ui-bits';
import type { CrmProvider } from './types';

const DOTS = '[background-image:radial-gradient(rgba(3,3,2,.09)_1px,transparent_1px)] [background-size:16px_16px]';

type Hover = { kind: 'crm' | 'biz'; id: string } | null;

/** How many businesses the map can draw one by one: 8 from 1280px, 4 at 1024–1279px (the list below 1024px takes 8). */
function useIndividualLimit() {
  const [n, setN] = useState(8);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px) and (max-width: 1279px)');
    const sync = () => setN(mq.matches ? 4 : 8);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return n;
}

const hostOf = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');
const bizLabel = (n: number | undefined) => (n === undefined ? '— businesses' : plural(n, 'business', 'businesses').replace(/^\d+/, fmt(n)));

export function Switchboard({ selectedId, onSelect }: { selectedId: string | null; onSelect: (id: string) => void }) {
  const { providers, studios, conns, studioId, api } = useCrm();
  const sum = useSummary();
  const limit = useIndividualLimit();
  const individual = studios.length <= limit;
  const [hover, setHover] = useState<Hover>(null);
  const [sheet, setSheet] = useState<SheetTarget | null>(null);

  const providerIds = useMemo(() => new Set(providers.map((p) => p.id)), [providers]);
  const connectedTo = (s: Studio) => {
    const c = conns[s.id];
    return c?.kind === 'connected' && providerIds.has(c.crmProviderId) ? c.crmProviderId : null;
  };
  // Individual mode: connected businesses first (they carry the cables), then the rest in their own order.
  const ordered = useMemo(() => [...studios].sort((a, b) => Number(!!connectedTo(b)) - Number(!!connectedTo(a))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- connectedTo is derived from conns/providerIds
    [studios, conns, providerIds]);

  const connectedTotal = sum.counts ? Object.values(sum.counts).reduce((a, b) => a + b, 0) : null;
  const groups = providers.filter((p) => (sum.counts?.[p.id] ?? 0) > 0);

  const pickBusiness = (id: string) => { api.pickStudio(id); focusConnectCard(); };

  // ── cables ──
  const wrap = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const targets = useRef(new Map<string, HTMLElement>());
  type Cable = { key: string; crm: string; biz?: string; d: string; x: number; y: number; mx: number; my: number; w: number; n?: number };
  const [cables, setCables] = useState<Cable[]>([]);
  const links = individual
    ? ordered.flatMap((s) => { const c = connectedTo(s); return c ? [{ crm: c, target: `biz:${s.id}`, biz: s.id, n: undefined as number | undefined }] : []; })
    : groups.map((p) => ({ crm: p.id, target: `grp:${p.id}`, biz: undefined, n: sum.counts![p.id]! }));
  const linkKey = links.map((l) => `${l.crm}>${l.target}:${l.n ?? ''}`).join('|');

  const measure = useCallback(() => {
    const w = wrap.current;
    if (!w || w.offsetParent === null) return; // hidden below 1024px
    const o = w.getBoundingClientRect();
    const draw = linkHorizontal();
    const next = links.flatMap((l): Cable[] => {
      const a = cards.current.get(l.crm)?.getBoundingClientRect();
      const b = targets.current.get(l.target)?.getBoundingClientRect();
      if (!a || !b) return [];
      // From the card's right-middle to the plug socket just left of the chip or node.
      const s: [number, number] = [a.right - o.left, a.top + a.height / 2 - o.top];
      const t: [number, number] = [b.left - 10 - o.left, b.top + b.height / 2 - o.top];
      return [{ key: `${l.crm}>${l.target}`, crm: l.crm, biz: l.biz, d: draw({ source: s, target: t }) ?? '', x: t[0], y: t[1], mx: (s[0] + t[0]) / 2, my: (s[1] + t[1]) / 2, w: l.n ? cableWidth(l.n) : 1.5, n: l.n }];
    });
    setCables((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `linkKey` stands in for `links`
  }, [linkKey]);

  useLayoutEffect(() => {
    measure();
    const w = wrap.current;
    if (!w) return;
    const ro = new ResizeObserver(measure);
    ro.observe(w);
    cards.current.forEach((el) => ro.observe(el));
    targets.current.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [measure, individual, ordered.length, groups.length, providers.length]);

  const reg = (m: typeof cards) => (id: string) => (el: HTMLElement | null) => { if (el) m.current.set(id, el); else m.current.delete(id); };
  const regCard = reg(cards), regTarget = reg(targets);

  const lit = (c: { crm: string; biz?: string }) => (!hover ? 0.55 : (hover.kind === 'crm' ? hover.id === c.crm : hover.id === c.biz) ? 1 : 0.2);
  const hoverProps = (h: NonNullable<Hover>) => ({
    onMouseEnter: () => setHover(h), onMouseLeave: () => setHover(null),
    onFocus: () => setHover(h), onBlur: () => setHover(null),
  });
  const crmName = (id: string) => providers.find((p) => p.id === id)?.name ?? 'this CRM';

  const headline = providers.length === 0
    ? <>No CRMs <em className="text-site-pulse">yet.</em></>
    : <>{plural(providers.length, 'CRM')}, {connectedTotal === null || sum.pending ? '—' : fmt(connectedTotal)} {connectedTotal === 1 ? 'business' : 'businesses'} <em className="text-site-pulse">connected.</em></>;

  return (
    <Panel aria-label="Switchboard" className={cn('overflow-hidden p-5 sm:p-6', DOTS)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <h2 className="font-display text-[28px] font-normal leading-[1.15] tracking-[-0.02em] text-site-ink2 sm:text-[30px] min-[1440px]:text-[36px]">{headline}</h2>
        <p className="pt-1.5 text-[13px] leading-4 text-site-ink/60">Click a CRM or a business to see its details</p>
      </div>
      {sum.counts === null && <p className="mt-1 text-[13px] leading-4 text-site-ink/60">Counts need the connections endpoint</p>}

      {/* Screen readers get the connections as a list; the drawing is decoration. */}
      <ul className="sr-only">
        {individual
          ? ordered.map((s) => { const id = connectedTo(s); return <li key={s.id}>{id ? `${s.name} → ${crmName(id)}` : `${s.name}: not connected`}</li>; })
          : <>
              {providers.map((p) => <li key={p.id}>{p.name}: {bizLabel(sum.counts?.[p.id])}</li>)}
              <li>Not connected: {sum.unconnected === null ? 'unknown' : bizLabel(sum.unconnected)}</li>
            </>}
      </ul>

      {/* Map: 1024px and up */}
      <div ref={wrap} className="relative mt-7 hidden lg:block">
        {/* The drawing is decoration (the list above says the same in words); the cards, chips and nodes stay real buttons. */}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full overflow-visible">
          {cables.map((c) => (
            <g key={c.key} className="transition-opacity duration-150 motion-reduce:transition-none" style={{ opacity: lit(c) }}>
              <path d={c.d} pathLength={1} fill="none" strokeWidth={c.w} className="crm-cable stroke-site-ink2" />
              <circle cx={c.x} cy={c.y} r={Math.max(3, c.w / 2 + 1.5)} className="fill-site-ink2" />
              {c.n !== undefined && (
                // A wider invisible stroke makes the whole cable clickable in grouped mode.
                <path d={c.d} fill="none" stroke="transparent" strokeWidth={16} className="cursor-pointer" style={{ pointerEvents: 'stroke' }} onClick={() => setSheet({ kind: 'crm', id: c.crm })} onMouseEnter={() => setHover({ kind: 'crm', id: c.crm })} onMouseLeave={() => setHover(null)} />
              )}
            </g>
          ))}
        </svg>
        {/* Grouped mode: the count sits on the middle of each cable, as a small white pill. */}
        {cables.filter((c) => c.n !== undefined).map((c) => (
          <button
            key={`pill-${c.key}`} type="button" onClick={() => setSheet({ kind: 'crm', id: c.crm })} {...hoverProps({ kind: 'crm', id: c.crm })}
            aria-label={`View the ${fmt(c.n!)} businesses on ${crmName(c.crm)}`} style={{ left: c.mx, top: c.my }}
            className="absolute z-[2] grid h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white px-2 text-[13px] font-medium leading-none text-site-ink2 shadow-[0_1px_2px_rgba(0,0,0,.08)] ring-1 ring-site-ink/15 transition-shadow hover:ring-site-ink/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/40"
          >
            {fmt(c.n!)}
          </button>
        ))}
        <div className="grid grid-cols-[minmax(0,1fr)_56px_196px] items-center min-[1280px]:grid-cols-[minmax(0,540px)_minmax(120px,1fr)_300px]">
          <div className="relative z-[1] space-y-4">
            {providers.map((p) => (
              <AdapterCard key={p.id} p={p} count={sum.counts?.[p.id]} selected={p.id === selectedId} onSelect={() => onSelect(p.id)} innerRef={regCard(p.id)} {...hoverProps({ kind: 'crm', id: p.id })} />
            ))}
            {providers.length === 0 && <p className="rounded-[16px] border border-dashed border-site-ink/20 px-5 py-6 text-[15px] text-site-ink/60">Add a CRM to start connecting businesses.</p>}
          </div>
          <div />
          <div className="relative z-[1] space-y-2.5">
            {individual ? ordered.map((s) => {
              const crm = connectedTo(s);
              return (
                <BusinessChip
                  key={s.id} s={s} selected={s.id === studioId} onSelect={() => pickBusiness(s.id)} innerRef={regTarget(`biz:${s.id}`)}
                  state={crm ? 'connected' : conns[s.id]?.kind === 'failed' ? 'failed' : conns[s.id]?.kind === 'loading' || !conns[s.id] ? 'loading' : 'none'}
                  onRetry={() => api.retryConnection(s.id)}
                  {...hoverProps({ kind: 'biz', id: s.id })}
                />
              );
            }) : sum.counts === null ? (
              <p className="rounded-[16px] border border-dashed border-site-ink/20 px-4 py-4 text-[14px] leading-5 text-site-ink/60">{fmt(studios.length)} active businesses. Counts need the connections endpoint.</p>
            ) : (
              <>
                {groups.map((p) => (
                  <GroupNode key={p.id} p={p} count={sum.counts![p.id]!} sample={sum.sample[p.id] ?? []} innerRef={regTarget(`grp:${p.id}`)} onOpen={() => setSheet({ kind: 'crm', id: p.id })} {...hoverProps({ kind: 'crm', id: p.id })} />
                ))}
                {(sum.unconnected ?? 0) > 0 && <UnconnectedNode n={sum.unconnected!} onOpen={() => setSheet({ kind: 'none' })} />}
              </>
            )}
          </div>
        </div>
      </div>

      {/* List: below 1024px, no cables */}
      <div className="mt-6 space-y-5 lg:hidden">
        {providers.map((p) => {
          const mine = individual ? ordered.filter((s) => connectedTo(s) === p.id) : [];
          const n = sum.counts?.[p.id];
          return (
            <div key={p.id} className="space-y-2.5">
              <AdapterCard p={p} count={n} selected={p.id === selectedId} onSelect={() => onSelect(p.id)} />
              {mine.length > 0 && (
                <div className="flex flex-wrap gap-2 pl-3">
                  {mine.map((s) => <BusinessChip key={s.id} s={s} state="connected" selected={s.id === studioId} onSelect={() => pickBusiness(s.id)} compact />)}
                </div>
              )}
              {!individual && !!n && <button type="button" onClick={() => setSheet({ kind: 'crm', id: p.id })} className="ml-3 rounded text-[14px] font-medium text-site-ink2 underline underline-offset-2">View {bizLabel(n)}</button>}
            </div>
          );
        })}
        {individual && ordered.some((s) => !connectedTo(s)) && (
          <div>
            <p className="mb-2 text-[13px] text-site-ink/60">Not connected</p>
            <div className="flex flex-wrap gap-2">
              {ordered.filter((s) => !connectedTo(s)).map((s) => <BusinessChip key={s.id} s={s} state="none" selected={s.id === studioId} onSelect={() => pickBusiness(s.id)} compact />)}
            </div>
          </div>
        )}
        {!individual && (sum.unconnected ?? 0) > 0 && (
          <button type="button" onClick={() => setSheet({ kind: 'none' })} className="rounded text-[14px] font-medium text-site-ink2 underline underline-offset-2">Not connected · {fmt(sum.unconnected!)}</button>
        )}
      </div>

      <ConnectionsSheet target={sheet} onClose={() => setSheet(null)} />
    </Panel>
  );
}

interface HoverHandlers { onMouseEnter?: () => void; onMouseLeave?: () => void; onFocus?: () => void; onBlur?: () => void }

function AdapterCard({ p, count, selected, onSelect, innerRef, ...h }: { p: CrmProvider; count?: number; selected: boolean; onSelect: () => void; innerRef?: (el: HTMLElement | null) => void } & HoverHandlers) {
  const { ops } = useCrm();
  const entry = ops[p.id];
  const r = readiness(opsOf(entry));
  const sub = p.description || (p.baseUrl ? hostOf(p.baseUrl) : 'No description');
  const subIsUrl = !p.description && !!p.baseUrl;
  return (
    <button
      ref={innerRef as React.Ref<HTMLButtonElement>}
      type="button" onClick={onSelect} aria-pressed={selected} {...h}
      className={cn(
        'flex min-h-[72px] w-full items-center gap-3 rounded-[16px] bg-white px-3.5 py-3 text-left transition-[border-color,box-shadow] duration-150 min-[1280px]:gap-3.5 min-[1280px]:px-4',
        'border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/25 focus-visible:ring-offset-2',
        p.status === 'draft' ? 'border-dashed border-site-ink/30' : 'border-site-ink/10',
        selected ? 'border-solid border-site-ink2 shadow-[0_0_0_.5px_#030302]' : 'hover:border-site-ink/30',
      )}
    >
      <InitialsTile name={p.name} className="h-11 w-11 text-[15px]" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-medium leading-5 text-site-ink2">{p.name}</span>
        <span className={cn('mt-0.5 block truncate text-[14px] leading-[18px] text-site-ink/60', subIsUrl && 'font-mono text-[13px]')}>{sub}</span>
      </span>
      <StatusPill status={p.status} />
      <span className="flex w-[104px] shrink-0 flex-col gap-1 min-[1280px]:w-[116px]">
        {entry === undefined ? <span className="h-2 animate-pulse rounded-full bg-site-ink/[.08]" /> : <Meter states={r.states} className="[&>span]:w-full [&>span]:min-w-0" />}
        <span className="text-[13px] leading-4 text-site-ink/60">{entry === 'failed' ? 'Couldn’t load' : `${r.found} of ${r.total}`}</span>
        <span className="truncate text-[13px] leading-4 text-site-ink/60">{bizLabel(count)}</span>
      </span>
    </button>
  );
}

function BusinessChip({ s, state, selected, onSelect, innerRef, onRetry, compact, ...h }: {
  s: Studio; state: 'connected' | 'none' | 'loading' | 'failed'; selected: boolean; onSelect: () => void;
  innerRef?: (el: HTMLElement | null) => void; onRetry?: () => void; compact?: boolean;
} & HoverHandlers) {
  const label = state === 'none' ? 'Not connected' : state === 'loading' ? 'Checking…' : state === 'failed' ? 'Couldn’t check' : '';
  return (
    <div className={cn('relative', compact ? 'max-w-full' : 'w-full')}>
      {/* Unconnected: a short dotted stub ending in an open ring plug, to the left of the chip. */}
      {!compact && state !== 'connected' && (
        <span className="absolute right-full top-1/2 mr-1.5 flex -translate-y-1/2 items-center gap-1.5">
          <span aria-hidden="true" className={cn('hidden whitespace-nowrap text-[13px] leading-4 text-site-ink/60 min-[1280px]:inline', state === 'loading' && 'animate-pulse')}>{label}</span>
          {state === 'failed' && onRetry && <button type="button" onClick={onRetry} className="hidden rounded text-[13px] leading-4 text-site-ink2 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/25 min-[1280px]:inline">Retry</button>}
          <span aria-hidden="true" className="w-6 border-t-[1.5px] border-dotted border-site-ink/35 min-[1280px]:w-10" />
          <span aria-hidden="true" className="h-[7px] w-[7px] rounded-full border-[1.5px] border-site-ink/60 bg-white" />
        </span>
      )}
      <button
        ref={innerRef as React.Ref<HTMLButtonElement>}
        type="button" onClick={onSelect} aria-pressed={selected} {...h}
        title={state === 'failed' ? 'Couldn’t check this business’s connection' : undefined}
        className={cn(
          'flex w-full items-center gap-2.5 rounded-full bg-white p-1 pr-4 text-left text-[15px] font-medium text-site-ink2 ring-1 transition-[box-shadow] duration-150 min-[1280px]:gap-3 min-[1280px]:text-[15px]',
          'shadow-[0_1px_2px_rgba(0,0,0,.05)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30',
          selected ? 'ring-[1.5px] ring-site-ink2' : 'ring-site-ink/[0.08] hover:ring-site-ink/25',
          compact && 'w-auto max-w-full',
        )}
      >
        <InitialsTile name={s.name} className="h-8 w-8 rounded-full text-[13px] min-[1280px]:h-[34px] min-[1280px]:w-[34px]" />
        <span className="min-w-0 flex-1 truncate">{s.name}</span>
      </button>
      {compact && state === 'failed' && onRetry && <button type="button" onClick={onRetry} className="ml-2 text-[13px] underline">Retry</button>}
    </div>
  );
}

/** Grouped mode: one node for all the businesses on a CRM. Overlapping initials, then "+96". */
function GroupNode({ p, count, sample, innerRef, onOpen, ...h }: { p: CrmProvider; count: number; sample: { id: string; name: string }[]; innerRef: (el: HTMLElement | null) => void; onOpen: () => void } & HoverHandlers) {
  const stack = (n: number) => (
    <span aria-hidden="true" className="flex items-center">
      {sample.slice(0, n).map((s, i) => <InitialsTile key={s.id} name={s.name} className={cn('h-7 w-7 rounded-full text-[12px] ring-2 ring-white', i > 0 && '-ml-1.5')} />)}
      {count > n && <span className="-ml-1.5 grid h-7 min-w-7 place-items-center rounded-full bg-site-sand px-1.5 text-[12px] font-medium text-site-ink2 ring-2 ring-white">+{fmt(count - Math.min(n, sample.length))}</span>}
    </span>
  );
  return (
    <button
      ref={innerRef as React.Ref<HTMLButtonElement>} type="button" onClick={onOpen} {...h}
      aria-label={`${bizLabel(count)} on ${p.name}: see the list`}
      className="flex min-h-[60px] w-full items-center gap-3 rounded-[18px] bg-white px-3 py-2 text-left ring-1 ring-site-ink/[0.08] shadow-[0_1px_2px_rgba(0,0,0,.05)] transition-shadow hover:ring-site-ink/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30"
    >
      <span className="hidden min-[1280px]:block">{stack(4)}</span>
      <span className="min-[1280px]:hidden">{stack(1)}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-medium leading-5 text-site-ink2 min-[1280px]:text-[15px]">{bizLabel(count)}</span>
        <span className="block truncate text-[13px] leading-4 text-site-ink/60">on {p.name}</span>
      </span>
    </button>
  );
}

/** Grouped mode: everyone who isn't connected, as a dashed node with an open plug and no cable. */
function UnconnectedNode({ n, onOpen }: { n: number; onOpen: () => void }) {
  return (
    <div className="relative">
      <span aria-hidden="true" className="absolute right-full top-1/2 mr-1.5 flex -translate-y-1/2 items-center gap-1.5">
        <span className="w-6 border-t-[1.5px] border-dotted border-site-ink/35 min-[1280px]:w-10" />
        <span className="h-[7px] w-[7px] rounded-full border-[1.5px] border-site-ink/60 bg-white" />
      </span>
      <button type="button" onClick={onOpen} aria-label={`${bizLabel(n)} not connected: see the list`}
        className="flex min-h-[52px] w-full items-center rounded-[18px] border border-dashed border-site-ink/30 bg-white/60 px-4 py-2 text-left text-[15px] font-medium text-site-ink2 transition-colors hover:border-site-ink/50 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-site-ink/30 min-[1280px]:text-[15px]">
        <span className="truncate">Not connected · {fmt(n)}</span>
      </button>
    </div>
  );
}

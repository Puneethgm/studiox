'use client';

// The Pipeline's controls in the glass top bar: the lead search (in the middle on wide screens, behind a button below 1280px),
// Cold conversations, and Add lead. The search is kept in ?search=, 350 ms after the typing stops.
import * as Popover from '@radix-ui/react-popover';
import { Plus, Search, Snowflake, X } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { HeaderActions, HeaderActionsFill } from '@/components/HeaderActions';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';

function SearchBox({ text, onText, className, autoFocus }: { text: string; onText: (v: string) => void; className?: string; autoFocus?: boolean }) {
  return (
    <TextField
      type="search" aria-label="Search leads" placeholder="Search leads" fieldSize="sm" autoFocus={autoFocus} value={text} onChange={(e) => onText(e.target.value)}
      shellClassName={className} className="text-[14px] [&::-webkit-search-cancel-button]:appearance-none"
      prefix={<Search className="ml-3 h-4 w-4 shrink-0 text-site-ink/45" aria-hidden="true" />}
      suffix={text ? <button type="button" aria-label="Clear search" onClick={() => onText('')} className="mr-1.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-site-ink/55 hover:bg-site-ink/[.06] hover:text-site-ink"><X className="h-3.5 w-3.5" /></button> : undefined}
    />
  );
}

const CountChip = ({ n }: { n: number }) => <span className="grid h-5 min-w-5 place-items-center rounded-full bg-site-ink/[.07] px-1.5 text-[12px] font-medium tabular-nums">{n}</span>;

export function TopBar({ search, coldCount, onOpenCold, onAddLead }: { search: string; coldCount: number; onOpenCold: () => void; onAddLead: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const [text, setText] = useState(search);
  const typed = useRef(search);
  // The address changed from somewhere else (back, a link): follow it.
  useEffect(() => { if (search !== typed.current) { typed.current = search; setText(search); } }, [search]);
  useEffect(() => {
    const next = text.trim();
    if (next === search) return;
    const t = setTimeout(() => { typed.current = next; router.replace(next ? `${pathname}?search=${encodeURIComponent(next)}` : pathname, { scroll: false }); }, 350);
    return () => clearTimeout(t);
  }, [text, search, pathname, router]);

  const coldLabel = `Cold conversations${coldCount > 0 ? `, ${coldCount}` : ''}`;
  return (
    <>
      <HeaderActionsFill><SearchBox text={text} onText={setText} className="hidden !h-9 w-full max-w-[420px] !rounded-full bg-white/70 xl:flex" /></HeaderActionsFill>
      <HeaderActions>
        <Popover.Root>
          <Popover.Trigger asChild>
            <IconButton size="md" label={search ? `Search leads: ${search}` : 'Search leads'} className="relative xl:hidden">
              <Search />{search && <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-site-ink2" />}
            </IconButton>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content align="end" sideOffset={10} collisionPadding={12} className="z-[140] w-[min(320px,calc(100vw-24px))] rounded-[14px] border border-site-ink/[0.07] bg-white p-2 shadow-card-hover">
              <SearchBox text={text} onText={setText} autoFocus className="w-full" />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <Button variant="secondary" size="md" onClick={onOpenCold} className="hidden rounded-full xl:inline-flex" leftIcon={<Snowflake className="h-4 w-4" />}>
          <span className="inline-flex items-center gap-2">Cold conversations{coldCount > 0 && <CountChip n={coldCount} />}</span>
        </Button>
        <IconButton size="md" label={coldLabel} onClick={onOpenCold} className="relative xl:hidden">
          <Snowflake />{coldCount > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-site-ink2 px-1 text-[12px] font-medium leading-none text-white">{coldCount}</span>}
        </IconButton>
        <Button size="md" onClick={onAddLead} aria-label="Add lead" className="px-2.5 max-sm:gap-0 sm:px-4" leftIcon={<Plus className="h-4 w-4" />}>
          <span className="hidden sm:inline">Add lead</span>
        </Button>
      </HeaderActions>
    </>
  );
}

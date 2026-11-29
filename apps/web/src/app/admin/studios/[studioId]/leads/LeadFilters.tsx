'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { createPortal } from 'react-dom';
import { Select } from '@/components/ui/Select';
import { LEAD_STATUSES, LEAD_STATUS_LABELS, Campaign } from '@/lib/types';
import { Search, X, Calendar, SlidersHorizontal, CheckSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLeadSelection } from './LeadSelectionContext';

export function LeadFilters({
  status,
  search,
  source,
  tag,
  duration,
  startDate,
  endDate,
  sources = [],
  tags = [],
  campaigns = [],
  campaignId,
  leadIds = [],
}: {
  status?: string;
  search?: string;
  source?: string;
  tag?: string;
  duration?: string;
  startDate?: string;
  endDate?: string;
  sources?: string[];
  tags?: string[];
  campaigns?: Campaign[];
  campaignId?: string;
  // Ids of the leads currently showing (this page/filter), for the Select
  // All control that appears next to Filters once selection starts.
  leadIds?: string[];
}) {
  const router = useRouter();
  const { selected, toggle, clear } = useLeadSelection();
  const allSelected = leadIds.length > 0 && leadIds.every((id) => selected.has(id));
  function toggleSelectAll() {
    if (allSelected) {
      clear();
    } else {
      leadIds.forEach((id) => {
        if (!selected.has(id)) toggle(id);
      });
    }
  }
  const searchParams = useSearchParams();
  const [searchValue, setSearchValue] = useState(search ?? '');
  const [localStartDate, setLocalStartDate] = useState(startDate ?? '');
  const [localEndDate, setLocalEndDate] = useState(endDate ?? '');

  // Keep state sync with external query changes
  useEffect(() => {
    setSearchValue(search ?? '');
  }, [search]);

  useEffect(() => {
    setLocalStartDate(startDate ?? '');
  }, [startDate]);

  useEffect(() => {
    setLocalEndDate(endDate ?? '');
  }, [endDate]);

  // Debounce search input value
  useEffect(() => {
    const currentSearch = searchParams.get('search') ?? '';
    if (searchValue === currentSearch) return;

    const handler = setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());
      if (searchValue.trim()) {
        params.set('search', searchValue.trim());
      } else {
        params.delete('search');
      }
      params.delete('page');
      router.push(`?${params.toString()}`);
    }, 350);

    return () => clearTimeout(handler);
  }, [searchValue, searchParams, router]);

  function setStatus(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set('status', next);
    else params.delete('status');
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  function setCampaign(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set('campaignId', next);
    else params.delete('campaignId');
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  // Handle dynamic multi-source filtering
  function setSource(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set('source', next);
    else params.delete('source');
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  function setTag(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set('tag', next);
    else params.delete('tag');
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  function setDuration(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) {
      params.set('duration', next);
    } else {
      params.delete('duration');
    }
    
    // Clear custom dates if duration is not custom
    if (next !== 'custom') {
      params.delete('startDate');
      params.delete('endDate');
    }
    
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  // Handle custom date submission
  function handleCustomDateChange(start: string, end: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (start) params.set('startDate', start);
    else params.delete('startDate');
    if (end) params.set('endDate', end);
    else params.delete('endDate');
    params.delete('page');
    router.push(`?${params.toString()}`);
  }

  // ── Mobile filter sheet: a single "Filters" button opens a full-screen
  // panel with drafts of all four filters, applied together on "Apply"
  // instead of each select navigating immediately like the desktop row does.
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [draftCampaignId, setDraftCampaignId] = useState(campaignId ?? '');
  const [draftDuration, setDraftDuration] = useState(duration ?? '');
  const [draftSource, setDraftSource] = useState(source ?? '');
  const [draftTag, setDraftTag] = useState(tag ?? '');
  const [draftStatus, setDraftStatus] = useState(status ?? '');
  const [draftStartDate, setDraftStartDate] = useState(startDate ?? '');
  const [draftEndDate, setDraftEndDate] = useState(endDate ?? '');

  function openMobileFilters() {
    setDraftCampaignId(campaignId ?? '');
    setDraftDuration(duration ?? '');
    setDraftSource(source ?? '');
    setDraftTag(tag ?? '');
    setDraftStatus(status ?? '');
    setDraftStartDate(startDate ?? '');
    setDraftEndDate(endDate ?? '');
    setMobileFilterOpen(true);
  }

  function applyMobileFilters() {
    const params = new URLSearchParams(searchParams.toString());
    if (draftCampaignId) params.set('campaignId', draftCampaignId); else params.delete('campaignId');
    if (draftDuration) params.set('duration', draftDuration); else params.delete('duration');
    if (draftDuration === 'custom') {
      if (draftStartDate) params.set('startDate', draftStartDate); else params.delete('startDate');
      if (draftEndDate) params.set('endDate', draftEndDate); else params.delete('endDate');
    } else {
      params.delete('startDate');
      params.delete('endDate');
    }
    if (draftSource) params.set('source', draftSource); else params.delete('source');
    if (draftTag) params.set('tag', draftTag); else params.delete('tag');
    if (draftStatus) params.set('status', draftStatus); else params.delete('status');
    params.delete('page');
    router.push(`?${params.toString()}`);
    setMobileFilterOpen(false);
  }

  function resetMobileFilters() {
    setDraftCampaignId('');
    setDraftDuration('');
    setDraftSource('');
    setDraftTag('');
    setDraftStatus('');
    setDraftStartDate('');
    setDraftEndDate('');
  }

  const activeFilterCount = [campaignId, duration, source, tag, status].filter(Boolean).length;

  // Portal target isn't available during SSR.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="flex flex-col gap-4 rounded-3xl border border-white/20 bg-white/20 p-4 backdrop-blur-xl dark:border-white/5 dark:bg-neutral-900/20 shadow-sm">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Search Box */}
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            placeholder="Search leads by name, email, or phone..."
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            className="w-full rounded-2xl border border-zinc-200/50 bg-white/50 py-2.5 pl-11 pr-10 text-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 text-zinc-900 dark:text-white"
          />
          {searchValue && (
            <button
              onClick={() => setSearchValue('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Select All — only appears once at least one row is checked, so
              it doesn't sit there unused on every page load. */}
          {selected.size > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="flex items-center justify-center gap-2 rounded-2xl border border-zinc-200/50 bg-white/50 px-4 py-2.5 text-xs font-bold text-zinc-700 dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-200"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              {allSelected ? 'Deselect All' : 'Select All'}
            </button>
          )}

          {/* Single "Filters" button opens a sheet with all filters, applied
              together on "Apply" — instead of five separate selects each
              navigating immediately. */}
          <button
            type="button"
            onClick={openMobileFilters}
            className="flex items-center justify-center gap-2 rounded-2xl border border-zinc-200/50 bg-white/50 px-4 py-2.5 text-xs font-bold text-zinc-700 dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-200"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filters
            {activeFilterCount > 0 && (
              <span className="grid h-4 min-w-[16px] place-items-center rounded-full bg-brand-500 px-1 text-[10px] font-black text-white">
                {activeFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Filter sheet — portaled to document.body so `position: fixed`
          is relative to the real viewport, not this card's backdrop-blur
          parent (backdrop-filter establishes its own containing block). */}
      {mounted && mobileFilterOpen && createPortal(
        <div className="fixed inset-0 z-50 flex flex-col items-end bg-zinc-950/40 backdrop-blur-sm sm:items-center sm:justify-center" onClick={() => setMobileFilterOpen(false)}>
        <div
          className="flex h-full w-full max-w-sm flex-col bg-white dark:bg-neutral-950 sm:h-auto sm:max-h-[85vh] sm:rounded-3xl sm:shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 px-5 dark:border-white/5">
            <h2 className="text-sm font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-200">
              Filters
            </h2>
            <button
              onClick={() => setMobileFilterOpen(false)}
              className="p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 rounded-lg hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            <div>
              <span className="text-xs font-black uppercase tracking-wider text-zinc-400 block mb-2">Campaign</span>
              <Select
                className="w-full rounded-2xl border border-zinc-200/50 bg-white/50 py-2.5 focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 text-sm font-bold"
                value={draftCampaignId}
                onChange={(e) => setDraftCampaignId(e.target.value)}
              >
                <option value="">All Campaigns</option>
                {(campaigns || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <span className="text-xs font-black uppercase tracking-wider text-zinc-400 flex items-center gap-1 mb-2">
                <Calendar className="h-3.5 w-3.5" />
                Period
              </span>
              <Select
                className="w-full rounded-2xl border border-zinc-200/50 bg-white/50 py-2.5 focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 text-sm font-bold"
                value={draftDuration}
                onChange={(e) => setDraftDuration(e.target.value)}
              >
                <option value="">All Time</option>
                <option value="1d">Today</option>
                <option value="7d">1 Week</option>
                <option value="15d">15 Days</option>
                <option value="30d">1 Month</option>
                <option value="custom">Custom Date</option>
              </Select>
              {draftDuration === 'custom' && (
                <div className="mt-3 flex items-center gap-2 animate-in fade-in slide-in-from-top-2 duration-300">
                  <input
                    type="date"
                    value={draftStartDate}
                    onChange={(e) => setDraftStartDate(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                  />
                  <span className="text-xs font-bold text-zinc-400 shrink-0">to</span>
                  <input
                    type="date"
                    value={draftEndDate}
                    onChange={(e) => setDraftEndDate(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs font-bold text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
                  />
                </div>
              )}
            </div>

            <div>
              <span className="text-xs font-black uppercase tracking-wider text-zinc-400 block mb-2">Source</span>
              <Select
                className="w-full rounded-2xl border border-zinc-200/50 bg-white/50 py-2.5 focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 text-sm font-bold"
                value={draftSource}
                onChange={(e) => setDraftSource(e.target.value)}
              >
                <option value="">All Sources</option>
                {(sources || []).map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <span className="text-xs font-black uppercase tracking-wider text-zinc-400 block mb-2">Tag</span>
              <Select
                className="w-full rounded-2xl border border-zinc-200/50 bg-white/50 py-2.5 focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 text-sm font-bold"
                value={draftTag}
                onChange={(e) => setDraftTag(e.target.value)}
              >
                <option value="">All Tags</option>
                {(tags || []).map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <span className="text-xs font-black uppercase tracking-wider text-zinc-400 block mb-2">Status</span>
              <Select
                className="w-full rounded-2xl border border-zinc-200/50 bg-white/50 py-2.5 focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 text-sm font-bold"
                value={draftStatus}
                onChange={(e) => setDraftStatus(e.target.value)}
              >
                <option value="">All Statuses</option>
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {LEAD_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3 border-t border-zinc-200 p-4 dark:border-white/5">
            <button
              type="button"
              onClick={resetMobileFilters}
              className="flex-1 rounded-2xl border border-zinc-200 py-2.5 text-sm font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={applyMobileFilters}
              className="flex-1 rounded-2xl bg-brand-500 py-2.5 text-sm font-bold text-white hover:bg-brand-600"
            >
              Apply
            </button>
          </div>
        </div>
        </div>,
        document.body
      )}
    </div>
  );
}


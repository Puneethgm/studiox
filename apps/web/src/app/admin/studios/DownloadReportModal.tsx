'use client';

import { FileDown } from 'lucide-react';
import { useState } from 'react';
import { Button, buttonClass } from '@/components/ui/Button';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';
import { MultiSelect } from '@/components/ui/MultiSelect';

/**
 * "Download report" on the All businesses page: picks one or more
 * businesses from the full list (passed down from the server component,
 * which already has it), then downloads a combined PDF with each selected
 * business's two-page report appended in order — page 1 cumulative/all-time
 * overview, page 2 that month's KPI dashboard — for N businesses that's a
 * 2N-page PDF.
 *
 * Always uses the combined multi-studio route,
 * GET /api/v1/admin/full-reports.pdf?studioIds=id1,id2,..., even for a
 * single selection (N=1 is just the one-studio case of the same combined
 * logic server-side) — simpler than keeping two separate download paths in
 * sync, and the single-studio GET /api/v1/studios/{studioId}/full-report.pdf
 * route still exists/works unchanged for any other caller.
 *
 * MultiSelect (not Combobox) because its options panel renders through a
 * portal, so it isn't clipped by this Dialog's scrollable body — see that
 * component's own doc comment.
 */
export function DownloadReportModal({ studios }: { studios: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [studioIds, setStudioIds] = useState<string[]>([]);

  function close() {
    setOpen(false);
    setStudioIds([]);
  }

  const query = studioIds.map(encodeURIComponent).join(',');

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} aria-label="Download report" leftIcon={<FileDown className="h-[18px] w-[18px]" />}>
        <span className="hidden sm:inline">Download report</span>
      </Button>

      <Dialog open={open} onClose={close} widthClassName="max-w-md" label="Download report">
        <DialogHeader icon={<FileDown />} title="Download report" onClose={close} />
        <div className="space-y-3 px-6 py-5">
          <p className="text-[14px] leading-5 text-site-ink/60">
            Choose one or more businesses to download their cumulative overview and current month&apos;s KPI dashboard as a single combined PDF (one 2-page report per business, in the order picked).
          </p>
          <MultiSelect
            options={studios.map((s) => ({ value: s.id, label: s.name }))}
            value={studioIds}
            onChange={setStudioIds}
            placeholder="Choose one or more businesses"
          />
        </div>
        <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
          <Button variant="secondary" onClick={close}>Cancel</Button>
          {studioIds.length > 0 ? (
            <a href={`/api/v1/admin/full-reports.pdf?studioIds=${query}`} download onClick={close} className={buttonClass('primary', 'md')}>
              <FileDown className="h-4 w-4" />Download PDF
            </a>
          ) : (
            <Button disabled leftIcon={<FileDown className="h-4 w-4" />}>Download PDF</Button>
          )}
        </div>
      </Dialog>
    </>
  );
}

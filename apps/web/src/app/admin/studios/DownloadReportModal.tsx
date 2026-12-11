'use client';

import { FileDown } from 'lucide-react';
import { useState } from 'react';
import { Button, buttonClass } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { Dialog, DialogHeader } from '@/components/ui/Dialog';

/**
 * "Download report" on the All businesses page: picks one business from the
 * full list (passed down from the server component, which already has it),
 * then downloads its two-page PDF — page 1 cumulative/all-time overview,
 * page 2 this month's KPI dashboard — from
 * GET /api/v1/studios/{studioId}/full-report.pdf. Plain `<a download>` for
 * the actual fetch, same convention the per-studio KPI page's own
 * CSV/PDF export links use (see [studioId]/kpi/page.tsx).
 */
export function DownloadReportModal({ studios }: { studios: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [studioId, setStudioId] = useState<string | null>(null);

  function close() {
    setOpen(false);
    setStudioId(null);
  }

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)} aria-label="Download report" leftIcon={<FileDown className="h-[18px] w-[18px]" />}>
        <span className="hidden sm:inline">Download report</span>
      </Button>

      <Dialog open={open} onClose={close} widthClassName="max-w-md" label="Download report">
        <DialogHeader icon={<FileDown />} title="Download report" onClose={close} />
        <div className="space-y-3 px-6 py-5">
          <p className="text-[14px] leading-5 text-site-ink/60">
            Choose a business to download its cumulative overview and this month&apos;s KPI dashboard as a single PDF.
          </p>
          <Combobox
            label="Business"
            placeholder="Choose a business"
            searchPlaceholder="Search businesses"
            items={studios.map((s) => ({ id: s.id, label: s.name }))}
            value={studioId}
            onChange={setStudioId}
          />
        </div>
        <div className="flex shrink-0 justify-end gap-2.5 border-t border-site-ink/[0.07] px-6 py-4">
          <Button variant="secondary" onClick={close}>Cancel</Button>
          {studioId ? (
            <a href={`/api/v1/studios/${studioId}/full-report.pdf`} download onClick={close} className={buttonClass('primary', 'md')}>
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

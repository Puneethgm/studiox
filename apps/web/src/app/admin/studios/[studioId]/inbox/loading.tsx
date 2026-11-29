// The same three panes as the page: the list, the open chat and (where there's room) the details.
import { RowSkeletons } from './ConversationList';

const Bar = ({ className }: { className: string }) => <span className={`block animate-pulse rounded-full bg-site-ink/[0.07] motion-reduce:animate-none ${className}`} />;

export default function InboxLoading() {
  return (
    <div role="status" aria-label="Loading the inbox" className="flex h-full overflow-hidden border-x border-b border-[var(--border-default)] bg-white">
      <div className="w-full shrink-0 border-r border-[var(--border-default)] sm:w-80">
        <div className="flex gap-2 px-3 pt-3"><Bar className="h-8 flex-1" /><Bar className="h-8 w-8 !rounded-[10px]" /></div>
        <div className="flex h-[76px] flex-col justify-end gap-3 border-b border-[var(--border-default)] px-3 pb-2">
          <div className="flex gap-2"><Bar className="h-7 w-28" /><Bar className="h-7 w-20" /></div>
          <Bar className="h-3 w-full" />
        </div>
        <RowSkeletons rows={8} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col bg-[#FAF8F5] max-sm:hidden">
        <div className="flex h-14 items-center gap-3 border-b border-[var(--border-default)] bg-white px-4"><Bar className="h-9 w-9" /><span className="space-y-2"><Bar className="h-3.5 w-32" /><Bar className="h-3 w-44" /></span></div>
        <div className="flex-1 space-y-4 px-5 py-6">
          <Bar className="h-14 w-3/5 !rounded-[14px]" /><Bar className="ml-auto h-16 w-1/2 !rounded-[14px]" /><Bar className="h-11 w-2/5 !rounded-[14px]" /><Bar className="ml-auto h-14 w-1/2 !rounded-[14px]" />
        </div>
        <div className="border-t border-[var(--border-default)] bg-white p-4"><Bar className="h-11 w-full !rounded-[12px]" /><div className="mt-2 flex gap-2"><Bar className="h-8 w-8 !rounded-[10px]" /><Bar className="h-8 w-28 !rounded-[10px]" /><Bar className="h-8 w-28 !rounded-[10px]" /><Bar className="ml-auto h-8 w-20 !rounded-[10px]" /></div></div>
      </div>
      <div className="w-80 shrink-0 space-y-4 border-l border-[var(--border-default)] p-5 max-xl:hidden">
        <Bar className="h-4 w-20" /><div className="flex items-center gap-3"><Bar className="h-10 w-10" /><span className="space-y-2"><Bar className="h-3.5 w-28" /><Bar className="h-5 w-24" /></span></div>
        {[0, 1, 2, 3, 4, 5].map((i) => <Bar key={i} className="h-3 w-full" />)}
      </div>
    </div>
  );
}

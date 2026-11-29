// The "Compare" view: roles as columns, sections as rows, a tick where the role grants the section. Read-only. It scrolls sideways inside
// its card when the roles don't fit (the section names stay in view), so the page itself never scrolls sideways.

import { Check } from 'lucide-react';
import type { PermissionSection } from '@/lib/permissionCatalog';
import type { StudioRole } from '@/lib/types';

const CELL = 'px-4 py-3';
const STICKY = 'sticky left-0 z-10 bg-[var(--bg-card)]';

export function CompareMatrix({ roles, sections }: { roles: StudioRole[]; sections: PermissionSection[] }) {
  return (
    <div role="region" aria-label="Compare what each role can see" tabIndex={0} className="overflow-x-auto border-t border-[var(--border-default)] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-site-ink/30">
      <table className="w-full min-w-max border-collapse text-[15px]">
        <thead>
          <tr className="border-b border-[var(--border-default)] align-bottom">
            <th scope="col" className={`${CELL} ${STICKY} text-left text-[14px] font-normal text-site-ink/60`}>Section</th>
            {roles.map((r) => (
              <th key={r.id} scope="col" className={`${CELL} min-w-[132px] text-center font-normal`}>
                <span className="mx-auto block max-w-[168px] truncate text-[15px] font-medium text-site-ink2" title={r.name}>{r.name}</span>
                {!r.active && <span className="block text-[13px] leading-5 text-site-ink/60">Off</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sections.map((s) => (
            <tr key={s.key} className="border-b border-[var(--border-default)] last:border-b-0">
              <th scope="row" className={`${CELL} ${STICKY} whitespace-nowrap text-left font-normal text-site-ink2`}>{s.label}</th>
              {roles.map((r) => (
                <td key={r.id} className={`${CELL} text-center`}>
                  {r.permissionKeys.includes(s.key)
                    ? <><Check className="mx-auto h-[18px] w-[18px] text-site-ink2" strokeWidth={2} aria-hidden="true" /><span className="sr-only">Yes</span></>
                    : <><span aria-hidden="true" className="text-site-ink/30">–</span><span className="sr-only">No</span></>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

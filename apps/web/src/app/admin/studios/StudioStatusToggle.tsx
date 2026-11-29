'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';

interface StudioStatusToggleProps {
  studioId: string;
  initialActive: boolean;
  studioName: string;
}

export function StudioStatusToggle({
  studioId,
  initialActive,
  studioName,
}: StudioStatusToggleProps) {
  const [active, setActive] = useState(initialActive);
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();

  const handleToggle = async (e: React.MouseEvent) => {
    // Prevent navigating to the studio page
    e.preventDefault();
    e.stopPropagation();

    if (isLoading) return;

    setIsLoading(true);
    const nextActive = !active;

    try {
      await api(`/api/v1/admin/studios/${studioId}`, {
        method: 'PATCH',
        json: { active: nextActive },
      });
      setActive(nextActive);

      // Trigger a custom event for the global toast (AppShell listens to this)
      sessionStorage.setItem(
        'studiox_toast',
        JSON.stringify({
          message: `${studioName} has been ${nextActive ? 'activated' : 'deactivated'} successfully.`,
          type: 'success',
        })
      );
      window.dispatchEvent(new Event('studiox_toast_update'));

      // Refresh the server component data
      router.refresh();
    } catch (error: any) {
      console.error('Failed to toggle studio status:', error);
      sessionStorage.setItem(
        'studiox_toast',
        JSON.stringify({
          message: error?.message || 'Failed to update studio status.',
          type: 'error',
        })
      );
      window.dispatchEvent(new Event('studiox_toast_update'));
    } finally {
      setIsLoading(false);
    }
  };

  // Doubles as the status badge — no separate switch control, per the
  // request to drop the extra toggle next to it; clicking the badge itself
  // is the toggle.
  return (
    <button
      onClick={handleToggle}
      disabled={isLoading}
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        active ? 'bg-emerald-500 text-white' : 'bg-zinc-200 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300',
      )}
      role="switch"
      aria-checked={active}
      title={active ? 'Click to deactivate this studio' : 'Click to activate this studio'}
    >
      {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
      {active ? 'Active' : 'Inactive'}
    </button>
  );
}

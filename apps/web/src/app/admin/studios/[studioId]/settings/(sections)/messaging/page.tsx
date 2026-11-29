import { SectionHeader } from '@/app/admin/settings/SectionHeader';
import { serverFetch } from '@/lib/auth';
import { MessagingClient } from './MessagingClient';

// All eight reads must work: a failed one throws to this section's error.tsx instead of showing a default as if it were saved.
// A missing field in a successful reply falls back to the API's own default (what the old settings page assumed).
export default async function MessagingPage({ params }: { params: Promise<{ studioId: string }> }) {
  const { studioId } = await params;
  const base = `/api/v1/studios/${studioId}`;
  const get = <T,>(path: string) => serverFetch<T>(`${base}/${path}`);
  const [spacing, limit, cold, firstDelay, aiDelay, staffWindow, hours] = await Promise.all([
    get<{ whatsappSendSpacingSeconds?: number }>('messaging/settings/send-spacing'),
    get<{ whatsappDailyMessageLimit?: number }>('messaging/settings/daily-message-limit'),
    get<{ coldNeverRepliedDays?: number; coldStalledDays?: number }>('messaging/settings/cold-lead-thresholds'),
    get<{ initialContactDelayMinutes?: number }>('initial-contact-delay'),
    get<{ aiReplyDelaySeconds?: number }>('ai-reply-delay'),
    get<{ staffActiveWindowMinutes?: number }>('staff-active-window'),
    get<{ aiActiveHoursEnabled?: boolean; aiActiveHoursStart?: string; aiActiveHoursEnd?: string; aiActiveHoursTimezone?: string }>('messaging/settings/ai-active-hours'),
  ]);

  return (
    <>
      <SectionHeader title="Messages and AI timing">How fast and how often your business sends WhatsApp messages, and when the AI replies.</SectionHeader>
      <MessagingClient
        studioId={studioId}
        initial={{
          spacing: spacing.whatsappSendSpacingSeconds ?? 20,
          dailyLimit: limit.whatsappDailyMessageLimit ?? 48,
          neverRepliedDays: cold.coldNeverRepliedDays ?? 1,
          quietDays: cold.coldStalledDays ?? 7,
          firstMessageMinutes: firstDelay.initialContactDelayMinutes ?? 0,
          aiReplySeconds: aiDelay.aiReplyDelaySeconds ?? 0,
          staffWindowMinutes: staffWindow.staffActiveWindowMinutes ?? 10,
          aiHours: {
            enabled: hours.aiActiveHoursEnabled ?? false,
            start: hours.aiActiveHoursStart ?? '00:00',
            end: hours.aiActiveHoursEnd ?? '23:59',
            timezone: hours.aiActiveHoursTimezone ?? 'UTC',
          },
        }}
      />
    </>
  );
}

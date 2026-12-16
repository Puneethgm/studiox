import type { KPIDashboard } from '@/lib/types';
import { formatPercent } from './data';
import { Card, CardTitle, SectionTitle, StatStrip, SplitBar } from './Section';
import { TrendChart } from './TrendChart';

/**
 * "AI activity & human effort reduction": the headline figures (each with what it is counted from), the
 * labelled trend, and how conversations split between AI-only and staff-replied. The handoff rate is always
 * shown with the totals behind it; an older API that sends only the rate falls back to the rate alone.
 */
export function AIActivitySection({ ai }: { ai: KPIDashboard['aiActivity'] }) {
  const convActive = ai.conversationsActive ?? 0;
  const withStaff = ai.conversationsWithStaff ?? 0;
  const haveCounts = ai.conversationsActive !== undefined && convActive > 0;
  const aiOnly = Math.max(0, convActive - withStaff);
  const staffShare = haveCounts ? withStaff / convActive : ai.humanHandoffRate;
  const noConversations = ai.conversationsActive !== undefined ? convActive === 0 : ai.humanHandoffRate === 0 && ai.aiRepliesSent === 0;

  return (
      <section className="flex flex-col gap-3.5">
        <SectionTitle>AI activity &amp; human effort reduction</SectionTitle>
        <StatStrip
          items={[
            { label: 'AI replies sent', value: ai.aiRepliesSent.toLocaleString('en'), note: 'sent by the AI assistant' },
            { label: 'Leads the AI handled alone', value: ai.leadsHandledByAI.toLocaleString('en'), note: 'leads, with no staff message needed' },
            { label: 'Est. human hours saved', value: `${ai.estimatedHoursSaved.toFixed(1)} hrs`, note: 'estimate: 4 min saved per AI reply' },
            { label: 'Conversations with a staff reply', value: formatPercent(staffShare), note: haveCounts ? `${withStaff.toLocaleString('en')} of ${convActive.toLocaleString('en')} conversations` : 'of conversations that got a reply' },
          ]}
        />

        <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <Card className="px-[22px] py-5">
            <div className="mb-3.5"><CardTitle>AI replies this period</CardTitle></div>
            <TrendChart points={ai.trend} />
          </Card>

          <Card className="flex flex-col gap-4 px-[22px] py-5">
            <CardTitle>Who replied to conversations</CardTitle>
            {noConversations ? (
              <p className="text-[13px] text-site-ink/55">No conversations were replied to in this period.</p>
            ) : (
              <>
                <SplitBar
                  parts={[
                    { label: 'AI only', count: haveCounts ? aiOnly : undefined, share: 1 - staffShare, color: '#B8CAF5' },
                    { label: 'With a staff reply', count: haveCounts ? withStaff : undefined, share: staffShare, color: '#121318' },
                  ]}
                />
                <p className="text-[13px] leading-snug text-site-ink/75">
                  {haveCounts
                    ? `The AI handled ${aiOnly.toLocaleString('en')} of ${convActive.toLocaleString('en')} conversations on its own.`
                    : `The AI handled ${formatPercent(1 - staffShare)} of conversations on its own.`}
                </p>
                <p className="border-t border-[var(--border-default,#ece8e2)] pt-3 text-[12px] leading-snug text-site-ink/50">A conversation counts as &ldquo;with a staff reply&rdquo; once a team member has sent at least one message in it during this period.</p>
              </>
            )}
          </Card>
        </div>
      </section>
  );
}

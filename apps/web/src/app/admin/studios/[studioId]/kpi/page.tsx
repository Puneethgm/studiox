import { Download } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { Badge } from '@/components/ui/Badge';
import { buttonClass } from '@/components/ui/Button';
import { ChartTips } from '../../ChartTips';
import { getKPIDashboard, getKPIDashboardCustomRange, getKPIStudio, formatPercent, formatPeriodRange, parseCustomRange, parsePeriod } from './data';
import { PeriodTabs } from './PeriodTabs';
import { CustomRangePicker } from './CustomRangePicker';
import { Card, CardTitle, SectionTitle, StatTile, ActivityBarRow, BarTrack, RowDivider, toneForHandoff } from './Section';
import { TrendChart } from './TrendChart';

// Studio KPI dashboard: AI activity & human effort reduction, broadcast
// & campaign analytics, lead & conversion analytics, AI-assisted vs.
// non-AI performance — one selected calendar period (day/week/month/
// quarter/year), or an explicit custom start/end range. Layout/styling
// matches the approved mockup (claude.ai/artifact/K5xmzDUQ7pWPuDnxNmwxmd),
// rebuilt on this app's own real tokens and real data. See
// studio-kpi-dashboard's openspec change.
export default async function StudioKPIDashboard({ params, searchParams }: {
  params: Promise<{ studioId: string }>;
  searchParams: Promise<{ period?: string; startDate?: string; endDate?: string }>;
}) {
  const { studioId } = await params;
  const sp = await searchParams;
  const me = await requireSession();

  // An explicit, valid custom range wins over period — same precedence
  // the backend enforces, so the URL and the response always agree.
  const customRange = parseCustomRange(sp.startDate, sp.endDate);
  const period = customRange ? null : parsePeriod(sp.period);

  const [data, studio] = await Promise.all([
    customRange ? getKPIDashboardCustomRange(studioId, customRange.startDate, customRange.endDate) : getKPIDashboard(studioId, period!),
    getKPIStudio(me, studioId),
  ]);

  const rangeLabel = formatPeriodRange(data.periodStart, data.periodEnd);

  // Same selection the page itself used (custom range wins over period),
  // so the downloaded file always matches what's on screen.
  const exportQuery = customRange
    ? `startDate=${customRange.startDate}&endDate=${customRange.endDate}`
    : `period=${period}`;

  return (
    <ChartTips className="flex flex-col gap-[26px] pb-10">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="grid h-8 w-8 place-items-center rounded-[9px] bg-site-ink2 text-[14px] font-bold text-white">1</div>
          <div>
            <h1 className="text-[19px] font-bold tracking-[-0.02em]">Reports</h1>
            <div className="text-[12px] text-site-ink/55">{studio.name}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <PeriodTabs studioId={studioId} active={period} />
          <CustomRangePicker studioId={studioId} active={!!customRange} activeFrom={customRange?.startDate} activeTo={customRange?.endDate} />
          <span className="whitespace-nowrap text-[12px] text-site-ink/55">{rangeLabel}</span>
          <div className="flex items-center gap-1.5">
            <a
              href={`/api/v1/studios/${studioId}/kpi-dashboard/export.csv?${exportQuery}`}
              className={buttonClass('secondary', 'sm')}
              aria-label="Download this period's KPIs as CSV"
            >
              <Download className="h-3.5 w-3.5" />CSV
            </a>
            <a
              href={`/api/v1/studios/${studioId}/kpi-dashboard/export.pdf?${exportQuery}`}
              className={buttonClass('secondary', 'sm')}
              aria-label="Download this period's KPIs as PDF"
            >
              <Download className="h-3.5 w-3.5" />PDF
            </a>
          </div>
        </div>
      </div>

      {/* AI activity & human effort reduction */}
      <section className="flex flex-col gap-3.5">
        <SectionTitle>AI activity &amp; human effort reduction</SectionTitle>
        <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <StatTile label="AI replies sent" value={data.aiActivity.aiRepliesSent.toLocaleString('en')} />
          <StatTile label="Leads handled by AI end-to-end" value={data.aiActivity.leadsHandledByAI.toLocaleString('en')} />
          <StatTile label="Est. human hours saved" value={`${data.aiActivity.estimatedHoursSaved.toFixed(1)} hrs`} />
          <StatTile label="Human handoff rate" value={formatPercent(data.aiActivity.humanHandoffRate)} />
        </div>

        <div className="flex flex-wrap gap-4">
          <Card className="min-w-[320px] flex-[1_1_560px] px-[22px] py-5">
            <div className="mb-3.5"><CardTitle>AI replies this period</CardTitle></div>
            <TrendChart points={data.aiActivity.trend} />
          </Card>

          <Card className="flex min-w-[280px] flex-[1_1_320px] flex-col gap-3 px-[22px] py-5">
            <CardTitle>Human effort reduction</CardTitle>
            <ActivityBarRow label="Leads fully handled by AI" value={data.aiActivity.leadsHandledByAI.toLocaleString('en')} pct={1} />
            <ActivityBarRow label="Human handoff rate" value={formatPercent(data.aiActivity.humanHandoffRate)} pct={data.aiActivity.humanHandoffRate} />
            <div className="mt-1 flex items-center justify-between pt-2.5">
              <span className="text-[12.5px] text-site-ink/55">Status</span>
              <Badge tone={toneForHandoff(data.aiActivity.humanHandoffRate)}>
                {toneForHandoff(data.aiActivity.humanHandoffRate) === 'success' ? 'Mostly AI-handled' : 'Elevated handoff'}
              </Badge>
            </div>
          </Card>
        </div>
      </section>

      {/* Broadcast & campaign analytics */}
      <section className="flex flex-col gap-3.5">
        <SectionTitle>Broadcast &amp; campaign analytics</SectionTitle>
        <div className="flex flex-wrap gap-4">
          <Card className="min-w-[320px] flex-[2_1_520px] px-[22px] py-5">
            <div className="mb-3.5"><CardTitle>Sends by channel</CardTitle></div>
            {data.broadcast.byChannel.length === 0 ? (
              <p className="text-[13px] text-site-ink/55">No broadcasts sent in this period.</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {data.broadcast.byChannel.map((c) => (
                  <div key={c.channel} className="flex flex-col gap-2 border-t border-[var(--border-default,#ece8e2)] pt-2.5 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:gap-3.5">
                    <Badge tone="info" className="w-fit sm:w-[92px] sm:justify-center">{c.channel}</Badge>
                    <div className="flex-1"><BarTrack pct={c.responseRate} color="#0369A1" /></div>
                    <div className="flex gap-3.5 text-[12.5px] font-medium text-site-ink/55">
                      <span className="num font-sans tabular-nums">{c.sent.toLocaleString('en')} sent</span>
                      <span className="num font-sans tabular-nums">{c.responded.toLocaleString('en')} replied</span>
                      <span className="num font-sans font-semibold tabular-nums text-site-ink2">{formatPercent(c.responseRate)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card className="flex min-w-[260px] flex-[1_1_300px] flex-col justify-center gap-4 px-[22px] py-5">
            <div>
              <div className="text-[12.5px] text-site-ink/55">Response → trial booked</div>
              <div className="num font-sans text-[24px] font-semibold tabular-nums text-site-ink2">{data.broadcast.responseToTrial.toLocaleString('en')}</div>
            </div>
            <div>
              <div className="text-[12.5px] text-site-ink/55">Response → became member</div>
              <div className="num font-sans text-[24px] font-semibold tabular-nums text-site-ink2">{data.broadcast.responseToMember.toLocaleString('en')}</div>
            </div>
          </Card>
        </div>
      </section>

      {/* Lead & conversion analytics */}
      <section className="flex flex-col gap-3.5">
        <SectionTitle>Lead &amp; conversion analytics</SectionTitle>
        <Card className="flex flex-col gap-4 p-[22px]">
          {[
            { name: 'Hot → trial', bucket: data.leadConversion.hotToTrial, color: '#9BD8A9' },
            { name: 'Cold → trial', bucket: data.leadConversion.coldToTrial, color: '#D3E3F8' },
            { name: 'Trial → member', bucket: data.leadConversion.trialToMember, color: '#F2366B' },
          ].map((f, i) => (
            <div key={f.name} className={i > 0 ? 'flex flex-wrap items-center gap-4 border-t border-[var(--border-default,#ece8e2)] pt-3.5' : 'flex flex-wrap items-center gap-4'}>
              <div className="w-[120px] text-[12.5px] font-medium text-site-ink/55">{f.name}</div>
              <div className="min-w-[220px] flex-1">
                <div className="mb-[5px] flex justify-between text-[12px] text-site-ink/55">
                  <span className="num font-sans tabular-nums text-site-ink2">{f.bucket.converted.toLocaleString('en')} converted</span>
                  <span className="num font-sans tabular-nums text-site-ink2">{f.bucket.total.toLocaleString('en')} total</span>
                </div>
                <BarTrack pct={f.bucket.rate} color={f.color} />
              </div>
              <div className="w-16 text-right">
                <div className="num font-sans text-[17px] font-semibold tabular-nums text-site-ink2">{formatPercent(f.bucket.rate)}</div>
                <div className="text-[10.5px] text-site-ink/55">conv. rate</div>
              </div>
            </div>
          ))}
        </Card>

        <div className="flex flex-wrap gap-4">
          <Card className="min-w-[320px] flex-[1_1_480px] px-[22px] py-5">
            <div className="mb-3.5"><CardTitle>By campaign</CardTitle></div>
            {data.leadConversion.byCampaign.length === 0 ? (
              <p className="text-[13px] text-site-ink/55">No campaign leads in this period.</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {data.leadConversion.byCampaign.map((c, i) => (
                  <div key={c.slug || c.name} className={i > 0 ? 'flex flex-wrap items-center gap-3.5 border-t border-[var(--border-default,#ece8e2)] pt-2.5' : 'flex flex-wrap items-center gap-3.5'}>
                    <div className="w-[140px] truncate text-[12.5px] font-medium text-site-ink/80" title={c.name}>
                      {c.name}
                      {c.isExternalSheet && <span className="ml-1 text-[10.5px] font-normal text-site-ink/45">(sheet import)</span>}
                    </div>
                    <div className="min-w-[140px] flex-1"><BarTrack pct={c.rate} color="#B8CAF5" /></div>
                    <div className="flex gap-3 text-[12.5px] font-medium text-site-ink/55">
                      <span className="num font-sans tabular-nums">{c.total.toLocaleString('en')} leads</span>
                      <span className="num font-sans tabular-nums">{c.converted.toLocaleString('en')} conv.</span>
                      <span className="num font-sans font-semibold tabular-nums text-site-ink2">{formatPercent(c.rate)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="min-w-[280px] flex-[1_1_380px] px-[22px] py-5">
            <div className="mb-3.5"><CardTitle>By traffic source</CardTitle></div>
            {data.leadConversion.byPlatform.length === 0 ? (
              <p className="text-[13px] text-site-ink/55">No leads in this period.</p>
            ) : (
              <div className="flex flex-col gap-2.5">
                {data.leadConversion.byPlatform.map((p, i) => (
                  <div key={p.platform} className={i > 0 ? 'flex flex-wrap items-center gap-3.5 border-t border-[var(--border-default,#ece8e2)] pt-2.5' : 'flex flex-wrap items-center gap-3.5'}>
                    <div className="w-[110px] truncate text-[12.5px] font-medium text-site-ink/80" title={p.platform}>{p.platform}</div>
                    <div className="min-w-[120px] flex-1"><BarTrack pct={p.rate} color="#9BD8A9" /></div>
                    <div className="flex gap-3 text-[12.5px] font-medium text-site-ink/55">
                      <span className="num font-sans tabular-nums">{p.total.toLocaleString('en')} leads</span>
                      <span className="num font-sans font-semibold tabular-nums text-site-ink2">{formatPercent(p.rate)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </section>

      {/* AI-assisted vs non-AI performance */}
      <section className="flex flex-col gap-3.5">
        <SectionTitle>AI-assisted vs non-AI performance</SectionTitle>
        <Card className="flex flex-col gap-4 p-[22px]">
          <div className="flex items-center gap-4 text-[12px] text-site-ink/55">
            <span className="flex items-center gap-1.5"><span className="h-[9px] w-[9px] rounded-full bg-[#B8CAF5]" />AI-assisted</span>
            <span className="flex items-center gap-1.5"><span className="h-[9px] w-[9px] rounded-full bg-site-ink2" />Human-handled, no AI</span>
          </div>
          {[
            { label: 'Trial booking rate', ai: data.aiVsHuman.aiAssisted.trialBookedRate, human: data.aiVsHuman.humanHandled.trialBookedRate },
            { label: 'Member conversion rate', ai: data.aiVsHuman.aiAssisted.memberRate, human: data.aiVsHuman.humanHandled.memberRate },
          ].map((row, i) => (
            <div key={row.label} className={i > 0 ? 'border-t border-[var(--border-default,#ece8e2)] pt-3.5' : ''}>
              <div className="mb-2 text-[12.5px] font-medium">{row.label}</div>
              <div className="flex flex-col gap-[7px]">
                <div className="flex items-center gap-2.5">
                  <div className="flex-1"><BarTrack pct={row.ai} color="#B8CAF5" /></div>
                  <span className="num w-16 text-right font-sans text-[12.5px] font-semibold tabular-nums">{formatPercent(row.ai)}</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="flex-1"><BarTrack pct={row.human} color="#121318" /></div>
                  <span className="num w-16 text-right font-sans text-[12.5px] font-semibold tabular-nums">{formatPercent(row.human)}</span>
                </div>
              </div>
            </div>
          ))}
          <div className="border-t border-[var(--border-default,#ece8e2)] pt-3.5 text-[12px] text-site-ink/55">
            {data.aiVsHuman.aiAssisted.leads.toLocaleString('en')} AI-assisted leads · {data.aiVsHuman.humanHandled.leads.toLocaleString('en')} human-handled leads this period.
          </div>
        </Card>
      </section>
    </ChartTips>
  );
}

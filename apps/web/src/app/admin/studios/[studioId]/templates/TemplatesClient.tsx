'use client';

import { useState } from 'react';
import { Check, MessageSquareText, Link2, Cake } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import type { Studio } from '@/lib/types';
import { updateStudioSettings, saveBirthdayTemplate, type BirthdayTemplateData } from '../settings/actions';
import { ImageEditRow } from '../settings/SettingsRows';
import { readCSRFCookie } from '@/lib/api';

const PLACEHOLDERS = [
  { token: '{{lead_first_name}}', desc: "the lead's first name" },
  { token: '{{studio_name}}', desc: 'this studio’s name' },
  { token: '{{amount}}', desc: 'the amount paid, e.g. "61.00 SGD"' },
  { token: '{{receipt_url}}', desc: 'link to the Stripe receipt' },
];

const DEFAULT_TRIAL_MESSAGE =
  '🎉 Hi {{lead_first_name}}! Thank you for booking your Trial at *{{studio_name}}*!\n\n' +
  'Your payment of *{{amount}}* was received successfully. We can’t wait to see you! 💪\n\n' +
  'Your session is confirmed. Please arrive 10 minutes early.\n\n' +
  '📄 *Your Receipt:* {{receipt_url}}\n\n' +
  'See you soon! — The {{studio_name}} Team';

const DEFAULT_MEMBERSHIP_MESSAGE =
  '🎉 Hi {{lead_first_name}}! Welcome to *{{studio_name}}*!\n\n' +
  'Your membership subscription of *{{amount}}* was received successfully. We are excited to have you on board! 💪\n\n' +
  '📄 *Your Receipt:* {{receipt_url}}\n\n' +
  'See you soon! — The {{studio_name}} Team';

const BIRTHDAY_PLACEHOLDERS = [
  { token: '{{lead_first_name}}', desc: "the lead's first name" },
  { token: '{{studio_name}}', desc: 'this studio’s name' },
];

const DEFAULT_BIRTHDAY_MESSAGE =
  '🎂 Happy Birthday, {{lead_first_name}}!\n\n' +
  'The whole team at *{{studio_name}}* is wishing you an amazing day. ' +
  'We hope to see you soon to celebrate! 🎉';

function PlaceholderHints() {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {PLACEHOLDERS.map((p) => (
        <span
          key={p.token}
          title={p.desc}
          className="rounded-full bg-brand-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-brand-600 dark:text-brand-400"
        >
          {p.token}
        </span>
      ))}
    </div>
  );
}

function BirthdayPlaceholderHints() {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {BIRTHDAY_PLACEHOLDERS.map((p) => (
        <span
          key={p.token}
          title={p.desc}
          className="rounded-full bg-brand-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-brand-600 dark:text-brand-400"
        >
          {p.token}
        </span>
      ))}
    </div>
  );
}

async function uploadBirthdayImage(studioId: string, file: File): Promise<string> {
  const formData = new FormData();
  // Must be 'file' — the backend handler reads r.FormFile("file"). Same
  // generic upload endpoint the studio logo/social-post images use; it just
  // stores a file and hands back a URL, nothing social-post-specific.
  formData.append('file', file);
  const token = readCSRFCookie();
  const res = await fetch(`/api/v1/studios/${studioId}/social-posts/upload-image`, {
    method: 'POST',
    body: formData,
    headers: token ? { 'X-CSRF-Token': token } : undefined,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? 'Upload failed');
  }
  // The endpoint returns { mediaUrl }, not { url }.
  const { mediaUrl } = await res.json();
  return mediaUrl as string;
}

export function TemplatesClient({
  studio,
  birthdayTemplate,
}: {
  studio: Studio;
  birthdayTemplate: BirthdayTemplateData;
}) {
  const [trialMessage, setTrialMessage] = useState(studio.trialConfirmationMessage || DEFAULT_TRIAL_MESSAGE);
  const [membershipMessage, setMembershipMessage] = useState(studio.membershipConfirmationMessage || DEFAULT_MEMBERSHIP_MESSAGE);
  const [trialMembershipId, setTrialMembershipId] = useState(studio.trialGlofoxMembershipId || '');
  const [trialPlanCode, setTrialPlanCode] = useState(studio.trialGlofoxPlanCode || '');
  const [membershipMembershipId, setMembershipMembershipId] = useState(studio.membershipGlofoxMembershipId || '');
  const [membershipPlanCode, setMembershipPlanCode] = useState(studio.membershipGlofoxPlanCode || '');
  const [birthdayMessage, setBirthdayMessage] = useState(birthdayTemplate.messageTemplate || DEFAULT_BIRTHDAY_MESSAGE);
  const [birthdayImageUrl, setBirthdayImageUrl] = useState(birthdayTemplate.imageUrl || '');
  const [birthdaySendHour, setBirthdaySendHour] = useState(birthdayTemplate.sendHour ?? 9);
  const [birthdaySendMinute, setBirthdaySendMinute] = useState(birthdayTemplate.sendMinute ?? 0);
  const birthdaySendTimeValue = `${String(birthdaySendHour).padStart(2, '0')}:${String(birthdaySendMinute).padStart(2, '0')}`;
  const birthdayTimezone = birthdayTemplate.timezone || 'UTC';
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  async function handleSave() {
    setSaving(true);
    setToast(null);
    try {
      const [result, birthdayResult] = await Promise.all([
        updateStudioSettings(studio.id, studio.slug, {
          trialConfirmationMessage: trialMessage,
          membershipConfirmationMessage: membershipMessage,
          trialGlofoxMembershipId: trialMembershipId,
          trialGlofoxPlanCode: trialPlanCode,
          membershipGlofoxMembershipId: membershipMembershipId,
          membershipGlofoxPlanCode: membershipPlanCode,
        }),
        saveBirthdayTemplate(studio.id, {
          messageTemplate: birthdayMessage,
          imageUrl: birthdayImageUrl,
          sendHour: birthdaySendHour,
          sendMinute: birthdaySendMinute,
          timezone: birthdayTimezone,
        }),
      ]);
      if (result.ok && birthdayResult.ok) {
        setToast('Templates saved.');
      } else {
        setToast(`Failed to save: ${!result.ok ? result.error : (birthdayResult as any).error}`);
      }
    } finally {
      setSaving(false);
      setTimeout(() => setToast(null), 4000);
    }
  }

  // The image row auto-saves itself on pick/edit (ImageEditRow's own
  // behaviour) — it only knows the image URL, so re-send the current
  // message text alongside it (this endpoint takes both fields together).
  async function handleSaveBirthdayImage(nextImageUrl: string) {
    const result = await saveBirthdayTemplate(studio.id, {
      messageTemplate: birthdayMessage,
      imageUrl: nextImageUrl,
      sendHour: birthdaySendHour,
      sendMinute: birthdaySendMinute,
      timezone: birthdayTimezone,
    });
    if (result.ok) setBirthdayImageUrl(nextImageUrl);
    return result;
  }

  async function handleSaveBirthdaySendTime(nextValue: string) {
    const parts = nextValue.split(':');
    const h = parseInt(parts[0] ?? '', 10);
    const m = parseInt(parts[1] ?? '', 10);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const prevHour = birthdaySendHour;
    const prevMinute = birthdaySendMinute;
    setBirthdaySendHour(h);
    setBirthdaySendMinute(m);
    const result = await saveBirthdayTemplate(studio.id, {
      messageTemplate: birthdayMessage,
      imageUrl: birthdayImageUrl,
      sendHour: h,
      sendMinute: m,
      timezone: birthdayTimezone,
    });
    if (!result.ok) {
      setBirthdaySendHour(prevHour);
      setBirthdaySendMinute(prevMinute);
      setToast(`Failed to save send time: ${result.error}`);
      setTimeout(() => setToast(null), 4000);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <div className="flex items-center gap-2 mb-1">
          <MessageSquareText className="h-4 w-4 text-brand-500" />
          <h3 className="text-sm font-black text-zinc-950 dark:text-white">Trial Payment Confirmation</h3>
        </div>
        <p className="text-[11px] text-zinc-400 mb-3 leading-relaxed">
          Sent automatically right after a lead pays for a trial session. Leave blank to use the default below.
        </p>
        <textarea
          value={trialMessage}
          onChange={(e) => setTrialMessage(e.target.value)}
          placeholder={DEFAULT_TRIAL_MESSAGE}
          rows={8}
          className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2.5 text-sm font-medium text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100 font-mono whitespace-pre-wrap"
        />
        <PlaceholderHints />
      </Card>

      <Card>
        <div className="flex items-center gap-2 mb-1">
          <MessageSquareText className="h-4 w-4 text-brand-500" />
          <h3 className="text-sm font-black text-zinc-950 dark:text-white">Membership Payment Confirmation</h3>
        </div>
        <p className="text-[11px] text-zinc-400 mb-3 leading-relaxed">
          Sent automatically right after a lead subscribes to a membership plan. Leave blank to use the default below.
        </p>
        <textarea
          value={membershipMessage}
          onChange={(e) => setMembershipMessage(e.target.value)}
          placeholder={DEFAULT_MEMBERSHIP_MESSAGE}
          rows={8}
          className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2.5 text-sm font-medium text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100 font-mono whitespace-pre-wrap"
        />
        <PlaceholderHints />
      </Card>

      <Card>
        <div className="flex items-center gap-2 mb-1">
          <Cake className="h-4 w-4 text-brand-500" />
          <h3 className="text-sm font-black text-zinc-950 dark:text-white">Lead Birthday Message</h3>
        </div>
        <p className="text-[11px] text-zinc-400 mb-3 leading-relaxed">
          Sent via WhatsApp on a lead&rsquo;s birthday — but only after you approve each day&rsquo;s batch from the{' '}
          <a href={`/admin/studios/${studio.id}/birthdays`} className="font-bold text-brand-600 underline dark:text-brand-400">
            Birthdays
          </a>{' '}
          page. You&rsquo;ll get an email the day before listing who&rsquo;s up next.
        </p>
        <textarea
          value={birthdayMessage}
          onChange={(e) => setBirthdayMessage(e.target.value)}
          placeholder={DEFAULT_BIRTHDAY_MESSAGE}
          rows={6}
          className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2.5 text-sm font-medium text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100 font-mono whitespace-pre-wrap"
        />
        <BirthdayPlaceholderHints />
        <div className="mt-4 rounded-xl border border-zinc-200/50 dark:border-zinc-800/50">
          <ImageEditRow
            label="Birthday Image"
            description="Optional. Sent alongside the message, e.g. a birthday card graphic."
            value={birthdayImageUrl}
            onSave={(next) => handleSaveBirthdayImage(next)}
            onUpload={(file) => uploadBirthdayImage(studio.id, file)}
          />
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200/50 px-3 py-2.5 dark:border-zinc-800/50">
          <div className="min-w-0">
            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">Send Time</span>
            <p className="text-[11px] text-zinc-400">
              Approved messages dispatch once this local time has passed each day — in {birthdayTimezone}
              {!birthdayTemplate.timezone && ' (set a studio timezone under Availability to change this)'}.
            </p>
          </div>
          <input
            type="time"
            value={birthdaySendTimeValue}
            onChange={(e) => handleSaveBirthdaySendTime(e.target.value)}
            className="shrink-0 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-zinc-800 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-2 mb-1">
          <Link2 className="h-4 w-4 text-brand-500" />
          <h3 className="text-sm font-black text-zinc-950 dark:text-white">Glofox Membership Mapping</h3>
        </div>
        <p className="text-[11px] text-zinc-400 mb-4 leading-relaxed">
          Optional. When set, a real trial/membership payment also creates an actual credit-pack/membership purchase in Glofox (not just a bare lead record) —
          look these up once via Glofox&rsquo;s own dashboard (<code className="font-mono">GET /2.0/memberships</code>) and enter them here. Leave blank to skip this step.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[10px] font-black uppercase tracking-wider text-zinc-500">
              Trial: Glofox Membership ID
            </label>
            <input
              value={trialMembershipId}
              onChange={(e) => setTrialMembershipId(e.target.value)}
              placeholder="(optional)"
              className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2 text-sm font-mono text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-black uppercase tracking-wider text-zinc-500">
              Trial: Glofox Plan Code
            </label>
            <input
              value={trialPlanCode}
              onChange={(e) => setTrialPlanCode(e.target.value)}
              placeholder="(optional)"
              className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2 text-sm font-mono text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-black uppercase tracking-wider text-zinc-500">
              Membership: Glofox Membership ID
            </label>
            <input
              value={membershipMembershipId}
              onChange={(e) => setMembershipMembershipId(e.target.value)}
              placeholder="(optional)"
              className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2 text-sm font-mono text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-black uppercase tracking-wider text-zinc-500">
              Membership: Glofox Plan Code
            </label>
            <input
              value={membershipPlanCode}
              onChange={(e) => setMembershipPlanCode(e.target.value)}
              placeholder="(optional)"
              className="w-full rounded-xl border border-zinc-200/50 bg-white/50 px-3 py-2 text-sm font-mono text-zinc-800 shadow-sm focus:border-brand-500 focus:outline-none dark:border-zinc-800/50 dark:bg-zinc-950/50 dark:text-zinc-100"
            />
          </div>
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={handleSave} loading={saving} leftIcon={<Check className="h-4 w-4" />}>
          Save Templates
        </Button>
        {toast && (
          <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">{toast}</span>
        )}
      </div>
    </div>
  );
}

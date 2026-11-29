import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalShell } from '@/components/site/LegalShell';
import { DATA_REQUEST_DEADLINE, SUPPORT_EMAIL, SUPPORT_REPLY_TIME } from '@/lib/siteConfig';
import { PRODUCT } from '@/config/InfAIraSocial';

export const metadata: Metadata = { title: `Delete your account · ${PRODUCT.name}` };

// Labels quoted below ("Settings", "General", "Delete business", "Account email", "Type DELETE to confirm", the tick box, "Confirm delete")
// are the ones in admin/studios/[studioId]/settings/(sections)/general/DeleteBusinessCard.tsx and the sidebar. Change them together.

const STEPS: { title: string; body: React.ReactNode }[] = [
  { title: 'Sign in to your account', body: <>Go to the <Link href="/login">sign-in page</Link> and sign in.</> },
  { title: 'Open Settings', body: <>Choose <strong>Settings</strong> in the sidebar.</> },
  { title: 'Open General', body: <>Open <strong>General</strong> and scroll to the <strong>Delete business</strong> card.</> },
  { title: 'Click Delete business', body: <>The card opens a short form.</> },
  {
    title: 'Confirm it’s you',
    body: <>Enter your account email in <strong>Account email</strong>, type DELETE in <strong>Type DELETE to confirm</strong> and tick “I’m sure I want to permanently delete this account”. Then click <strong>Confirm delete</strong>.</>,
  },
  { title: 'Check your email', body: <>Nothing is deleted until you click the link we send to your account email.</> },
  { title: 'Open the link', body: <>Clicking the link deletes the account. A separate email with a 7-day recovery link follows.</> },
];

const DELETED = [
  'Your account profile and login credentials',
  'All business information and settings',
  'All messages and conversations',
  'All uploaded files and documents',
  'API credentials and tokens',
  'Payment methods and billing information',
  'All personal data we hold about you',
];

const TIMELINE = [
  ['On request', 'We email a confirmation link to your account email. Nothing is deleted yet.'],
  ['On confirmation', 'Clicking the emailed link runs the deletion immediately: all data, messages, files and credentials are permanently removed.'],
  ['Right after', 'A second email is sent with a 7-day recovery link and instructions for downloading an archive of your data.'],
  ['After 7 days', 'The recovery archive expires and is permanently removed. Deletion is then final.'],
] as const;

const h2 = 'mb-4 font-display text-[30px] leading-tight tracking-[-0.01em] text-site-ink';

export default function DeleteAccountPage() {
  return (
    <LegalShell title="Delete your account" subtitle="Account deletion">
      <div className="space-y-10 text-slate-700">
        <section className="rounded-2xl bg-site-blush p-6">
          <h2 className="mb-2 font-display text-[28px] leading-tight text-rose-900">Warning</h2>
          <p className="text-rose-900">Deleting your account is <strong>permanent</strong>. After it’s deleted you have 7 days to download a copy of your data, then it’s gone for good.</p>
        </section>

        <section>
          <h2 className={h2}>How to delete your account</h2>
          <p className="mb-4">Follow these steps to permanently delete your account:</p>
          <ol className="space-y-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <span className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-full bg-site-ink text-[13px] font-semibold text-white">{i + 1}</span>
                <div>
                  <h3 className="mb-1 font-semibold text-site-ink">{s.title}</h3>
                  <p className="text-sm">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <h2 className={h2}>What gets deleted</h2>
          <p className="mb-4">When you delete your account, the following data is permanently removed:</p>
          <ul className="list-disc space-y-2 pl-6">{DELETED.map((d) => <li key={d}>{d}</li>)}</ul>
        </section>

        <section>
          <h2 className={h2}>What we keep (legal requirements)</h2>
          <p className="mb-4">Because of legal obligations, we keep the following data for these periods:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li><strong>Payment records:</strong> 7 years (tax compliance and fraud prevention)</li>
            <li><strong>Audit logs:</strong> 90 days (security and debugging)</li>
            <li><strong>Deleted data backups:</strong> 7 days (self-service recovery window)</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>Timeline</h2>
          <p className="mb-4">Here’s what happens after you ask us to delete your account:</p>
          <div className="space-y-3">
            {TIMELINE.map(([when, what]) => (
              <div key={when} className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
                <div className="font-semibold text-site-ink sm:w-32 sm:flex-shrink-0">{when}</div>
                <div>{what}</div>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2 className={h2}>After deletion</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>You’ll get a confirmation email once deletion is complete, with a separate 7-day recovery link</li>
            <li>You can no longer sign in with your credentials</li>
            <li>Your business name and profile will no longer be visible</li>
            <li>All third-party integrations (Stripe, Meta, etc.) will be disconnected</li>
            <li>You can’t undo or recover your account after the 7-day recovery window closes</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>Recovery window</h2>
          <p className="mb-4">You have 7 days from the moment of deletion to recover your data yourself:</p>
          <ol className="list-decimal space-y-1 pl-6">
            <li>Open the recovery link from the email sent right after deletion</li>
            <li>Re-enter the account email the business was registered with to confirm it’s you</li>
            <li>Download the account archive (a ZIP file) directly from the page</li>
          </ol>
          <p className="mt-4 text-[14px] text-slate-500">After 7 days, the recovery link expires and the archive is permanently removed.</p>
        </section>

        <section>
          <h2 className={h2}>Your rights</h2>
          <p className="mb-4">Under GDPR and CCPA, you have the right to:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>Request deletion of your personal data at any time</li>
            <li>Receive a copy of your data before deletion</li>
            <li>Request confirmation that data has been deleted</li>
            <li>File a complaint with your local data protection authority</li>
          </ul>
        </section>

        <section>
          <h2 className={h2}>Questions?</h2>
          <p>For questions about account deletion or data privacy:</p>
          <p className="mt-4"><strong>Email:</strong> <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
          <p className="mt-2"><strong>Subject line:</strong> Start with “PRIVACY:” or “ACCOUNT DELETION:”</p>
          <p className="mt-2"><strong>Response time:</strong> We reply to questions {SUPPORT_REPLY_TIME}. Requests to access, correct or delete your data get a response {DATA_REQUEST_DEADLINE}.</p>
        </section>

        <section>
          <h2 className={h2}>More information</h2>
          <ul className="space-y-2">
            <li><Link href="/privacy">Privacy Policy</Link> - How we collect and use your data</li>
            <li><Link href="/terms">Terms of Service</Link> - Our full terms and conditions</li>
            <li><strong>Email:</strong> <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> - Contact us anytime</li>
          </ul>
        </section>
      </div>
    </LegalShell>
  );
}

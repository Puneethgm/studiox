'use client';

// The public payment page (screen 47). One component; each route picks its mode. The URLs can't change: the backend sends them.
//
//   Route                                    Mode      Notes
//   /trial-details/[leadId]?studio=          trial     with ?planId= → plan
//   /plan-details/[leadId]?studio=&planId=   plan      without planId → trial
//   /trial-details/studio/[studioSlug]       signup    creates the lead on pay
//   /trial-details/preview?studio=           preview   payments off
//
// The business's canvas is theirs (./_payment/Canvas). The platform owns the frame around it, the safety net, the states
// and what happens after paying.
import { CardNumberElement, Elements, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import { AlertCircle, Eye, Lock } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { brandColor, readableOn } from '@/lib/brand';
import { brandInitials } from '@/lib/color';
import { formatMinor } from '@/lib/money';
import type { PublicPlan, PublicStudio } from '@/lib/public';
import { loadTagManager, trackingFor } from '@/lib/publicTracking';
import { defaultTrialPageBackground, defaultTrialPageBlocks } from '@/lib/trialPageDefaults';
import type { PageBackground, PageBlock, TrialPageLayout } from '@/lib/types';
import { PublicFrame } from '@/app/l/[studioSlug]/[campaignSlug]/frame';
import { zoneOrUndefined } from '@/app/admin/social-planner/zone';
import { Canvas, type Details } from '../_payment/Canvas';
import { PaidCard, SkeletonCard, StateCard } from '../_payment/Cards';
import { detailErrors, httpsUrl, MESSAGES, trialAmount, withSafetyNet, type DetailErrors, type LeadInfo, type PayMode } from '../_payment/logic';
import { PhoneDialog } from '../_payment/PhoneDialog';
import { normalizeSlots, slotDays } from '../_payment/slots';

const DEMO = process.env.NEXT_PUBLIC_MOCK_MODE === '1';
/** Geist inside Stripe's card boxes, which are in Stripe's own frames. */
const STRIPE_FONTS = { fonts: [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Geist&display=swap' }] };

export interface PaymentPageProps {
  mode: PayMode;
  /** trial and plan */
  leadId?: string;
  /** From ?studio= (or the signup link's path). */
  studioSlug?: string;
  /** plan */
  planId?: string;
}

interface Ready {
  at: 'ready';
  slug: string;
  studio: PublicStudio;
  lead: LeadInfo | null;
  plan?: PublicPlan;
  blocks: PageBlock[];
  background: PageBackground;
}
type Load = { at: 'loading' } | { at: 'link'; business?: string; studio?: PublicStudio } | { at: 'failed'; error: Error } | Ready;

const enc = encodeURIComponent;

async function load({ mode, leadId, studioSlug, planId }: PaymentPageProps): Promise<Load> {
  // Demo mode answers these calls in the browser. Loaded only then, so the demo data stays out of the real page.
  if (DEMO) await import('@/lib/mock/installMockFetch');

  let lead: LeadInfo | null = null;
  if (mode === 'trial' || mode === 'plan') {
    const res = await fetch(`/api/v1/public/leads/${enc(leadId ?? '')}/trial-checkout${mode === 'plan' ? '?mode=plan' : ''}`).catch(() => null);
    lead = res?.ok ? ((await res.json().catch(() => null)) as LeadInfo | null) : null;
    if (!lead) return { at: 'link' };
  }

  // The lead answer isn't documented to name the business's slug. If it does, a link without ?studio= works.
  const slug = studioSlug || lead?.studioSlug || '';
  if (!slug) return { at: 'link', business: lead?.studioName };

  const base = `/api/v1/public/studios/${enc(slug)}`;
  const [studioRes, layoutRes] = await Promise.all([fetch(base), fetch(`${base}/trial-page-layout`).catch(() => null)]);
  if (studioRes.status === 404) return { at: 'link', business: lead?.studioName };
  if (!studioRes.ok) throw new Error(`API ${studioRes.status}`);
  const studio = (await studioRes.json()) as PublicStudio;
  if (!studio?.name) return { at: 'link', business: lead?.studioName };

  let plan: PublicPlan | undefined;
  if (mode === 'plan') {
    const res = await fetch(`${base}/plans`);
    if (!res.ok) throw new Error(`API ${res.status}`);
    plan = ((await res.json()) as { plans?: PublicPlan[] }).plans?.find((p) => p.id === planId);
    if (!plan) return { at: 'link', business: studio.name, studio };
  }

  // A business that never saved a page (or a failed read) gets the default one.
  const saved = layoutRes?.ok ? ((await layoutRes.json().catch(() => null)) as TrialPageLayout | null) : null;
  return {
    at: 'ready', slug, studio, lead, plan,
    blocks: saved?.blocks?.length ? saved.blocks : defaultTrialPageBlocks(studio.brandColor),
    background: saved?.background ?? defaultTrialPageBackground(),
  };
}

/** The frame around whatever is on the page: paper with the business's colour, its logo and name, and the footer. */
function Frame({ studio, preview, children }: { studio?: PublicStudio; preview: boolean; children: ReactNode }) {
  const brand = studio ? brandColor(studio.brandColor) : undefined;
  return (
    <PublicFrame brand={brand}>
      <div className="mx-auto w-full px-4 pt-5 min-[480px]:max-w-[470px] min-[480px]:pt-8">
        {preview && (
          <p className="mb-4 flex items-start gap-2.5 rounded-[12px] bg-site-butter px-3.5 py-3 text-[14px] leading-5">
            <Eye aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            Preview. This is how your page looks to customers. Payments are turned off here.
          </p>
        )}
        {studio && brand && (
          <div className="mb-4 flex items-center justify-center gap-2.5">
            <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-[8px] text-[13px] font-medium leading-none" style={{ background: brand, color: readableOn(brand) }}>
              {studio.logoUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={studio.logoUrl} alt="" className="h-full w-full object-cover" />
                : brandInitials(studio.name)}
            </span>
            <p className="min-w-0 text-[15px] font-medium leading-5 [overflow-wrap:anywhere]">{studio.name}</p>
          </div>
        )}
        {children}
      </div>
    </PublicFrame>
  );
}

class PayError extends Error {}

const post = (url: string, body?: unknown) =>
  fetch(url, { method: 'POST', ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
const answer = async <T,>(res: Response) => (await res.json().catch(() => null)) as T | null;
const serverSaid = async (res: Response, otherwise: string) => (await answer<{ error?: string }>(res))?.error || otherwise;

interface Paid { leadId: string; paymentIntentId?: string }

/** The canvas and the payment. Lives inside Stripe's <Elements>. */
function Checkout({ mode, leadId, planId, page, onPaid }: PaymentPageProps & { page: Ready; onPaid: (paid: Paid) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const { slug, studio, lead, plan } = page;
  const brand = brandColor(studio.brandColor);
  const amount = formatMinor(plan ? plan.priceSgd : trialAmount(studio.trialAmountSgd), studio.currency);

  const net = useMemo(() => withSafetyNet(page.blocks, mode, brand), [page.blocks, mode, brand]);
  useEffect(() => {
    if (net.added.length && process.env.NODE_ENV !== 'production') {
      console.warn(`Payment page for “${slug}”: the saved layout has no ${net.added.join(', ')}. Added after the last block.`);
    }
  }, [net, slug]);

  const [values, setValues] = useState<Details>({ name: mode === 'preview' ? 'Preview User' : lead?.leadName ?? '', email: '', gender: '', dateOfBirth: '' });
  const [errors, setErrors] = useState<DetailErrors>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [askPhone, setAskPhone] = useState(false);
  const phone = useRef('');
  const paying = useRef(false); // a second click lands before `busy` has re-rendered
  const signedUp = useRef<{ details: string; leadId: string } | null>(null);
  const fields = useRef<{ name?: HTMLInputElement | null; email?: HTMLInputElement | null }>({});

  function change(key: keyof Details, value: string) {
    const next = { ...values, [key]: value };
    setValues(next);
    // A message goes as soon as its field becomes valid.
    if ((key === 'name' || key === 'email') && errors[key] && !detailErrors(next.name, next.email)[key]) setErrors((x) => ({ ...x, [key]: undefined }));
  }

  function onPay() {
    if (paying.current) return;
    setError('');
    if (mode === 'preview') return setError(MESSAGES.preview);
    const wrong = detailErrors(values.name, values.email);
    setErrors(wrong);
    const first = wrong.name ? 'name' : wrong.email ? 'email' : null;
    if (first) return fields.current[first]?.focus();
    if (mode === 'signup') return setAskPhone(true);
    void pay();
  }

  /** Saves the details, starts the payment and confirms the card. Throws a PayError with the message to show. */
  async function charge(): Promise<Paid> {
    const details = { fullName: values.name.trim(), email: values.email.trim(), gender: values.gender, dateOfBirth: values.dateOfBirth };
    let id = leadId ?? '';
    if (mode === 'signup') {
      const signup = { ...details, phone: phone.current };
      const key = JSON.stringify(signup);
      // Trying again after a refused card, with nothing changed, must not create a second lead.
      if (signedUp.current?.details === key) {
        id = signedUp.current.leadId;
      } else {
        const res = await post(`/api/v1/public/studios/${enc(slug)}/trial-signup`, signup);
        if (!res.ok) throw new PayError(await serverSaid(res, MESSAGES.details));
        id = (await answer<{ leadId?: string }>(res))?.leadId ?? '';
        if (!id) throw new PayError(MESSAGES.details);
        signedUp.current = { details: key, leadId: id };
      }
    } else {
      const res = await post(`/api/v1/public/leads/${enc(id)}/trial-checkout`, details);
      if (!res.ok) throw new PayError(MESSAGES.details); // the business must have these before any money moves
    }

    const intent = mode === 'plan'
      ? await post(`/api/v1/public/leads/${enc(id)}/plan-payment-intent`, { planId })
      : await post(`/api/v1/public/leads/${enc(id)}/trial-payment-intent`);
    if (!intent.ok) throw new PayError(await serverSaid(intent, MESSAGES.intent));
    const clientSecret = (await answer<{ clientSecret?: string }>(intent))?.clientSecret;
    if (!clientSecret) throw new PayError(MESSAGES.intent);

    if (DEMO) {
      // Demo mode only: no card is charged. An email containing "decline" is refused.
      await new Promise((r) => setTimeout(r, 800));
      if (/decline/i.test(details.email)) throw new PayError('Your card was declined.');
      return { leadId: id, paymentIntentId: clientSecret.split('_secret_')[0] };
    }
    const card = elements?.getElement(CardNumberElement);
    if (!stripe || !card) throw new PayError(MESSAGES.notReady);
    const result = await stripe.confirmCardPayment(clientSecret, { payment_method: { card, billing_details: { name: details.fullName, email: details.email } } });
    if (result.error) throw new PayError(result.error.message || MESSAGES.declined);
    return { leadId: id, paymentIntentId: result.paymentIntent?.id };
  }

  async function pay() {
    if (paying.current) return;
    if (!DEMO && (!stripe || !elements)) return setError(MESSAGES.notReady);
    paying.current = true;
    setBusy(true);
    setError('');
    try {
      onPaid(await charge());
    } catch (e) {
      setError(e instanceof PayError ? e.message : MESSAGES.network);
      paying.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <div className="min-[480px]:rounded-[24px] min-[480px]:bg-white min-[480px]:p-6 min-[480px]:shadow-[0_1px_2px_rgba(3,3,2,.04),0_20px_48px_-20px_rgba(3,3,2,.18)]">
        <Canvas
          blocks={net.blocks}
          background={page.background}
          brand={brand}
          amount={amount}
          amountLabel={plan?.planName}
          values={values}
          onChange={change}
          errors={errors}
          fieldRef={(key, el) => { fields.current[key] = el; }}
          busy={busy}
          onPay={onPay}
        />
      </div>
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 rounded-[12px] border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[14px] leading-5 text-rose-800">
          <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </p>
      )}
      <p className="mt-4 flex items-center justify-center gap-1.5 text-[12px] leading-4 text-[#6B6862]">
        <Lock aria-hidden="true" className="h-3.5 w-3.5" />
        Secure payment by Stripe
      </p>
      {askPhone && (
        <PhoneDialog
          business={studio.name}
          brand={brand}
          initial={phone.current}
          onCancel={() => setAskPhone(false)}
          onContinue={(value) => { phone.current = value; setAskPhone(false); void pay(); }}
        />
      )}
    </>
  );
}

export function PaymentPage(props: PaymentPageProps) {
  const { mode, leadId, studioSlug, planId } = props;
  const [state, setState] = useState<Load>({ at: 'loading' });
  const [paid, setPaid] = useState<Paid | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string>();

  useEffect(() => {
    let live = true;
    setState({ at: 'loading' });
    load({ mode, leadId, studioSlug, planId }).then(
      (next) => live && setState(next),
      (e) => live && setState({ at: 'failed', error: e instanceof Error ? e : new Error('Request failed') }),
    );
    return () => { live = false; };
  }, [mode, leadId, studioSlug, planId]);

  const ready = state.at === 'ready' ? state : null;
  const slug = ready?.slug ?? studioSlug ?? '';

  // Ad tracking for the businesses that asked for it (lib/publicTracking.ts), on all four routes.
  useEffect(() => {
    const tracking = trackingFor(slug);
    if (tracking) loadTagManager(tracking.gtmId);
  }, [slug]);

  // The receipt is a bonus: without one (or on any failure) there is simply no link.
  useEffect(() => {
    if (!paid?.paymentIntentId || !slug) return;
    let live = true;
    window.scrollTo(0, 0);
    fetch(`/api/v1/public/studios/${enc(slug)}/payment-receipt/${enc(paid.paymentIntentId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { receiptUrl?: unknown } | null) => { if (live) setReceiptUrl(httpsUrl(d?.receiptUrl)); })
      .catch(() => {});
    return () => { live = false; };
  }, [paid, slug]);

  const key = ready?.studio.stripePublishableKey;
  const stripe = useMemo(() => (key ? loadStripe(key).catch(() => null) : null), [key]);

  const zone = zoneOrUndefined(ready?.studio.availabilityTimezone);
  const days = useMemo(() => (ready ? slotDays(normalizeSlots(ready.studio.availabilitySlots), zone) : []), [ready, zone]);

  // Server and network failures go to the public error page ("Something went wrong" and Try again).
  if (state.at === 'failed') throw state.error;

  if (state.at === 'loading') return <Frame preview={mode === 'preview'}><SkeletonCard /></Frame>;

  if (state.at === 'link') {
    return (
      <Frame studio={state.studio} preview={mode === 'preview'}>
        <StateCard title="This link isn’t working" body={`Ask ${state.business || 'the business'} for a new link.`} />
      </Frame>
    );
  }

  const { studio, lead, plan } = state;
  const business = studio.name;
  const frame = (children: ReactNode) => <Frame studio={studio} preview={mode === 'preview'}>{children}</Frame>;

  if (paid || lead?.alreadyPurchased) {
    const already = !paid;
    const sentence = plan
      ? `Your ${plan.planName} plan at ${business} is ${already ? 'already ' : ''}active.`
      : `Your trial at ${business} is ${already ? 'already ' : ''}paid.`;
    return frame(
      <PaidCard
        already={already}
        sentence={sentence}
        business={business}
        brand={brandColor(studio.brandColor)}
        leadId={paid?.leadId ?? leadId ?? ''}
        days={already && lead?.trialSlot ? [] : days}
        zone={zone}
        receiptUrl={receiptUrl}
      />,
    );
  }

  if (!key || !stripe) {
    return frame(
      <StateCard
        title="Online payments aren’t set up yet"
        body={mode === 'preview' ? 'Connect Stripe in Settings › Payments to take payments on this page.' : `Contact ${business} to book your trial.`}
      />,
    );
  }

  return frame(
    <Elements stripe={stripe} options={STRIPE_FONTS}>
      <Checkout {...props} page={state} onPaid={setPaid} />
    </Elements>,
  );
}

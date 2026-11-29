'use client';

// The business's own page: the blocks, colours, fonts and pictures saved by the page builder (screen 36). From 422px the
// window it is drawn at its native 390px; narrower, the blocks flow into one column in reading order at full size.
// Nothing is ever scaled like a picture. Platform-fixed: field labels, input shape and focus, and readable button text.
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CardCvcElement, CardExpiryElement, CardNumberElement } from '@stripe/react-stripe-js';
import { ChevronDown, Loader2 } from 'lucide-react';
import { readableOn } from '@/lib/brand';
import { cn } from '@/lib/cn';
import { CANVAS_WIDTH, payLabel, textFont } from '@/lib/trialPageDefaults';
import type {
  AmountBlockContent, FieldBlockContent, ImageBlockContent, PageBackground, PageBlock, PayButtonBlockContent,
  TextBlockContent, VideoBlockContent,
} from '@/lib/types';
import { pushDown, readingOrder, type DetailErrors } from './logic';

export interface Details { name: string; email: string; gender: string; dateOfBirth: string }

const FIELD_KEY: Record<'name_field' | 'email_field' | 'gender_field' | 'dob_field', keyof Details> = {
  name_field: 'name', email_field: 'email', gender_field: 'gender', dob_field: 'dateOfBirth',
};

const NARROW = '(max-width: 421.98px)';
const subscribe = (onChange: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener('change', onChange);
  return () => m.removeEventListener('change', onChange);
};
const useNarrow = () => useSyncExternalStore(subscribe, () => window.matchMedia(NARROW).matches, () => false);

const BOX = 'h-10 w-full rounded-[8px] border border-[#030302]/[.14] px-3';
const INPUT = cn(BOX, 'shrink-0 text-[15px] outline-none focus:border-[#030302] focus:ring-1 focus:ring-[#030302] disabled:opacity-60 aria-[invalid=true]:border-red-600');
const CARD_BOX = cn(BOX, 'flex items-center bg-white [&:has(.StripeElement--focus)]:border-[#030302] [&:has(.StripeElement--focus)]:ring-1 [&:has(.StripeElement--focus)]:ring-[#030302] [&:has(.StripeElement--invalid)]:border-red-600');
const ERROR = 'pt-1 text-[12px] leading-4 text-red-700';
const CARD_STYLE = {
  base: { fontSize: '15px', color: '#030302', fontFamily: 'Geist, ui-sans-serif, system-ui, sans-serif', '::placeholder': { color: '#8a867f' } },
  invalid: { color: '#b91c1c' },
};

function CardFields({ disabled }: { disabled: boolean }) {
  // Stripe's own message for each of the three boxes; the first one shows under them.
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const heard = (key: string) => (e: { error?: { message: string } }) => setErrors((x) => ({ ...x, [key]: e.error?.message }));
  const message = errors.number ?? errors.expiry ?? errors.cvc;
  const options = { style: CARD_STYLE, disabled };
  return (
    <div className="space-y-2">
      <div className={CARD_BOX}><CardNumberElement className="w-full" options={{ ...options, showIcon: true, placeholder: 'Card number' }} onChange={heard('number')} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div className={CARD_BOX}><CardExpiryElement className="w-full" options={options} onChange={heard('expiry')} /></div>
        <div className={CARD_BOX}><CardCvcElement className="w-full" options={{ ...options, placeholder: 'CVC' }} onChange={heard('cvc')} /></div>
      </div>
      {message && <p role="alert" className="text-[12px] leading-4 text-red-700">{message}</p>}
    </div>
  );
}

export function Canvas({
  blocks, background, brand, amount, amountLabel, values, onChange, errors, fieldRef, busy, onPay,
}: {
  blocks: PageBlock[];
  background: PageBackground;
  brand: string;
  amount: string | null;
  /** Plan mode: the plan's name replaces the amount block's own label. */
  amountLabel?: string;
  values: Details;
  onChange: (key: keyof Details, value: string) => void;
  errors: DetailErrors;
  fieldRef: (key: 'name' | 'email', el: HTMLInputElement | null) => void;
  busy: boolean;
  onPay: () => void;
}) {
  const narrow = useNarrow();
  const box = useRef<HTMLDivElement>(null);
  const [growth, setGrowth] = useState<Record<string, number>>({});

  // How much taller than its saved height each growable block really is (long text, a message under a field).
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || narrow) return;
    const nodes = Array.from(el.querySelectorAll<HTMLElement>('[data-grow]'));
    const measure = () => {
      const next: Record<string, number> = {};
      for (const n of nodes) {
        const more = n.offsetHeight - Number(n.dataset.base);
        if (more > 0) next[n.dataset.grow!] = more;
      }
      setGrowth((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure); // fonts arrive late, and card messages come and go
    nodes.forEach((n) => ro.observe(n));
    return () => ro.disconnect();
  });

  const ordered = readingOrder(blocks).filter((b) => !((b.type === 'image' || b.type === 'video') && !(b.content as ImageBlockContent).url));
  const layout = pushDown(blocks, narrow ? {} : growth);

  function field(b: PageBlock) {
    const c = b.content as FieldBlockContent;
    const key = FIELD_KEY[b.type as keyof typeof FIELD_KEY];
    const id = `pay-${b.id}`;
    const error = key === 'name' ? errors.name : key === 'email' ? errors.email : undefined;
    const shared = {
      id, disabled: busy, value: values[key],
      style: { backgroundColor: c.backgroundColor ?? '#ffffff', color: c.textColor ?? '#030302' },
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? `${id}-error` : undefined,
    };
    return (
      <>
        <div className="flex h-full flex-col justify-center gap-1.5">
          <label htmlFor={id} className="shrink-0 truncate text-[12px] font-medium leading-4" style={{ color: c.labelColor ?? '#4a4742' }}>{c.label}</label>
          {key === 'gender' ? (
            <div className="relative shrink-0">
              <select {...shared} className={cn(INPUT, 'appearance-none pr-9')} onChange={(e) => onChange(key, e.target.value)}>
                <option value="">Prefer not to say</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: c.textColor ?? '#030302' }} />
            </div>
          ) : (
            <input
              {...shared}
              ref={key === 'name' || key === 'email' ? (el) => fieldRef(key, el) : undefined}
              type={key === 'email' ? 'email' : key === 'dateOfBirth' ? 'date' : 'text'}
              autoComplete={key === 'name' ? 'name' : key === 'email' ? 'email' : 'bday'}
              required={key === 'name' || key === 'email'}
              className={cn(INPUT, 'block min-w-0')}
              onChange={(e) => onChange(key, e.target.value)}
            />
          )}
        </div>
        {error && <p id={`${id}-error`} role="alert" data-grow={b.id} data-base="0" className={cn(ERROR, !narrow && 'absolute inset-x-0 top-full')}>{error}</p>}
      </>
    );
  }

  function content(b: PageBlock) {
    switch (b.type) {
      case 'text': {
        const c = b.content as TextBlockContent;
        return (
          <div
            data-grow={b.id}
            data-base={b.height}
            className="[overflow-wrap:anywhere]"
            style={{
              minHeight: narrow ? undefined : b.height,
              fontSize: c.fontSize,
              lineHeight: 1.3,
              color: c.color,
              fontWeight: c.weight === 'bold' ? 700 : 400,
              fontStyle: c.italic ? 'italic' : 'normal',
              textDecoration: c.underline ? 'underline' : 'none',
              textAlign: c.align ?? 'left',
              fontFamily: textFont(b.id, c.fontFamily),
            }}
          >
            {c.text}
          </div>
        );
      }
      case 'image':
        // eslint-disable-next-line @next/next/no-img-element
        return <img src={(b.content as ImageBlockContent).url} alt="" className="h-full w-full rounded-lg object-cover" />;
      case 'video':
        return <video src={(b.content as VideoBlockContent).url} autoPlay muted loop playsInline className="h-full w-full rounded-lg object-cover" />;
      case 'name_field':
      case 'email_field':
      case 'gender_field':
      case 'dob_field':
        return field(b);
      case 'amount_display': {
        const c = b.content as AmountBlockContent;
        return (
          <div className="flex h-full min-h-[40px] items-center justify-between gap-3 rounded-[8px] border border-[#030302]/[.1] px-3" style={{ backgroundColor: c.backgroundColor ?? '#ffffff' }}>
            <span className="min-w-0 truncate text-[13px] font-medium" style={{ color: c.labelColor ?? '#6b6862' }}>{amountLabel ?? c.label}</span>
            <span className="shrink-0 text-[15px] font-semibold tabular-nums" style={{ color: c.textColor ?? '#030302' }}>{amount ?? '—'}</span>
          </div>
        );
      }
      case 'card_fields':
        return <div data-grow={b.id} data-base={b.height}><CardFields disabled={busy} /></div>;
      case 'pay_button': {
        const c = b.content as PayButtonBlockContent;
        const color = c.color || brand;
        return (
          <button
            type="button"
            onClick={onPay}
            disabled={busy}
            aria-busy={busy}
            className="flex h-full w-full items-center justify-center gap-2 rounded-[8px] px-3 text-[15px] font-semibold transition-opacity hover:opacity-[.92] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#030302] focus-visible:ring-offset-2 disabled:cursor-progress disabled:opacity-80"
            style={{ background: color, color: readableOn(color) }}
          >
            {busy && <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />}
            <span className="truncate">{busy ? 'Paying…' : payLabel(c.label, amount)}</span>
          </button>
        );
      }
      default:
        return null;
    }
  }

  /** A block's place in the single column: full width, at its real size. */
  const flowStyle = (b: PageBlock): React.CSSProperties | undefined =>
    b.type === 'image' || b.type === 'video' ? { aspectRatio: `${b.width} / ${b.height}` }
      : b.type === 'pay_button' || b.type === 'amount_display' ? { height: Math.max(44, b.height) }
        : undefined;

  const paint: React.CSSProperties = {
    backgroundColor: background.color,
    backgroundImage: background.imageUrl ? `url(${JSON.stringify(background.imageUrl)})` : undefined,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
  };

  return (
    <div
      ref={box}
      data-canvas={narrow ? 'flow' : 'native'}
      className={narrow ? '-mx-4 flex flex-col gap-3 px-4 py-4' : 'relative mx-auto overflow-hidden rounded-[16px]'}
      style={narrow ? paint : { ...paint, width: CANVAS_WIDTH, height: layout.height }}
    >
      {ordered.map((b) => (
        <div
          key={b.id}
          data-block={b.type}
          className={narrow ? 'min-w-0' : 'absolute'}
          style={narrow ? flowStyle(b) : {
            left: b.x, top: layout.tops[b.id], width: b.width, zIndex: b.zIndex,
            ...(b.type === 'text' || b.type === 'card_fields' ? { minHeight: b.height } : { height: b.height }),
          }}
        >
          {content(b)}
        </div>
      ))}
    </div>
  );
}

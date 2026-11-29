'use client';

import { useId, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { readableOn } from '@/lib/brand';
import { fieldError } from '@/app/l/[studioSlug]/[campaignSlug]/leadRules';

const BUTTON = 'inline-flex h-10 items-center justify-center rounded-[10px] px-4 text-[14px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#030302] focus-visible:ring-offset-2';

/** The static signup link asks for a phone number once, just before paying. Mounted only while open. */
export function PhoneDialog({ business, brand, initial, onCancel, onContinue }: {
  business: string;
  brand: string;
  initial: string;
  onCancel: () => void;
  onContinue: (phone: string) => void;
}) {
  const id = useId();
  const [phone, setPhone] = useState(initial);
  const [error, setError] = useState<string>();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const wrong = fieldError('phone', phone); // the same check as the campaign page's form (screen 44)
    if (wrong) return setError(wrong);
    onContinue(phone.trim());
  }

  return (
    <Dialog open onClose={onCancel} widthClassName="max-w-[360px]" label="One last thing">
      <form onSubmit={submit} noValidate className="font-site p-6 text-[#030302]">
        <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.015em]">One last thing</h2>
        <label htmlFor={id} className="mt-2 block text-[14px] leading-5 text-[#6B6862]">What’s your phone number? {business} will use it to confirm your trial.</label>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          autoFocus
          placeholder="Your phone number"
          value={phone}
          onChange={(e) => { setPhone(e.target.value); if (error && !fieldError('phone', e.target.value)) setError(undefined); }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-3 block h-11 w-full rounded-[8px] border border-[#030302]/[.14] bg-white px-3 text-[15px] outline-none focus:border-[#030302] focus:ring-1 focus:ring-[#030302] aria-[invalid=true]:border-red-600"
        />
        {error && <p id={`${id}-error`} role="alert" className="pt-1.5 text-[12px] leading-4 text-red-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={`${BUTTON} border border-[#030302]/[.14] bg-white hover:border-[#030302]/30`}>Cancel</button>
          <button type="submit" className={`${BUTTON} hover:opacity-[.92]`} style={{ background: brand, color: readableOn(brand) }}>Continue</button>
        </div>
      </form>
    </Dialog>
  );
}

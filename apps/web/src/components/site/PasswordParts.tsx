'use client';

import { Check, Eye, EyeOff } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Label } from '@/components/ui/Label';
import { cn } from '@/lib/cn';
import { AUTH_INPUT, AUTH_INPUT_INVALID, AUTH_LABEL } from '@/components/site/AuthCardParts';

// The password field and rules list of the public cards (reset password, onboarding).
// What the app knows about its password rules: at least 8 characters (the sign-in lockout, Settings > Security and the
// demo API all say so). The API may add more; its messages show under the field.
const RULES = [{ id: 'length', label: 'At least 8 characters', met: (p: string) => p.length >= 8 }];

export const passwordRulesMet = (p: string) => RULES.every((r) => r.met(p));

/** Live rules list: each rule ticks mint as it is met; after a failed send the unmet ones turn red. */
export function PasswordRules({ id, value, showErrors }: { id: string; value: string; showErrors: boolean }) {
  return (
    <ul id={id} className="space-y-1.5 pt-0.5">
      {RULES.map((r) => {
        const met = r.met(value);
        return (
          <li key={r.id} className={cn('flex items-center gap-2 text-[13px]', met ? 'text-slate-600' : showErrors ? 'text-red-600' : 'text-slate-500')}>
            <span aria-hidden className={cn('grid h-4 w-4 shrink-0 place-items-center rounded-full', met ? 'bg-site-mint text-emerald-800' : showErrors ? 'border border-red-400' : 'border border-slate-300')}>
              {met && <Check className="h-3 w-3" strokeWidth={2.5} />}
            </span>
            <span><span className="sr-only">{met ? 'Met: ' : 'Not met: '}</span>{r.label}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** A password field with its own show/hide button (`toggleLabel` completes "Show …" / "Hide …"). */
export function PasswordField({ id, label, value, onChange, onBlur, show, onToggle, toggleLabel, invalid, describedBy, disabled, children }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  show: boolean;
  onToggle: () => void;
  toggleLabel: string;
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  /** Hints and errors that sit under the field. */
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-2.5">
      <Label htmlFor={id} className={AUTH_LABEL}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          autoComplete="new-password"
          required
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder="••••••••"
          invalid={invalid}
          aria-describedby={describedBy}
          className={cn(AUTH_INPUT, 'pr-12', invalid && AUTH_INPUT_INVALID)}
        />
        <button
          type="button"
          aria-label={`${show ? 'Hide' : 'Show'} ${toggleLabel}`}
          className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-site-ink"
          onClick={onToggle}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {children}
    </div>
  );
}

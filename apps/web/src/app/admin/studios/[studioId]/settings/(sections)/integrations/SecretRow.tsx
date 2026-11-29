'use client';

import { useState, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field, TextField, type TextFieldProps } from '@/components/ui/Field';
import { IconButton } from '@/components/ui/IconButton';

/** A 36px password field with an eye toggle. `toggleName` makes the button's label unique ("Show Meta app secret"); `onCancel` adds a Cancel button. */
export function SecretInput({ toggleName, onCancel, ...props }: Omit<TextFieldProps, 'type' | 'prefix' | 'suffix' | 'fieldSize'> & { toggleName: string; onCancel?: () => void }) {
  const [show, setShow] = useState(false);
  return (
    <TextField
      autoComplete="new-password"
      spellCheck={false}
      {...props}
      type={show ? 'text' : 'password'}
      fieldSize="dense"
      suffix={
        <>
          <IconButton label={`${show ? 'Hide' : 'Show'} ${toggleName}`} className={onCancel ? undefined : 'mr-0.5'} onClick={() => setShow((v) => !v)}>
            {show ? <EyeOff /> : <Eye />}
          </IconButton>
          {onCancel && <Button type="button" variant="ghost" size="sm" className="mr-0.5" onClick={onCancel}>Cancel</Button>}
        </>
      }
    />
  );
}

/**
 * A secret in a form card. Once one is saved it shows as "Saved ••••" with a Replace button: the value is never sent back to
 * the browser. Replace opens an empty field; an empty value means "keep the saved one". Give the card a new `key` after a save.
 */
export function SecretRow({ label, saved, value, onChange, error, hint, placeholder }: {
  label: string; saved: boolean; value: string; onChange: (value: string) => void; error?: string; hint?: ReactNode; placeholder?: string;
}) {
  const [replacing, setReplacing] = useState(false);
  const editing = !saved || replacing || value !== '';
  return (
    <Field label={label} hint={hint} error={error}>
      {(id, describedBy) => editing ? (
        <SecretInput
          id={id} aria-describedby={describedBy} value={value} onChange={(e) => onChange(e.target.value)} invalid={!!error}
          placeholder={placeholder} autoFocus={replacing} toggleName={label.toLowerCase()}
          onCancel={saved ? () => { onChange(''); setReplacing(false); } : undefined}
        />
      ) : (
        <TextField
          id={id} aria-describedby={describedBy} readOnly fieldSize="dense" value="Saved ••••"
          suffix={<Button type="button" variant="ghost" size="sm" className="mr-0.5" aria-label={`Replace ${label.toLowerCase()}`} onClick={() => setReplacing(true)}>Replace</Button>}
        />
      )}
    </Field>
  );
}

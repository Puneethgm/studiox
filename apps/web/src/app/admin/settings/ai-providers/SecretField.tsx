'use client';

import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { IconButton } from '@/components/ui/IconButton';
import { TextField, type TextFieldProps } from '@/components/ui/Field';

/** A 36px password field with an eye toggle that shows / hides what was typed. */
export function SecretField(props: Omit<TextFieldProps, 'type' | 'prefix' | 'suffix' | 'fieldSize'>) {
  const [show, setShow] = useState(false);
  return (
    <TextField
      autoComplete="new-password"
      spellCheck={false}
      {...props}
      type={show ? 'text' : 'password'}
      fieldSize="dense"
      suffix={
        <IconButton label={show ? 'Hide key' : 'Show key'} className="mr-0.5" onClick={() => setShow((v) => !v)}>
          {show ? <EyeOff /> : <Eye />}
        </IconButton>
      }
    />
  );
}

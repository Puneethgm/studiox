'use client';

import { useEffect, useState } from 'react';
import { greetingFor } from '@/lib/datetime';

/** "Good morning, Demo. …" on the visitor's own clock. The server can't know that hour, so it renders "Welcome back" until mount. */
export function Greeting({ name, rest }: { name: string; rest: string }) {
  const [hello, setHello] = useState('Welcome back');
  useEffect(() => setHello(greetingFor(new Date().getHours())), []);
  return (
    <h2 className="mt-1 font-display text-[28px] font-normal leading-[1.15] tracking-[-0.02em] text-site-ink2 sm:text-[30px] min-[1440px]:text-[36px]">
      {hello}{name ? `, ${name}` : ''}. {rest}
    </h2>
  );
}

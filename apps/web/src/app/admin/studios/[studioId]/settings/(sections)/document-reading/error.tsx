'use client';

import { SectionError } from '../messaging/SectionError';

export default function DocumentReadingError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <SectionError title="Document reading didn’t load" {...props} />;
}

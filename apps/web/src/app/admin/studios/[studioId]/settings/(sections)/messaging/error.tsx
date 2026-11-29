'use client';

import { SectionError } from './SectionError';

export default function MessagingError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <SectionError title="Messages and AI timing didn’t load" {...props} />;
}

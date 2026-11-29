'use client';

import { SectionError } from '../messaging/SectionError';

export default function IntegrationsError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <SectionError title="Integrations didn’t load" {...props} />;
}

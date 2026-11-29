import { serverFetch } from '@/lib/auth';
import { GoogleSheetsClient, type CredsStatus } from './GoogleSheetsClient';

// A failed load throws to this section's error.tsx.
export default async function GoogleSheetsPage() {
  const status = await serverFetch<CredsStatus>('/api/v1/admin/google-credentials');
  return <GoogleSheetsClient initial={status} />;
}

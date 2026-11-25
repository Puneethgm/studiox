import PaymentsClient from '@/components/PaymentsClient';

export const metadata = {
  title: 'Platform Payments | 1herosocial.ai',
};

// The title already shows in the top bar's own row (same row as the
// profile menu) — see Topbar in AppShell.tsx, which maps /admin/payments
// to the CreditCard icon + "Payments" label. No second, duplicate header
// block here, matching the Studios/Settings pages.
export default function SuperAdminPaymentsPage() {
  return (
    <div className="space-y-6">
      <p className="text-xs text-[var(--text-secondary)] font-semibold">
        Aggregate invoice monitoring and gateway integrations for all platform studios
      </p>
      <PaymentsClient studioId="global" />
    </div>
  );
}

import { Building2, CalendarClock, CreditCard, Gift, LayoutTemplate, Plug, ScanText, Sheet, Tag, Timer } from 'lucide-react';
import type { SettingsSection } from '@/app/admin/settings/sections';

/** The business Settings sections, in menu order. The slug is the route: /admin/studios/{id}/settings/{slug}. */
export const BUSINESS_SETTINGS_SECTIONS: SettingsSection[] = [
  { slug: 'general', label: 'General', icon: Building2 },
  { slug: 'plans', label: 'Plans', icon: Tag },
  { slug: 'offers', label: 'Offers', icon: Gift },
  { slug: 'availability', label: 'Opening hours', icon: CalendarClock },
  { slug: 'trial-page', label: 'Trial page', icon: LayoutTemplate },
  { slug: 'google-sheets', label: 'Google Sheets', icon: Sheet },
  { slug: 'integrations', label: 'Integrations', icon: Plug },
  { slug: 'messaging', label: 'Messages and AI timing', icon: Timer },
  { slug: 'document-reading', label: 'Document reading', icon: ScanText },
  { slug: 'billing', label: 'Billing', icon: CreditCard },
];

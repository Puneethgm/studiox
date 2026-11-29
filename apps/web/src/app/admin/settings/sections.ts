import { Bell, Bot, Sheet, Tag, ToggleLeft, type LucideIcon } from 'lucide-react';

export interface SettingsSection { slug: string; label: string; icon: LucideIcon }

export const SECTIONS: SettingsSection[] = [
  { slug: 'ai-providers', label: 'AI providers', icon: Bot },
  { slug: 'alerts', label: 'Alerts & budget', icon: Bell },
  { slug: 'ai-access', label: 'AI access', icon: ToggleLeft },
  { slug: 'plans', label: 'Plans & pricing', icon: Tag },
  { slug: 'google-sheets', label: 'Google Sheets sync', icon: Sheet },
];

import { serverFetch } from '@/lib/auth';
import type { Studio } from '@/lib/types';
import type { BirthdayTemplateData } from '../settings/actions';
import { TemplatesClient } from './TemplatesClient';

export const dynamic = 'force-dynamic';

export default async function TemplatesPage({
  params,
}: {
  params: Promise<{ studioId: string }>;
}) {
  const { studioId } = await params;
  const [studio, birthdayTemplate] = await Promise.all([
    serverFetch<Studio>(`/api/v1/me/studios/${studioId}`),
    serverFetch<BirthdayTemplateData>(`/api/v1/me/studios/${studioId}/birthday-template`),
  ]);

  return (
    <div className="space-y-4">
      <div className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500 px-2 leading-relaxed">
        Customize the automated messages sent to leads. Leave a template blank to use the default text.
      </div>
      <TemplatesClient studio={studio} birthdayTemplate={birthdayTemplate} />
    </div>
  );
}

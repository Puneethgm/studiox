'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Loader2, Upload, X } from 'lucide-react';
import { buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Field, TextField } from '@/components/ui/Field';
import { FileButton } from '@/components/ui/FileButton';
import { FormCard } from '@/components/ui/FormCard';
import { IconButton } from '@/components/ui/IconButton';
import { api, ApiError } from '@/lib/api';
import type { Studio } from '@/lib/types';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_BYTES = 10 * 1024 * 1024; // ponytail: matches the 10 MB limit the upload endpoint's error message names; unverified against the real API
const isLink = (v: string) => !v || /^(https?:\/\/|\/)/i.test(v);
const BAD_LINK = 'Enter a link that starts with https://';

type Media = { image: string; video: string };

/**
 * The studio is read here, in the browser, because the media card saves through the browser's api() (PATCH + CSRF):
 * reading and writing on the same side is what lets demo mode show a saved value again after you leave and come back.
 */
export function TrialPageClient({ studioId }: { studioId: string }) {
  const [state, setState] = useState<{ studio: Studio } | { error: Error } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setState(null);
    api<Studio>(`/api/v1/me/studios/${studioId}`).then(
      (studio) => live && setState({ studio }),
      (e) => live && setState({ error: e instanceof Error ? e : new Error('Request failed') }),
    );
    return () => { live = false; };
  }, [studioId, attempt]);

  if (!state) return <TrialPageSkeleton />;
  if ('error' in state) {
    return <Card><ErrorState compact error={state.error} onRetry={() => setAttempt((n) => n + 1)} title="Couldn’t load the trial page" /></Card>;
  }
  const { studio } = state;

  return (
    <div className="space-y-4">
      <Card serifTitle title="Trial page" subtitle="The page customers see when they book and pay for a trial.">
        <div className="flex flex-wrap gap-2">
          <Link href={`/admin/studios/${studioId}/settings/trial-page/edit`} className={buttonClass('primary', 'md')}>Edit trial page</Link>
          {studio.slug && (
            <a href={`/trial-details/preview?studio=${encodeURIComponent(studio.slug)}`} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'md')}>
              Preview
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
        </div>
      </Card>
      <PageMediaCard studioId={studioId} initial={{ image: studio.bookingHeroImageUrl ?? '', video: studio.bookingHeroVideoUrl ?? '' }} />
    </div>
  );
}

function PageMediaCard({ studioId, initial }: { studioId: string; initial: Media }) {
  return (
    <FormCard
      title="Page media"
      subtitle="A hero image or background video shown at the top of your trial page."
      initial={initial}
      validate={(v) => ({
        image: isLink(v.image.trim()) ? undefined : BAD_LINK,
        video: isLink(v.video.trim()) ? undefined : BAD_LINK,
      })}
      successMessage="Page media saved"
      onSave={async (v) => {
        try {
          await api(`/api/v1/me/studios/${studioId}`, { method: 'PATCH', json: { bookingHeroImageUrl: v.image.trim(), bookingHeroVideoUrl: v.video.trim() } });
          return { ok: true };
        } catch (e) {
          const details = e instanceof ApiError ? e.details : undefined;
          const fieldErrors: Record<string, string> = {};
          if (details?.bookingHeroImageUrl) fieldErrors.image = details.bookingHeroImageUrl;
          if (details?.bookingHeroVideoUrl) fieldErrors.video = details.bookingHeroVideoUrl;
          return { ok: false, error: e instanceof ApiError && !/^HTTP \d+$/.test(e.message) ? e.message : 'Couldn’t save. Try again.', fieldErrors };
        }
      }}
    >
      {({ values, set, errors }) => (
        <>
          <HeroImageField studioId={studioId} value={values.image} onChange={(url) => set('image', url)} error={errors.image} />
          <Field label="Background video URL" error={errors.video} hint="Paste an .mp4 URL. The video plays muted in the background of your trial page.">
            {(id, d) => (
              <TextField
                id={id}
                aria-describedby={d}
                fieldSize="dense"
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://… (mp4 or YouTube embed)"
                value={values.video}
                invalid={!!errors.video}
                onChange={(e) => set('video', e.target.value)}
                suffix={values.video ? <IconButton label="Clear video URL" className="mr-1" onClick={() => set('video', '')}><X /></IconButton> : undefined}
              />
            )}
          </Field>
        </>
      )}
    </FormCard>
  );
}

/** Link or upload, with a preview. The upload goes through api() (CSRF) and the link it returns fills the field. */
function HeroImageField({ studioId, value, onChange, error }: { studioId: string; value: string; onChange: (url: string) => void; error?: string }) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string>();
  const [brokenUrl, setBrokenUrl] = useState('');
  const shown = value.trim();

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setUploadError('Use a JPG, PNG, WebP or GIF image.');
    if (file.size > MAX_BYTES) return setUploadError('That image is over 10 MB. Try a smaller one.');
    setUploadError(undefined);
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file); // the endpoint reads the part named "file"
      const res = await api<{ mediaUrl?: string }>(`/api/v1/studios/${studioId}/social-posts/upload-image`, { method: 'POST', body });
      if (!res?.mediaUrl) throw new Error('The upload didn’t return an image link.');
      onChange(res.mediaUrl);
    } catch (e) {
      setUploadError(e instanceof Error && !/^HTTP \d+$/.test(e.message) ? e.message : 'Upload failed. Check your connection and try again.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <Field label="Hero image" error={error ?? uploadError} hint="Paste a link, or upload a JPG, PNG, WebP or GIF up to 10 MB.">
      {(id, d) => (
        <>
          <div className="flex gap-2">
            <TextField
              id={id}
              aria-describedby={d}
              shellClassName="min-w-0 flex-1"
              fieldSize="dense"
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://… or upload an image"
              value={value}
              invalid={!!(error ?? uploadError)}
              onChange={(e) => { setUploadError(undefined); onChange(e.target.value); }}
            />
            <FileButton variant="secondary" size="md" accept={IMAGE_TYPES.join(',')} disabled={uploading} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }}>
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
              {uploading ? 'Uploading' : 'Upload'}
            </FileButton>
          </div>
          {shown && (
            <div className="relative mt-3 h-36 w-full max-w-md overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-page)]">
              {brokenUrl === shown ? (
                <p className="grid h-full place-items-center px-4 text-center text-[14px] text-[var(--text-secondary)]">That link didn’t load as an image.</p>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shown} alt="Hero image preview" className="h-full w-full object-cover" onError={() => setBrokenUrl(shown)} />
              )}
              <IconButton label="Remove hero image" className="absolute right-2 top-2 bg-white/90 hover:bg-white" onClick={() => onChange('')}><X /></IconButton>
            </div>
          )}
        </>
      )}
    </Field>
  );
}

/** The two cards while the studio loads. */
export function TrialPageSkeleton() {
  const bar = 'animate-pulse rounded-lg bg-zinc-200/70 dark:bg-white/10';
  const card = (body: React.ReactNode) => (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-card)] shadow-card">
      <div className="space-y-2 border-b border-[var(--border-default)] px-5 py-4 sm:px-6"><div className={`${bar} h-5 w-32`} /><div className={`${bar} h-4 w-72 max-w-full`} /></div>
      <div className="p-5 sm:p-6">{body}</div>
    </div>
  );
  return (
    <div aria-busy="true" aria-label="Loading" className="space-y-4">
      {card(<div className="flex gap-2"><div className={`${bar} h-9 w-36 rounded-full`} /><div className={`${bar} h-9 w-24 rounded-full`} /></div>)}
      {card(
        <div className="space-y-5">
          <div className="space-y-2"><div className={`${bar} h-4 w-24`} /><div className={`${bar} h-9 w-full`} /><div className={`${bar} h-36 w-full max-w-md`} /></div>
          <div className="space-y-2"><div className={`${bar} h-4 w-40`} /><div className={`${bar} h-9 w-full`} /></div>
        </div>,
      )}
    </div>
  );
}

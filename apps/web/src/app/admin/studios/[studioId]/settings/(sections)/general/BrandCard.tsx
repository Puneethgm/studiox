'use client';

import { Upload } from 'lucide-react';
import { useState } from 'react';
import { Button, buttonClass } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { FileButton } from '@/components/ui/FileButton';
import { FormCard } from '@/components/ui/FormCard';
import { Input } from '@/components/ui/Input';
import { api } from '@/lib/api';
import { brandInitials, normalizeColor, pickInk } from '@/lib/color';
import { LOGO_TYPES } from '@/components/ui/LogoDropzone';
import { useSaveStudio, type GeneralStudio } from './useSaveStudio';

const HEX_RE = /^#[0-9a-f]{6}$/i;
const URL_RE = /^(https?:\/\/|\/)\S+$/; // a root-relative path is what the demo upload returns; the real API returns a full URL
const MAX_BYTES = 5 * 1024 * 1024;
const INK = '#121318';

export function BrandCard({ studio, previewHref }: { studio: GeneralStudio; previewHref: string | null }) {
  const save = useSaveStudio(studio);
  return (
    <FormCard
      title="Brand"
      initial={{ brandColor: normalizeColor(studio.brandColor || INK), logoUrl: studio.logoUrl ?? '' }}
      validate={(v) => ({
        ...(HEX_RE.test(v.brandColor) ? {} : { brandColor: 'Use a 6-digit hex colour, like #E07A5F.' }),
        ...(!v.logoUrl.trim() || URL_RE.test(v.logoUrl.trim()) ? {} : { logoUrl: 'Enter a full image URL starting with https://' }),
      })}
      onSave={(v) => save({ brandColor: v.brandColor, logoUrl: v.logoUrl.trim() })}
    >
      {({ values, set, errors }) => (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-4">
            <Field label="Brand colour" hint="Used on your public pages and in your account." error={errors.brandColor}>
              {(id, d) => (
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Pick brand colour"
                    value={HEX_RE.test(values.brandColor) ? values.brandColor : INK}
                    onChange={(e) => set('brandColor', e.target.value)}
                    className="h-9 w-9 shrink-0 cursor-pointer rounded-[12px] border border-[var(--border-default)] bg-white p-1 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[8px] [&::-webkit-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-[8px] [&::-moz-color-swatch]:border-0"
                  />
                  <Input id={id} aria-describedby={d} fieldSize="dense" className="max-w-[160px] font-mono" spellCheck={false} autoComplete="off" maxLength={7} placeholder="#121318"
                    value={values.brandColor} invalid={!!errors.brandColor}
                    onChange={(e) => { const v = e.target.value.trim(); set('brandColor', v && !v.startsWith('#') ? `#${v}` : v); }} />
                </div>
              )}
            </Field>
            <LogoField studioId={studio.id} url={values.logoUrl} onUrl={(u) => set('logoUrl', u)} error={errors.logoUrl} />
          </div>
          <Preview name={studio.name} slug={studio.slug} color={HEX_RE.test(values.brandColor) ? values.brandColor : INK} logo={URL_RE.test(values.logoUrl.trim()) ? values.logoUrl.trim() : ''} href={previewHref} />
        </div>
      )}
    </FormCard>
  );
}

function LogoField({ studioId, url, onUrl, error }: { studioId: string; url: string; onUrl: (u: string) => void; error?: string }) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) return setUploadError('Use a JPG, PNG, WebP or GIF image.');
    if (file.size > MAX_BYTES) return setUploadError('That image is over 5 MB. Try a smaller one.');
    setUploading(true);
    setUploadError(null);
    try {
      const form = new FormData();
      form.append('file', file); // the backend reads r.FormFile("file")
      const res = await api<{ mediaUrl?: string }>(`/api/v1/studios/${studioId}/social-posts/upload-image`, { method: 'POST', body: form });
      if (!res.mediaUrl) throw new Error('The upload finished, but no image address came back. Try again.');
      onUrl(res.mediaUrl); // goes into the field below; Save keeps it
    } catch (err) {
      setUploadError(err instanceof Error && err.message ? err.message : 'Couldn’t upload that image. Try again.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <Field label="Logo" hint="Square image works best. JPG, PNG, WebP or GIF, up to 5 MB. Upload one or paste its URL." error={error ?? uploadError ?? undefined}>
      {(id, d) => (
        <div className="flex gap-2">
          <Input id={id} aria-describedby={d} fieldSize="dense" type="url" inputMode="url" autoComplete="off" placeholder="https://…/logo.png" value={url} invalid={!!(error ?? uploadError)}
            onChange={(e) => { setUploadError(null); onUrl(e.target.value); }} />
          <FileButton accept={LOGO_TYPES.join(',')} disabled={uploading} aria-label="Upload logo" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }}>
            <Upload className="h-4 w-4" />{uploading ? 'Uploading…' : 'Upload'}
          </FileButton>
        </div>
      )}
    </Field>
  );
}

/** What the public page header will look like: logo or initials on the brand colour, name, address and the contact button. */
function Preview({ name, slug, color, logo, href }: { name: string; slug: string; color: string; logo: string; href: string | null }) {
  const [broken, setBroken] = useState<string | null>(null); // the logo URL that failed to load
  const ink = pickInk(color);
  return (
    <div>
      <p className="mb-1.5 text-[14px] font-medium text-[var(--text-primary)]">Live preview</p>
      <div className="rounded-[14px] border border-[var(--border-default)] bg-[var(--bg-page)] p-4">
        <div className="flex items-center gap-3">
          {logo && broken !== logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="h-12 w-12 shrink-0 rounded-[12px] object-cover" onError={() => setBroken(logo)} />
          ) : (
            <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-[12px] text-[15px] font-medium" style={{ backgroundColor: color, color: ink }}>{brandInitials(name)}</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-[15px] font-medium text-[var(--text-primary)]">{name}</p>
            <p className="truncate text-[13px] text-[var(--text-secondary)]">/{slug}</p>
          </div>
        </div>
        {href ? (
          <a href={href} target="_blank" rel="noreferrer" className={buttonClass('primary', 'md', 'mt-4 w-full')} style={{ backgroundColor: color, color: ink }}>Get in touch</a>
        ) : (
          <Button className="mt-4 w-full" disabled>Create a campaign first</Button>
        )}
      </div>
      {broken && broken === logo && <p role="status" className="mt-1.5 text-[14px] text-[var(--text-secondary)]">That image didn’t load, so the preview shows initials.</p>}
    </div>
  );
}

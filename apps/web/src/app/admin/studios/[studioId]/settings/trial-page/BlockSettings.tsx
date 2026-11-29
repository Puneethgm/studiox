'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Loader2, Trash2, Underline, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { FileButton } from '@/components/ui/FileButton';
import { IconButton } from '@/components/ui/IconButton';
import { FieldError, FieldHint, Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { ToggleGroup } from '@/components/ui/ToggleGroup';
import { Input } from '@/components/ui/Input';
import { api } from '@/lib/api';
import { normalizeColor } from '@/lib/color';
import { CANVAS_WIDTH } from '@/lib/trialPageDefaults';
import { FONT_FAMILY_STACKS } from '@/lib/types';
import type {
  PageBlock, PageTextAlign, TextBlockContent, ImageBlockContent, VideoBlockContent, FieldBlockContent, AmountBlockContent, PayButtonBlockContent,
} from '@/lib/types';
import { BLOCK_LABEL, FONT_OPTIONS, MIN_H, MIN_W, REQUIRED, SIZE_PRESETS, isLink, resized } from './blocks';
import { MediaView } from './DraggableBlock';

const HEX = /^#[0-9a-f]{6}$/i;

/** A plain card with one 16px padding and a serif title (the narrow columns can't take the 24px of a titled Card). */
export function PanelCard({ title, action, children }: { title: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card noPadding>
      <div className="space-y-4 p-4">
        <div className="flex min-h-8 items-center justify-between gap-2">
          <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.01em] text-zinc-900 dark:text-zinc-100">{title}</h2>
          {action}
        </div>
        {children}
      </div>
    </Card>
  );
}

/** A 12px sentence-case label over a control, with a hint or an inline error below. */
function Row({ label, htmlFor, hint, error, children }: { label: ReactNode; htmlFor?: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div>
      {htmlFor ? (
        <Label htmlFor={htmlFor} className="mb-1 text-[14px] text-[var(--text-secondary)]">{label}</Label>
      ) : (
        <span className="mb-1 block text-[13px] font-medium text-[var(--text-secondary)]">{label}</span>
      )}
      {children}
      {error ? <FieldError message={error} /> : hint ? <FieldHint>{hint}</FieldHint> : null}
    </div>
  );
}

/** A colour: a swatch that opens the picker, and the hex. The hex accepts #rgb or #rrggbb and is only applied once it is valid. */
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [editing, setEditing] = useState(false);
  useEffect(() => setText(value), [value]);
  const swatch = HEX.test(value) ? value : normalizeColor(value);
  const short = /^#[0-9a-f]{3}$/i.test(text);
  const invalid = !editing && text !== value && !HEX.test(text) && !short;
  function type(raw: string) {
    const t = raw.trim();
    const v = t && !t.startsWith('#') ? `#${t}` : t;
    setText(v);
    const full = /^#[0-9a-f]{3}$/i.test(v) ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v;
    if (HEX.test(full)) onChange(full.toLowerCase());
  }
  return (
    <Row label={label} htmlFor={id} error={invalid ? 'Use a hex colour, like #E07A5F.' : undefined}>
      <TextField
        id={id}
        fieldSize="dense"
        className="font-mono"
        spellCheck={false}
        autoComplete="off"
        maxLength={7}
        value={text}
        invalid={invalid}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(e) => type(e.target.value)}
        prefix={
          <label className="relative ml-2.5 h-5 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border border-black/10" style={{ background: swatch }}>
            <input type="color" aria-label={`Pick ${label.toLowerCase()}`} value={swatch} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </label>
        }
      />
    </Row>
  );
}

/** A whole number in px. Out-of-range input shows a message and is not applied. */
function NumberField({ label, value, min, max, onCommit }: { label: string; value: number; min: number; max: number; onCommit: (n: number) => void }) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const ok = (s: string) => s.trim() !== '' && Number.isFinite(Number(s)) && Number(s) >= min && Number(s) <= max;
  return (
    <Row label={label} htmlFor={id} error={ok(text) ? undefined : `Enter ${min} to ${max}.`}>
      <TextField
        id={id}
        fieldSize="dense"
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        className="[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        value={text}
        invalid={!ok(text)}
        suffix={<span className="pr-3 text-[13px] text-[var(--text-secondary)]">px</span>}
        onChange={(e) => { setText(e.target.value); if (ok(e.target.value)) onCommit(Math.round(Number(e.target.value))); }}
      />
    </Row>
  );
}

/** A link or an upload, with a preview. The upload goes through api() (CSRF) and its link fills the field; every failure shows under the field. */
export function MediaField({ studioId, label, value, onChange, kind = 'image', hint }: {
  studioId: string; label: string; value: string; onChange: (url: string) => void; kind?: 'image' | 'video'; hint?: ReactNode;
}) {
  const id = useId();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const urlError = isLink(value.trim()) ? undefined : 'Enter a link that starts with https://';

  async function upload(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith(`${kind}/`)) return setUploadError(`Choose ${kind === 'image' ? 'an image' : 'a video'} file.`);
    setUploadError(null);
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await api<{ url?: string }>(`/api/v1/studios/${studioId}/messaging/upload`, { method: 'POST', body });
      if (!res?.url) throw new Error('The upload finished, but no link came back. Try again.');
      onChange(res.url);
    } catch (e) {
      setUploadError(e instanceof Error && e.message && !/^HTTP \d+$/.test(e.message) ? e.message : 'Upload failed. Check your connection and try again.');
    } finally {
      setUploading(false);
    }
  }

  const error = urlError ?? uploadError ?? undefined;
  return (
    <Row label={label} htmlFor={id} error={error} hint={hint}>
      <TextField
        id={id}
        fieldSize="dense"
        type="url"
        inputMode="url"
        autoComplete="off"
        placeholder="https://…"
        value={value}
        invalid={!!error}
        onChange={(e) => { setUploadError(null); onChange(e.target.value); }}
        suffix={value ? <IconButton label={`Clear ${label.replace(/ \(.*\)$/, '').toLowerCase()}`} className="mr-1" onClick={() => { setUploadError(null); onChange(''); }}><X /></IconButton> : undefined}
      />
      <div className="mt-2">
        <FileButton size="sm" accept={`${kind}/*`} disabled={uploading} onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }}>
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          {uploading ? 'Uploading…' : 'Upload a file'}
        </FileButton>
      </div>
      {value.trim() && (
        <div className="mt-2 h-16 overflow-hidden rounded-[12px] border border-[var(--border-default)]">
          <MediaView kind={kind} url={value} />
        </div>
      )}
    </Row>
  );
}

export function PageBackgroundCard({ studioId, color, imageUrl, onColor, onImage }: {
  studioId: string; color: string; imageUrl: string; onColor: (hex: string) => void; onImage: (url: string) => void;
}) {
  return (
    <PanelCard title="Page background">
      <ColorField label="Colour" value={color} onChange={onColor} />
      <MediaField studioId={studioId} label="Image (optional)" value={imageUrl} onChange={onImage} />
    </PanelCard>
  );
}

/** Nothing selected. */
export function PanelHint() {
  return (
    <PanelCard title="Block settings">
      <p className="text-[14px] font-medium text-[var(--text-primary)]">Select a block to edit it</p>
      <ul className="list-disc space-y-2 pl-4 text-[14px] leading-snug text-[var(--text-secondary)] marker:text-zinc-300">
        <li>Drag a block to move it. It snaps to an 8px grid; hold Alt to place it freely.</li>
        <li>Arrow keys nudge the selected block by 1px, Shift plus an arrow by 8px.</li>
        <li>Drag the handle on a block&apos;s corner to resize it.</li>
        <li>Undo and redo with Ctrl or Cmd + Z, and Shift + Z.</li>
        <li>Card fields and Pay button are required, so they can&apos;t be removed.</li>
      </ul>
    </PanelCard>
  );
}

/** The selected block's settings, always in the right column. */
export function BlockSettings({ block, studioId, onPatch, onDelete }: {
  block: PageBlock; studioId: string; onPatch: (patch: Partial<PageBlock>) => void; onDelete: () => void;
}) {
  const content = (c: PageBlock['content']) => onPatch({ content: c });
  const required = REQUIRED.has(block.type);
  return (
    <PanelCard
      title={BLOCK_LABEL[block.type]}
      action={required ? undefined : <IconButton label={`Delete ${BLOCK_LABEL[block.type].toLowerCase()} block`} tone="danger" onClick={onDelete}><Trash2 /></IconButton>}
    >
      {block.type === 'text' && <TextSettings c={block.content as TextBlockContent} onChange={content} />}
      {block.type === 'image' && (
        <MediaField studioId={studioId} label="Image" value={(block.content as ImageBlockContent).url} onChange={(url) => content({ url })} />
      )}
      {block.type === 'video' && (
        <MediaField
          studioId={studioId}
          label="Video"
          kind="video"
          value={(block.content as VideoBlockContent).url}
          onChange={(url) => content({ url })}
          hint="Plays muted and looped, like a silent background clip. Use an .mp4 link or upload a file."
        />
      )}
      {(block.type === 'name_field' || block.type === 'email_field' || block.type === 'gender_field' || block.type === 'dob_field') && (
        <ColorsSettings c={block.content as FieldBlockContent} onChange={content} defaults={{ box: '#ffffff', text: '#1f2937', label: '#9ca3af' }} names={{ box: 'Box', text: 'Text', label: 'Label colour' }}
          note={block.type === 'name_field' || block.type === 'email_field' ? 'Customers need this field to pay, so keep it on the page.' : undefined} />
      )}
      {block.type === 'amount_display' && (
        <ColorsSettings c={block.content as AmountBlockContent} onChange={content} defaults={{ box: '#f9fafb', text: '#111827', label: '#6b7280' }} names={{ box: 'Box', text: 'Amount', label: 'Label colour' }}
          note="The price shows live on the page. This just labels it." />
      )}
      {block.type === 'pay_button' && <PaySettings c={block.content as PayButtonBlockContent} onChange={content} />}
      {block.type === 'card_fields' && (
        <p className="text-[14px] leading-snug text-[var(--text-secondary)]">The card number, expiry and CVC fields appear here on the live page. Set its position and size only.</p>
      )}

      <SizeSettings block={block} onPatch={onPatch} />

      {required && (
        <p className="text-[13px] leading-snug text-[var(--text-secondary)]">
          This block can&apos;t be removed, only moved{block.type === 'pay_button' ? ' and styled' : ' and resized'}.
        </p>
      )}
    </PanelCard>
  );
}

function TextSettings({ c, onChange }: { c: TextBlockContent; onChange: (c: TextBlockContent) => void }) {
  const id = useId();
  const style = [c.weight === 'bold' && 'bold', c.italic && 'italic', c.underline && 'underline'].filter(Boolean) as ('bold' | 'italic' | 'underline')[];
  return (
    <div className="space-y-3">
      <Row label="Text" htmlFor={`${id}-text`}>
        <Textarea id={`${id}-text`} rows={3} value={c.text} onChange={(e) => onChange({ ...c, text: e.target.value })} />
      </Row>
      <Row label="Font" htmlFor={`${id}-font`}>
        <Select id={`${id}-font`} fieldSize="dense" value={c.fontFamily ?? 'system'} onChange={(e) => onChange({ ...c, fontFamily: e.target.value as TextBlockContent['fontFamily'] })}>
          {FONT_OPTIONS.map((f) => <option key={f.value} value={f.value} style={{ fontFamily: FONT_FAMILY_STACKS[f.value] }}>{f.label}</option>)}
        </Select>
      </Row>
      <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-3">
        <NumberField label="Size" value={c.fontSize} min={8} max={96} onCommit={(fontSize) => onChange({ ...c, fontSize })} />
        <ColorField label="Colour" value={c.color} onChange={(color) => onChange({ ...c, color })} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-3">
        <Row label="Style">
          <ToggleGroup
            type="multiple"
            label="Text style"
            value={style}
            onChange={(next) => onChange({ ...c, weight: next.includes('bold') ? 'bold' : 'normal', italic: next.includes('italic'), underline: next.includes('underline') })}
            items={[{ key: 'bold', label: 'Bold', icon: <Bold /> }, { key: 'italic', label: 'Italic', icon: <Italic /> }, { key: 'underline', label: 'Underline', icon: <Underline /> }]}
          />
        </Row>
        <Row label="Alignment">
          <ToggleGroup
            type="single"
            label="Text alignment"
            value={c.align ?? 'left'}
            onChange={(align: PageTextAlign) => onChange({ ...c, align })}
            items={[{ key: 'left', label: 'Align left', icon: <AlignLeft /> }, { key: 'center', label: 'Align centre', icon: <AlignCenter /> }, { key: 'right', label: 'Align right', icon: <AlignRight /> }]}
          />
        </Row>
      </div>
    </div>
  );
}

/** Label plus the three colours that field-like blocks share (field blocks and Amount). */
function ColorsSettings<C extends FieldBlockContent | AmountBlockContent>({ c, onChange, defaults, names, note }: {
  c: C; onChange: (c: C) => void; defaults: { box: string; text: string; label: string }; names: { box: string; text: string; label: string }; note?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-3">
      <Row label="Label" htmlFor={`${id}-label`}>
        <Input id={`${id}-label`} fieldSize="dense" value={c.label} onChange={(e) => onChange({ ...c, label: e.target.value })} />
      </Row>
      <div className="grid grid-cols-2 gap-3">
        <ColorField label={names.box} value={c.backgroundColor ?? defaults.box} onChange={(backgroundColor) => onChange({ ...c, backgroundColor })} />
        <ColorField label={names.text} value={c.textColor ?? defaults.text} onChange={(textColor) => onChange({ ...c, textColor })} />
        <ColorField label={names.label} value={c.labelColor ?? defaults.label} onChange={(labelColor) => onChange({ ...c, labelColor })} />
      </div>
      {note && <p className="text-[13px] leading-snug text-[var(--text-secondary)]">{note}</p>}
    </div>
  );
}

function PaySettings({ c, onChange }: { c: PayButtonBlockContent; onChange: (c: PayButtonBlockContent) => void }) {
  const id = useId();
  return (
    <div className="space-y-3">
      <Row label="Label" htmlFor={`${id}-label`}>
        <Input id={`${id}-label`} fieldSize="dense" value={c.label} onChange={(e) => onChange({ ...c, label: e.target.value })} />
      </Row>
      <ColorField label="Colour" value={c.color} onChange={(color) => onChange({ ...c, color })} />
    </div>
  );
}

function SizeSettings({ block, onPatch }: { block: PageBlock; onPatch: (patch: Partial<PageBlock>) => void }) {
  return (
    <div className="space-y-3 border-t border-[var(--border-default)] pt-4">
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Width" value={block.width} min={MIN_W} max={Math.max(MIN_W, CANVAS_WIDTH - block.x)} onCommit={(w) => onPatch(resized(block, w, block.height))} />
        <NumberField label="Height" value={block.height} min={MIN_H} max={1200} onCommit={(h) => onPatch(resized(block, block.width, h))} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {SIZE_PRESETS.map((p) => (
          <Button key={p.key} variant="outline" size="sm" onClick={() => onPatch(resized(block, p.size[0], p.size[1], true))}>{p.label}</Button>
        ))}
      </div>
      <p className="text-[13px] leading-snug text-[var(--text-secondary)]">Or drag the handle on the block&apos;s corner.</p>
    </div>
  );
}

'use client';

// One message: who wrote it (by colour and label), its attachments, its ticks, and why it wasn't sent.

import { useState } from 'react';
import { Check, CheckCheck, Clock, Download, FileText, MoreHorizontal, ScanText, Sparkles, Trash2, X } from 'lucide-react';
import { Menu } from '@/components/ui/Menu';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/datetime';
import { attachmentKind, attachmentName, fileSize, sendFailureText } from './logic';
import type { InboxAttachment, ThreadMessage } from './model';

const LOOK = {
  inbound: 'bg-white ring-1 ring-inset ring-[var(--border-default)]',
  team: 'bg-[#F3EFE8]',
  ai: 'bg-[#E6F4EA]',
  automation: 'bg-[#EFEDEA]',
  deleted: 'bg-[#EFEDEA]',
} as const;

export function MessageBubble({ msg, author, canDelete, onDelete, onRetry }: {
  msg: ThreadMessage;
  /** The teammate who wrote it (outbound), or the group member (inbound). */
  author: string;
  canDelete: boolean;
  onDelete: () => void;
  onRetry: () => void;
}) {
  const out = msg.direction === 'outbound';
  const deleted = !!msg.deletedAt;
  const kind = deleted ? 'deleted' : !out ? 'inbound' : msg.sourceKind === 'ai' ? 'ai' : msg.sourceKind === 'automation' ? 'automation' : 'team';
  const label = deleted ? '' : kind === 'ai' ? 'AI reply' : kind === 'automation' ? 'Automatic message' : kind === 'team' ? author : '';
  const failed = !deleted && out && msg.status === 'failed';
  const files = (msg.attachments ?? []) as InboxAttachment[];
  const images = files.filter((a) => attachmentKind(a) === 'image');
  const others = files.filter((a) => attachmentKind(a) !== 'image');
  const [lightbox, setLightbox] = useState<InboxAttachment | null>(null);
  const [showOcr, setShowOcr] = useState(false);
  const ocrTexts = images.map((a) => a.ocrText?.trim()).filter((t): t is string => !!t);

  return (
    <li className={cn('group flex flex-col', out ? 'items-end' : 'items-start')}>
      {!out && author && <span className="mb-1 px-1 text-[12px] leading-4 text-site-ink/60">{author}</span>}
      <div className={cn('flex max-w-[85%] items-center gap-1.5 sm:max-w-[72%]', out && 'flex-row-reverse')}>
        <div className={cn('min-w-0 rounded-[14px] px-3.5 py-2 text-site-ink2', LOOK[kind], msg.local === 'sending' && 'opacity-70', failed && 'ring-1 ring-inset ring-red-300')}>
          {label && (
            <div className="mb-0.5 flex items-center gap-1 text-[12px] leading-4 text-site-ink/65">
              {kind === 'ai' && <Sparkles className="h-3 w-3" aria-hidden="true" />}{label}
            </div>
          )}
          {deleted ? <p className="text-[14px] italic leading-5 text-site-ink/55">This message was deleted</p>
            : msg.body ? <p className="whitespace-pre-wrap break-words text-[14px] leading-5 [overflow-wrap:anywhere]">{msg.body}</p> : null}

          {!deleted && images.length > 0 && (
            <div className={cn('mt-1.5 grid gap-1', images.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
              {images.map((a, i) => (
                <button key={`${a.url}-${i}`} type="button" onClick={() => setLightbox(a)} aria-label={`Open image ${attachmentName(a)}`} className="block overflow-hidden rounded-[10px] bg-site-ink/[0.05]">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a customer's own upload, any host */}
                  <img src={a.url} alt={a.name || 'Attached image'} className={cn('w-full object-cover', images.length > 1 ? 'h-28' : 'max-h-56 min-w-[180px]')} />
                </button>
              ))}
            </div>
          )}
          {!deleted && ocrTexts.length > 0 && (
            <div className="mt-1.5">
              <button
                type="button"
                onClick={() => setShowOcr((v) => !v)}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-site-ink/60 hover:text-site-ink/80"
              >
                <ScanText className="h-3.5 w-3.5" aria-hidden="true" />
                {showOcr ? 'Hide extracted text' : 'Extracted text'}
              </button>
              {showOcr && (
                <div className="mt-1 whitespace-pre-wrap break-words rounded-[10px] bg-site-ink/[0.05] px-2.5 py-2 text-[13px] leading-5 text-site-ink2 [overflow-wrap:anywhere]">
                  {ocrTexts.join('\n\n')}
                </div>
              )}
            </div>
          )}
          {!deleted && others.map((a, i) => (attachmentKind(a) === 'video' ? (
            <video key={`${a.url}-${i}`} src={a.url} controls className="mt-1.5 max-h-56 w-full min-w-[220px] rounded-[10px] bg-black" />
          ) : attachmentKind(a) === 'audio' ? (
            <audio key={`${a.url}-${i}`} src={a.url} controls className="mt-1.5 w-full min-w-[220px]" />
          ) : (
            <a key={`${a.url}-${i}`} href={a.url} target="_blank" rel="noopener noreferrer" className="mt-1.5 flex min-w-[180px] items-center gap-2.5 rounded-[10px] bg-white/70 px-3 py-2 ring-1 ring-inset ring-black/[0.07] hover:bg-white">
              <FileText className="h-5 w-5 shrink-0 text-site-ink/70" strokeWidth={1.75} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-medium leading-[18px]">{attachmentName(a)}</span>
                {fileSize(a.size) && <span className="block text-[12px] leading-4 text-site-ink/55">{fileSize(a.size)}</span>}
              </span>
            </a>
          )))}

          <div className="mt-0.5 flex items-center justify-end gap-1 text-[12px] leading-4 text-site-ink/55">
            <span className="tabular-nums" suppressHydrationWarning>{formatTime(msg.sentAt)}</span>
            {out && !deleted && !failed && <Tick msg={msg} />}
          </div>
        </div>
        {canDelete && (
          <Menu label="Message actions" align={out ? 'end' : 'start'}
            trigger={<button type="button" aria-label="Message actions" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-site-ink/60 opacity-0 transition-opacity hover:bg-site-ink/[0.06] focus-visible:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100 [@media(hover:none)]:opacity-70"><MoreHorizontal className="h-4 w-4" /></button>}
            items={[{ key: 'delete', label: 'Delete for everyone', icon: <Trash2 />, tone: 'danger', onSelect: onDelete }]} />
        )}
      </div>
      {failed && (
        <p role="alert" className="mt-1 flex max-w-[85%] flex-wrap items-center justify-end gap-x-2 px-1 text-right text-[13px] leading-4 text-red-700">
          <span>Not sent · {sendFailureText(msg.failureReason)}</span>
          <button type="button" onClick={onRetry} className="font-medium underline underline-offset-2 hover:text-red-800">Retry</button>
        </p>
      )}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={attachmentName(lightbox)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Close"
            className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
          <a
            href={lightbox.url}
            download={attachmentName(lightbox)}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Download ${attachmentName(lightbox)}`}
            className="absolute right-16 top-4 grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <Download className="h-5 w-5" />
          </a>
          {/* eslint-disable-next-line @next/next/no-img-element -- a customer's own upload, any host */}
          <img
            src={lightbox.url}
            alt={lightbox.name || 'Attached image'}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[90vw] rounded-[10px] object-contain"
          />
        </div>
      )}
    </li>
  );
}

function Tick({ msg }: { msg: ThreadMessage }) {
  if (msg.local === 'sending') return <span>Sending…</span>;
  if (msg.status === 'sent') return <Check className="h-3.5 w-3.5" aria-label="Sent" role="img" />;
  if (msg.status === 'delivered') return <CheckCheck className="h-3.5 w-3.5" aria-label="Delivered" role="img" />;
  if (msg.status === 'read') return <CheckCheck className="h-3.5 w-3.5 text-sky-600" aria-label="Read" role="img" />;
  if (msg.status === 'pending') return <Clock className="h-3 w-3" aria-label="Waiting to send" role="img" />;
  return null;
}

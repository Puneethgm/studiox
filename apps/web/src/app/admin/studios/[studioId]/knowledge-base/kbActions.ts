'use server';

// New Server Actions for the screen. Every call to the API from this screen runs on the server, so in demo mode the page, the
// saves, the uploads, the sync status and Test chat all read and write the same in-memory state (the browser would have its own).
import { ocrImage, parseDocument } from './actions';
import { kb } from './kbServer';
import { friendlyError } from './logic';

export interface KbSnapshot { knowledgeBase: string; greetingMessage: string; files: { name: string; url: string; text: string; platform: string }[] }

/** The business's knowledge base as the server has it now: read again after a gap is answered, because the server appends the answer to the instructions. */
export async function loadKnowledge(studioId: string): Promise<{ ok: true; data: KbSnapshot } | { ok: false; error: string }> {
  const r = await kb<{ knowledgeBase?: string; greetingMessage?: string; knowledgeBaseFiles?: { name: string; url?: string; text?: string; platform?: string }[] }>('GET', `/api/v1/me/studios/${studioId}`);
  if (!r.ok) return r;
  const s = r.data ?? {};
  return {
    ok: true,
    data: {
      knowledgeBase: s.knowledgeBase ?? '',
      greetingMessage: s.greetingMessage ?? '',
      files: (s.knowledgeBaseFiles ?? []).map((f) => ({ name: f.name, url: f.url ?? '', text: f.text ?? '', platform: f.platform || 'all' })),
    },
  };
}

export async function getSyncStatus(studioId: string): Promise<{ ok: true; data: { status: string; updatedAt: string | null } } | { ok: false; error: string }> {
  const r = await kb<{ status?: string; updatedAt?: string | null }>('GET', `/api/v1/studios/${studioId}/knowledge-base/sync-status`);
  if (!r.ok) return r;
  return { ok: true, data: { status: r.data?.status ?? '', updatedAt: r.data?.updatedAt ?? null } };
}

export type Added = { ok: true; name: string; url: string; text: string } | { ok: false; error: string };

async function upload(studioId: string, formData: FormData) {
  const up = await kb<{ url?: string }>('POST', `/api/v1/studios/${studioId}/messaging/upload`, formData);
  if (!up.ok) return up;
  const url = up.data?.url;
  return url ? { ok: true as const, url } : { ok: false as const, error: 'The upload didn’t finish. Try again.' };
}

/** One document: read its text here, then store the file. A file that can't be read is never uploaded, so nothing is left behind. */
export async function uploadDocument(studioId: string, formData: FormData): Promise<Added> {
  const file = formData.get('file') as File | null;
  if (!file) return { ok: false, error: 'No file was received.' };
  const parsed = await parseDocument(formData);
  if (!parsed.ok || !parsed.data) return { ok: false, error: 'Check that it isn’t damaged or password protected.' };
  if (!parsed.data.text.trim()) return { ok: false, error: 'We couldn’t find any text in this file. If it’s a scan, add it as an image.' };
  const up = await upload(studioId, formData);
  if (!up.ok) return up;
  return { ok: true, name: file.name, url: up.url, text: parsed.data.text };
}

/** One image: store it and read its text (OCR) at the same time. An empty text comes back as ok with text "": the screen says so. */
export async function uploadImage(studioId: string, formData: FormData): Promise<Added> {
  const file = formData.get('file') as File | null;
  if (!file) return { ok: false, error: 'No file was received.' };
  const [up, ocr] = await Promise.all([upload(studioId, formData), ocrImage(studioId, formData)]);
  if (!up.ok) return up;
  if (!ocr.ok || !ocr.data) return { ok: false, error: friendlyError(ocr.error, 'We couldn’t read the text in this image.') };
  return { ok: true, name: file.name, url: up.url, text: ocr.data.text };
}

export async function sendTestChat(
  studioId: string,
  message: string,
  history: { role: 'user' | 'assistant'; text: string }[],
  timezone?: string,
): Promise<{ ok: true; reply: string; sources: string[] } | { ok: false; error: string }> {
  const r = await kb<{ reply?: string; sources?: string[] }>('POST', `/api/v1/studios/${studioId}/knowledge-base/test-chat`, { message, history, timezone });
  if (!r.ok) return r;
  return { ok: true, reply: r.data?.reply ?? '', sources: Array.isArray(r.data?.sources) ? r.data!.sources! : [] };
}

export async function sendTestChatFeedback(studioId: string, question: string, originalReply: string, correction: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await kb('POST', `/api/v1/studios/${studioId}/knowledge-base/test-chat/feedback`, { question, originalReply, correction });
  return r.ok ? { ok: true } : r;
}

// Baileys' export shape isn't stable across major versions: 6.x was CJS
// with the whole module bound to the default import, so pulling named
// exports off of `baileysPkg.default`/`baileysPkg` worked there. 7.x ships
// as real ESM with actual named exports and an empty default — importing
// it the old way silently gives back an empty object (no error at import
// time; makeWASocket etc. just come back `undefined`, which only surfaces
// later as "useMultiFileAuthState is not a function"). Named imports work
// correctly on both.
import { makeWASocket, DisconnectReason, fetchLatestWaWebVersion, downloadMediaMessage } from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import { rmSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { useEncryptedMultiFileAuthState } from './encryptedAuthState.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = process.env.AUTH_DIR || path.join(__dirname, '..', 'auth');

// Per-request page size for backfill — keeps one HTTP payload small for a
// chat with a lot of history. A chat longer than this is paged across
// multiple POSTs (see _concludeHistoryImport below), not truncated — every
// message WhatsApp hands us gets imported, same as there being deliberately
// no chat-count cap on how many chats import.
const BACKFILL_PER_CHAT_LIMIT = 200;

// Overall safety net — WhatsApp relays history through the user's primary
// phone, so it only arrives once that phone is online, and it can take
// anywhere from seconds to several minutes for a real account with a lot of
// history across many chats. This is also a hard ceiling on the whole sync:
// if chunks keep arriving steadily (each within HISTORY_SETTLE_MS of the
// last) for longer than this, the import is cut off here even though
// WhatsApp was still sending real history — so it needs to be generous for
// accounts with a large chat history, not just long enough for "no chunk
// ever arrived at all".
const HISTORY_SYNC_TIMEOUT_MS = 15 * 60_000;

// Baileys' `isLatest` flag on a 'messaging-history.set' chunk is NOT a
// reliable "the whole sync is done" signal — confirmed against real traffic:
// WhatsApp can send a trivial early chunk (e.g. syncType INITIAL_STATUS_V3,
// zero chats/messages) already marked isLatest:true, with the real chat
// history (INITIAL_BOOTSTRAP / RECENT chunks, hundreds of messages) still to
// follow marked isLatest:false. Trusting isLatest here silently concluded
// the import — and dropped every subsequent real chunk — before any
// history had actually arrived. Instead, treat the sync as "settled" once
// this many ms pass with no new chunk arriving at all; reset on every chunk.
const HISTORY_SETTLE_MS = 5_000;

// How long to wait after issuing a round of fetchMessageHistory requests
// before trusting "no chunk yet" as "nothing's coming" — issuing requests
// for ~70 chats at once took over 5s in testing before the first response
// chunk arrived, longer than HISTORY_SETTLE_MS, which was firing (and
// wrongly concluding the import) before responses had a real chance to
// start. See _armPostExpandGrace.
const HISTORY_EXPAND_GRACE_MS = 15_000;

export class SessionManager {
  constructor({ log, projectxApiUrl, sessionEncryptionKey }) {
    this.log = log;
    this.projectxApiUrl = projectxApiUrl;
    // 32-byte key (as a Buffer) encrypting auth-state files at rest — see
    // encryptedAuthState.js. Required; index.js fails startup without it.
    this.sessionEncryptionKey = sessionEncryptionKey;
    // Map<studioId, { sock, qr, status, phone, historyBuffer: Map<jid, msg[]> }>
    this.sessions = new Map();
    // Map<studioId, Promise<void>> — an in-flight _startSession call, if any.
    // _startSession awaits reading auth state and fetching the protocol
    // version BEFORE it registers the session in `this.sessions`, so two
    // callers that both check "is there already a session?" close together
    // (e.g. the startup prewarm loop and an admin clicking "Show QR Code" at
    // the same moment) can both pass that check and each open a real socket
    // against the same linked-device credentials. WhatsApp allows only one
    // live connection per device, so the second one causes the server to
    // boot the first with a conflict error (statusCode 440), and the two
    // fight over the connection until one gives up. Routing every entry
    // point through _ensureSession closes that window — concurrent callers
    // share the same in-flight start instead of racing to create another.
    this.starting = new Map();
  }

  async _ensureSession(studioId, opts) {
    if (this.sessions.has(studioId)) return;
    const inFlight = this.starting.get(studioId);
    if (inFlight) return inFlight;
    const p = this._startSession(studioId, opts).finally(() => this.starting.delete(studioId));
    this.starting.set(studioId, p);
    return p;
  }

  // Returns { status: 'connected'|'qr'|'pending'|'none', qr?, phone? }
  async getOrStartSession(studioId) {
    const existing = this.sessions.get(studioId);
    if (existing) {
      if (existing.status === 'connected') return { status: 'connected', phone: existing.phone };
      if (existing.status === 'qr' && existing.qr) return { status: 'qr', qr: existing.qr };
      return { status: 'pending' };
    }
    await this._ensureSession(studioId);
    // Wait up to 30s for the socket to connect and a QR to appear.
    for (let i = 0; i < 150; i++) {
      await sleep(200);
      const s = this.sessions.get(studioId);
      if (s?.status === 'qr' && s?.qr) return { status: 'qr', qr: s.qr };
      if (s?.status === 'connected') return { status: 'connected', phone: s.phone };
    }
    return { status: 'pending' };
  }

  getStatus(studioId) {
    const s = this.sessions.get(studioId);
    if (!s) return { status: 'none' };
    return { status: s.status, phone: s.phone || null };
  }

  // Diagnostic: checks whether a number is actually registered on WhatsApp
  // at all. sock.sendMessage() will still happily assign a message ID and
  // report success even when sending to a number with no WhatsApp account —
  // that check isn't automatic — so a message can look "sent" in our system
  // and never arrive anywhere, with nothing in our own logs to explain why.
  async checkOnWhatsApp(studioId, number) {
    const s = this.sessions.get(studioId);
    if (!s || s.status !== 'connected') throw new Error(`session not connected for studio ${studioId}`);
    const digits = number.replace(/[^\d]/g, '');
    const results = await s.sock.onWhatsApp(digits);
    return results;
  }

  // An explicit admin-initiated disconnect wipes the persisted auth session
  // too — not just the in-memory socket. Without this, the local auth/
  // folder survived a disconnect, so a later reconnect (even for a
  // different WhatsApp number entirely, since it's keyed by studioId, not
  // by phone number) would try to resume the OLD session's credentials
  // first. WhatsApp only pushes the one-time full history sync on a
  // genuinely fresh pairing (see isFreshPairing in _startSession) — leaving
  // stale creds around meant every reconnect after a manual disconnect
  // silently downgraded to a resume attempt instead of a real fresh link,
  // which is exactly the "0 imported" symptom this fixes.
  async disconnect(studioId) {
    const s = this.sessions.get(studioId);
    if (s?.historyTimer) clearTimeout(s.historyTimer);
    if (s?.historySettleTimer) clearTimeout(s.historySettleTimer);
    if (s?.sock) {
      // Mark this session as intentionally torn down *before* logging out —
      // sock.logout() itself fires a 'close' event on this same entry, and
      // the connection.update handler below unconditionally schedules an
      // auto-reconnect on close. Without this flag, an explicit disconnect
      // silently kicks off a brand-new session a second later (racing the
      // rmSync below against that new session's own auth-dir writes, which
      // can crash the whole process — see the 'close' handler).
      s.intentionalDisconnect = true;
      await s.sock.logout().catch(() => {});
      s.sock.end(undefined);
    }
    this.sessions.delete(studioId);
    rmSync(path.join(AUTH_DIR, studioId), { recursive: true, force: true });
  }

  // Throws if `to` has no WhatsApp account. sock.sendMessage() alone would
  // silently "succeed" against such a number (see checkOnWhatsApp above), so
  // every real send goes through this first. Skipped for values that are
  // already a resolved JID (@c.us / @lid / @s.whatsapp.net / @g.us) rather
  // than a raw phone number — those came from an established conversation
  // (message history, a live contact), so they're already known-good; @lid
  // in particular isn't a phone number at all, so running it through
  // onWhatsApp() would give a meaningless, likely false-negative result.
  // This matters most for brand-new numbers we've never messaged before —
  // e.g. a lead just imported from an external sheet or a Stripe checkout —
  // which is exactly the case that was silently failing.
  async assertOnWhatsApp(s, to) {
    if (/@(c\.us|lid|s\.whatsapp\.net|g\.us)$/.test(to)) return;
    const digits = to.replace(/[^\d]/g, '');
    const results = await s.sock.onWhatsApp(digits);
    const exists = Array.isArray(results) && results.some((r) => r?.exists);
    if (!exists) {
      throw new Error(`number ${digits} is not registered on WhatsApp`);
    }
  }

  async sendMessage(studioId, to, text) {
    const s = this.sessions.get(studioId);
    if (!s || s.status !== 'connected') throw new Error(`session not connected for studio ${studioId}`);
    await this.assertOnWhatsApp(s, to);
    const jid = toJid(to);
    return s.sock.sendMessage(jid, { text });
  }

  // WhatsApp's real "delete for everyone" (REVOKE protocol message) — only
  // ever works for messages WE sent (fromMe: true is hardcoded, not a
  // parameter: deleting a message the customer sent is not something
  // WhatsApp's protocol supports at all, for anyone, not just us), and only
  // within whatever time window WhatsApp's own servers currently enforce
  // (not something Baileys or this code controls — an expired-window
  // deletion is rejected server-side, surfaced here as whatever error
  // sock.sendMessage() throws, not a distinct error type of our own).
  async deleteMessage(studioId, to, messageId) {
    const s = this.sessions.get(studioId);
    if (!s || s.status !== 'connected') throw new Error(`session not connected for studio ${studioId}`);
    const jid = toJid(to);
    return s.sock.sendMessage(jid, { delete: { remoteJid: jid, fromMe: true, id: messageId } });
  }

  async sendMedia(studioId, to, mediaUrl, mediaType, caption) {
    const s = this.sessions.get(studioId);
    if (!s || s.status !== 'connected') throw new Error(`session not connected for studio ${studioId}`);
    await this.assertOnWhatsApp(s, to);
    const jid = toJid(to);
    const url = mediaUrl.startsWith('http') ? mediaUrl : `${this.projectxApiUrl}${mediaUrl}`;
    const kind = (mediaType || '').toLowerCase();
    const content = kind.startsWith('image')
      ? { image: { url }, caption }
      : kind.startsWith('video')
      ? { video: { url }, caption }
      : kind.startsWith('audio')
      ? { audio: { url } }
      : { document: { url }, caption, mimetype: 'application/octet-stream' };
    return s.sock.sendMessage(jid, content);
  }

  // Pre-warm a session for a studio so a QR is ready before the user clicks
  // "connect" — much cheaper now (a WebSocket, not a Chrome launch).
  async prewarm(studioId) {
    if (this.sessions.has(studioId) || this.starting.has(studioId)) return;
    this.log.info({ studioId }, 'wa-web: pre-warming session');
    await this._ensureSession(studioId);
  }

  // History import runs automatically in the background as soon as a session
  // connects (see _startSession / _concludeHistoryImport) — Baileys pushes
  // chat history on its own schedule, so there's no "right moment" for a
  // human to click a button and catch it. This is the manual entry point the
  // admin's "Import chat history" / "Retry" button hits. It never starts a
  // second, competing import while one is already in flight. Cases:
  //   - already concluded, session still live -> genuinely re-run the
  //     deep-fetch expansion loop (see _onHistorySettled/_expandHistoryOnce)
  //     using the per-chat cursors still held in memory from the original
  //     run. Lets an admin ask "check again" on demand instead of forcing a
  //     full disconnect/reconnect — useful if the original sync got cut
  //     short (a dropped connection mid-sync) and some in-window history
  //     was missed. Won't surface anything older than WhatsApp's own sync
  //     horizon (observed ~1 year back) — that's a platform limit, not
  //     something any number of retries gets past.
  //   - already concluded, but the cursors are gone (e.g. wa-web itself
  //     restarted since) -> nothing to re-run; just re-report the last
  //     known result, which also covers a wa-web restart losing its 'done'
  //     notification before the Go side received it.
  //   - still in flight     -> re-assert 'running' (covers the same restart
  //     scenario for the initial notification) and let it keep going
  //   - resumed session ('inert') -> no-op. WhatsApp already had its one
  //     chance to push history right after the original pairing and won't
  //     repeat it on a plain reconnect, so there's nothing to (re-)run —
  //     leave whatever Go already has on record untouched.
  async backfillHistory(studioId) {
    const s = this.sessions.get(studioId);
    if (!s || s.status !== 'connected') throw new Error(`session not connected for studio ${studioId}`);

    if (s.historyState === 'done') {
      if (s.sock && s.historyOldestPerChat && s.historyOldestPerChat.size > 0) {
        this.log.info({ studioId }, 'wa-web: manual re-check requested, re-running deep-fetch expansion');
        s.historyState = 'pending';
        s.historyExpandRoundsLeft = 25;
        s.historyExpandBufferedAtLastRound = undefined;
        s.historyEverSeenAtLastRound = undefined;
        await this._notifyBackfillRunning(studioId);
        this._onHistorySettled(studioId).catch((err) =>
          this.log.error({ err, studioId }, 'wa-web: manual re-check failed'),
        );
        return;
      }
      await this._notifyWithRetry('/internal/wa-web/backfill-done', {
        studioId,
        messageCount: s.historyImportedCount ?? 0,
        failed: !!s.historyImportFailed,
      });
      return;
    }
    if (s.historyState === 'inert') {
      this.log.info({ studioId }, 'wa-web: history import requested on a resumed session — nothing to do');
      return;
    }
    await this._notifyBackfillRunning(studioId);
  }

  // Called once per session, either when the history-sync chunk stream goes
  // quiet for HISTORY_SETTLE_MS (see the messaging-history.set handler below —
  // NOT Baileys' own `isLatest` flag, which turned out unreliable, see
  // HISTORY_SETTLE_MS's comment) or when the overall safety-net timer in
  // _startSession fires because not even one chunk ever arrived. Idempotent —
  // whichever fires first wins, the other is a no-op.
  async _concludeHistoryImport(studioId) {
    const entry = this.sessions.get(studioId);
    if (!entry || entry.historyState === 'done') return;
    entry.historyState = 'done';
    if (entry.historyTimer) {
      clearTimeout(entry.historyTimer);
      entry.historyTimer = null;
    }
    if (entry.historySettleTimer) {
      clearTimeout(entry.historySettleTimer);
      entry.historySettleTimer = null;
    }

    // Flushes whatever's left buffered since the last incremental flush
    // (see _flushHistoryBuffer) — for a short sync with only one round,
    // this is the only flush that ever happens.
    const { failed } = await this._flushHistoryBuffer(studioId);
    const totalImported = entry.historyImportedSoFar || 0;
    entry.historyImportedCount = totalImported;
    entry.historyImportFailed = failed;
    await this._notifyWithRetry('/internal/wa-web/backfill-done', { studioId, messageCount: totalImported, failed });
    this.log.info({ studioId, totalImported, failed }, 'wa-web: history import finished');
  }

  // Pushes everything currently buffered (across all chats) to the Go
  // API's /internal/wa-web/backfill, same per-chat paging as before, then
  // clears historyBuffer. Called both incrementally after each deep-fetch
  // round (see _onHistorySettled) — so the inbox actually fills in as the
  // sync progresses instead of staying completely empty until the whole
  // multi-minute process finishes — and one final time from
  // _concludeHistoryImport for whatever's left over from the last round.
  // Safe to call repeatedly: the Go side dedupes on (conversation_id,
  // external_id), so a chat whose earlier messages were already flushed in
  // a prior round just reports 0 newly inserted for those, not an error.
  // Accumulates into entry.historyImportedSoFar, the running "how much has
  // actually been written to the DB" total reported to the UI.
  async _flushHistoryBuffer(studioId) {
    const entry = this.sessions.get(studioId);
    if (!entry) return { imported: 0, failed: false };
    let imported = 0;
    let failed = false;
    try {
      const chatEntries = [...entry.historyBuffer.entries()];
      this.log.info(
        {
          studioId,
          chatCount: chatEntries.length,
          bufferedMessages: chatEntries.reduce((n, [, msgs]) => n + msgs.length, 0),
          perChat: chatEntries.map(([jid, msgs]) => ({ jid, count: msgs.length, hasName: !!entry.historyDisplayNames.get(jid) })),
        },
        'wa-web: history flush starting',
      );
      for (const [jid, messages] of chatEntries) {
        if (messages.length === 0) continue;
        // Page through in BACKFILL_PER_CHAT_LIMIT-sized batches instead of
        // truncating to the first N — a long-running chat (months/years of
        // history) must not have its older messages silently dropped just to
        // keep one HTTP payload small.
        for (let offset = 0; offset < messages.length; offset += BACKFILL_PER_CHAT_LIMIT) {
          const batch = messages.slice(offset, offset + BACKFILL_PER_CHAT_LIMIT);
          try {
            const res = await fetch(`${this.projectxApiUrl}/internal/wa-web/backfill`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                studioId,
                messages: batch,
                displayName: entry.historyDisplayNames.get(jid) || undefined,
              }),
            });
            if (res.ok) {
              const body = await res.json().catch(() => ({}));
              imported += body.imported || 0;
            } else {
              this.log.warn({ studioId, status: res.status }, 'wa-web: history flush chat push non-ok');
            }
          } catch (err) {
            this.log.warn({ err: err.message, studioId }, 'wa-web: history flush chat failed, continuing');
          }
        }
      }

      // Names for contacts WhatsApp told us about but that never got a
      // message bucket above (a saved contact with no chat at all, or a
      // chat whose only messages were non-text and got skipped) would
      // otherwise be silently dropped — push those separately so they still
      // show a real name instead of a bare phone number.
      for (const [rawJid, name] of entry.historyDisplayNames.entries()) {
        if (entry.historyBuffer.has(rawJid)) continue; // already carried a name above
        const jid = await resolveJid(entry.sock, rawJid, entry.lidToPhone, this.log);
        if (!jid || entry.historyBuffer.has(jid)) continue;
        await this._pushContactName(studioId, jid, name);
      }
    } catch (err) {
      this.log.error({ err: { message: err.message, stack: err.stack }, studioId }, 'wa-web: history flush failed');
      failed = true;
    }

    entry.historyBuffer.clear();
    entry.historyImportedSoFar = (entry.historyImportedSoFar || 0) + imported;
    return { imported, failed };
  }

  async _notifyBackfillRunning(studioId) {
    await this._notifyWithRetry('/internal/wa-web/backfill-running', { studioId });
  }

  // Pushes a single contact's display name to the Go API — used both by the
  // end-of-backfill sweep above and by the live contacts.upsert/update
  // listeners below, so a name learned at any point (during or long after
  // the initial history sync) reaches an existing conversation instead of
  // only ever being applied once at connect time.
  async _pushContactName(studioId, jid, name) {
    try {
      const res = await fetch(`${this.projectxApiUrl}/internal/wa-web/contact-name`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studioId, jid, displayName: name }),
      });
      if (!res.ok) {
        this.log.warn({ studioId, jid, status: res.status }, 'wa-web: contact-name push non-ok');
      }
    } catch (err) {
      this.log.warn({ err: err.message, studioId, jid }, 'wa-web: contact-name push failed, continuing');
    }
  }

  // Resolves a WhatsApp group's subject (its actual group name) for the live
  // messages.upsert handler below. Without this, a group conversation shows
  // whichever individual member's own pushName happened to arrive on the
  // first message the system ever recorded for that group, since group and
  // 1:1 messages otherwise carry the same shape (see messages.upsert) — the
  // subject only comes from a separate Baileys call, sock.groupMetadata(),
  // never from the message itself. Cached per session (see groupNameCache)
  // so a busy group chat doesn't hit this on every single message.
  async _resolveGroupSubject(sock, entry, jid) {
    const cached = entry.groupNameCache.get(jid);
    if (cached) return cached;
    try {
      const meta = await sock.groupMetadata(jid);
      const subject = meta?.subject?.trim();
      if (subject) {
        entry.groupNameCache.set(jid, subject);
        return subject;
      }
    } catch (err) {
      this.log.warn({ err: err.message, jid }, 'wa-web: groupMetadata lookup failed, falling back to sender name');
    }
    return undefined;
  }

  // Restarts the "chunk stream went quiet" countdown — called on every
  // history-sync chunk (see messaging-history.set), including empty ones,
  // so _onHistorySettled only runs once the stream actually goes quiet, not
  // mid-burst.
  _resetHistorySettleTimer(studioId) {
    const entry = this.sessions.get(studioId);
    if (!entry || entry.historyState !== 'pending') return;
    if (entry.historySettleTimer) clearTimeout(entry.historySettleTimer);
    entry.historySettleTimer = setTimeout(() => {
      this._onHistorySettled(studioId).catch((err) =>
        this.log.error({ err, studioId }, 'wa-web: history import failed'),
      );
    }, HISTORY_SETTLE_MS);
  }

  // Same idea as _resetHistorySettleTimer, but with a much longer delay —
  // used right after issuing a round of fetchMessageHistory requests, whose
  // responses can take noticeably longer to start arriving than the tight
  // HISTORY_SETTLE_MS window allows for (see HISTORY_EXPAND_GRACE_MS). If a
  // real response chunk lands before this fires, the message handler's own
  // call to _resetHistorySettleTimer clears and replaces this with the
  // normal short timer — this one only ever fires standalone when NOTHING
  // came back at all for the whole grace period.
  _armPostExpandGrace(studioId) {
    const entry = this.sessions.get(studioId);
    if (!entry || entry.historyState !== 'pending') return;
    if (entry.historySettleTimer) clearTimeout(entry.historySettleTimer);
    entry.historySettleTimer = setTimeout(() => {
      this._onHistorySettled(studioId).catch((err) =>
        this.log.error({ err, studioId }, 'wa-web: history import failed'),
      );
    }, HISTORY_EXPAND_GRACE_MS);
  }

  // Fires once the chunk stream has been quiet for HISTORY_SETTLE_MS.
  // WhatsApp's automatic post-pairing push is only a shallow "recent
  // messages" preview per chat (confirmed against real traffic — often
  // exactly 1 message for a chat that has dozens on the phone), not real
  // full history. Getting further back requires actively requesting more
  // via sock.fetchMessageHistory per chat (see _expandHistoryOnce) and
  // waiting for the stream to settle again — this function is the loop
  // that keeps doing that until either nothing new comes back or the round
  // budget (historyExpandRoundsLeft) runs out, then hands off to the
  // existing _concludeHistoryImport to actually flush everything buffered.
  async _onHistorySettled(studioId) {
    const entry = this.sessions.get(studioId);
    if (!entry || entry.historyState !== 'pending') return;

    const everSeenNow = entry.historyEverSeenCount || 0;
    if (entry.historyEverSeenAtLastRound !== undefined && everSeenNow <= entry.historyEverSeenAtLastRound) {
      // The last round of fetchMessageHistory calls didn't yield a single
      // new message — every chat is exhausted (or WhatsApp just isn't
      // sending more) — so asking again would just burn round budget for
      // nothing. Finalize now instead.
      await this._concludeHistoryImport(studioId);
      return;
    }

    if (entry.historyEverSeenAtLastRound !== undefined) {
      // A full sync can take several minutes across many rounds — flush
      // whatever this round found to the DB now (instead of only once at
      // the very end) so the inbox actually fills in progressively, then
      // report the real, now-persisted total so the UI's counter reflects
      // what's genuinely visible in the inbox, not just buffered in memory.
      const { failed } = await this._flushHistoryBuffer(studioId);
      if (!failed) {
        this._notifyWithRetry('/internal/wa-web/backfill-progress', { studioId, messageCount: entry.historyImportedSoFar || 0 }, { attempts: 1 }).catch(() => {});
      }
    }

    if (entry.historyExpandRoundsLeft > 0 && entry.historyOldestPerChat.size > 0) {
      entry.historyExpandRoundsLeft--;
      entry.historyEverSeenAtLastRound = everSeenNow;
      const requested = await this._expandHistoryOnce(studioId);
      if (requested === 0) {
        await this._concludeHistoryImport(studioId);
        return;
      }
      // fetchMessageHistory only enqueues the requests — the actual older
      // messages come back later as further messaging-history.set chunks,
      // and responses for a round of ~70 chats took over 5s to even start
      // arriving in testing (confirmed: requests issued, then a 5.3s gap
      // before the first response chunk landed). Arming the normal
      // HISTORY_SETTLE_MS (5s) "quiet" timer immediately here fired and
      // concluded the import RIGHT as real responses were about to start
      // flooding in, silently losing that chat's actual history. A longer
      // one-time grace timer absorbs that startup latency; the instant any
      // response chunk actually lands, the handler's own
      // _resetHistorySettleTimer call below replaces this with the tight
      // 5s-quiet timer, so once real traffic resumes detection stays sharp.
      this._armPostExpandGrace(studioId);
      return;
    }

    await this._concludeHistoryImport(studioId);
  }

  // Actively asks WhatsApp for more of each known chat's history, using the
  // oldest message buffered for it so far as the "everything before this"
  // cursor. Returns how many chats a request was actually sent for (0 means
  // there was nothing left to expand, e.g. every call failed).
  async _expandHistoryOnce(studioId) {
    const entry = this.sessions.get(studioId);
    if (!entry || !entry.sock) return 0;
    let requested = 0;
    for (const [jid, oldest] of entry.historyOldestPerChat.entries()) {
      try {
        await entry.sock.fetchMessageHistory(100, oldest.key, oldest.timestamp);
        requested++;
      } catch (err) {
        this.log.warn({ err: err.message, studioId, jid }, 'wa-web: fetchMessageHistory failed, skipping this chat');
      }
    }
    this.log.info(
      { studioId, requested, chatsKnown: entry.historyOldestPerChat.size, roundsLeft: entry.historyExpandRoundsLeft },
      'wa-web: history deep-fetch round requested',
    );
    return requested;
  }

  async _startSession(studioId, { reconnectAttempts = 0 } = {}) {
    const dataPath = path.join(AUTH_DIR, studioId);
    const { state, saveCreds } = await useEncryptedMultiFileAuthState(dataPath, this.sessionEncryptionKey);
    // fetchLatestBaileysVersion() only reflects whatever version is hardcoded
    // in the Baileys repo's last commit — it goes stale between Baileys
    // releases and gets the handshake rejected with a 405 "Connection
    // Failure" right after "not logged in, attempting registration...",
    // before a QR is ever emitted. fetchLatestWaWebVersion() instead reads
    // the version WhatsApp Web itself is currently serving, so it stays
    // correct even when Baileys hasn't caught up yet.
    const { version } = await fetchLatestWaWebVersion().catch(() => ({ version: undefined }));

    // WhatsApp only ever pushes the post-pairing history dump once, right
    // after a device is freshly linked — not on every plain reconnect of an
    // already-linked session. Gate the whole history-import lifecycle on
    // that so a reconnect can't spuriously reset an already-completed import
    // back to "running", or report a fake "done, 0 messages" that would
    // overwrite a real earlier count.
    const isFreshPairing = !state.creds.registered;

    const entry = {
      status: 'pending',
      qr: null,
      phone: null,
      sock: null,
      historyBuffer: new Map(),
      // jid -> WhatsApp display name, pulled from the same history-sync
      // payload as the messages themselves (see messaging-history.set below).
      // Used to populate contact_identities.display_name during backfill —
      // deliberately NOT used to create a lead (see handleWAWebBackfillOne /
      // HandleInboundWAWebBackfill on the Go side, which already keep
      // history import from spawning phantom leads on purpose).
      historyDisplayNames: new Map(),
      // jid -> { key: WAMessageKey, timestamp } for the OLDEST message seen
      // so far in that chat. WhatsApp's automatic post-pairing push is only
      // a shallow "recent messages" preview per chat (often just 1), not
      // real full history — going further back requires actively calling
      // sock.fetchMessageHistory(count, oldestMsgKey, oldestMsgTimestamp)
      // per chat, using this as the cursor (see _expandHistoryOnce below).
      historyOldestPerChat: new Map(),
      // Counts down each deep-fetch round in _expandHistoryOnce — a hard
      // cap (independent of HISTORY_SYNC_TIMEOUT_MS) so one chat with
      // genuinely thousands of messages can't keep the whole sync spinning
      // forever; 25 rounds * ~100 msgs/chat is generous for a real account.
      historyExpandRoundsLeft: 25,
      // 'pending' while listening for Baileys' one-time post-pairing history
      // push; 'done' once concluded (see _concludeHistoryImport); 'inert' for
      // a resumed (non-fresh) session, which never gets one, so there's
      // nothing to wait for or report.
      historyState: isFreshPairing ? 'pending' : 'inert',
      historyTimer: null,
      // Debounce timer reset on every history-sync chunk (see
      // messaging-history.set below) — concludes the import once the chunk
      // stream goes quiet for HISTORY_SETTLE_MS, rather than trusting
      // Baileys' own (unreliable) isLatest flag.
      historySettleTimer: null,
      historyImportedCount: undefined,
      historyImportFailed: undefined,
      // @lid (WhatsApp's internal linked-device ID) -> real @c.us phone JID.
      // Baileys' history sync doesn't expose this mapping (see
      // 'chats.phoneNumberShare' listener below for how it's actually
      // populated), so a @lid chat only gets a display phone number once
      // WhatsApp shares it — not immediately for every contact.
      lidToPhone: new Map(),
      // Group JID (@g.us) -> resolved subject, so the live message handler
      // doesn't hit sock.groupMetadata() (a network round-trip) on every
      // single incoming group message — see _resolveGroupSubject below.
      // Group renames are rare enough that a per-session cache (cleared on
      // reconnect) is an acceptable staleness window.
      groupNameCache: new Map(),
      reconnectAttempts,
    };
    this.sessions.set(studioId, entry);

    const sock = makeWASocket({
      auth: state,
      version,
      // Without this Baileys only syncs app-state (contacts, minimal recent
      // context) after pairing — 'messaging-history.set' never fires with
      // real chat messages, so backfillHistory() always imports 0.
      syncFullHistory: true,
      // Baileys 7.x's OWN default for this rejects syncType FULL outright
      // (`shouldSyncHistoryMessage: ({ syncType }) => syncType !== FULL`,
      // see its Defaults/index.js) — and FULL is exactly the sync chunk
      // that carries real prior chat history; RECENT/INITIAL_BOOTSTRAP
      // chunks alone can come back with zero messages. Confirmed via
      // production logs: a FULL notification logged "process: false" and
      // never reached our messaging-history.set handler at all, which is
      // why history import kept reporting 0 even on a fresh pairing.
      shouldSyncHistoryMessage: () => true,
      logger: this.log.child({ studioId, component: 'baileys' }),
      printQRInTerminal: false,
    });
    entry.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, qr, lastDisconnect } = update;

      if (qr) {
        try {
          entry.qr = await QRCode.toDataURL(qr, { width: 300, margin: 2 });
          entry.status = 'qr';
          this.log.info({ studioId }, 'wa-web: qr generated');
        } catch (err) {
          this.log.error({ err }, 'wa-web: qrcode generation failed');
        }
        return;
      }

      if (connection === 'open') {
        const phone = (sock.user?.id || '').split(':')[0].split('@')[0];
        entry.status = 'connected';
        entry.qr = null;
        entry.phone = phone;
        entry.reconnectAttempts = 0;
        this.log.info({ studioId, phone }, 'wa-web: connected');
        await this._notifyConnected(studioId, phone);

        if (entry.historyState === 'pending') {
          await this._notifyBackfillRunning(studioId);
          entry.historyTimer = setTimeout(() => {
            this._concludeHistoryImport(studioId).catch((err) =>
              this.log.error({ err, studioId }, 'wa-web: history import (timeout path) failed'),
            );
          }, HISTORY_SYNC_TIMEOUT_MS);
        }
        return;
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        this.log.warn({ studioId, statusCode, loggedOut }, 'wa-web: disconnected');

        if (entry.historyTimer) {
          clearTimeout(entry.historyTimer);
          entry.historyTimer = null;
        }
        entry.status = 'pending';
        entry.qr = null;
        this.sessions.delete(studioId);
        await this._notifyDisconnected(studioId);

        if (loggedOut) {
          // Session was explicitly logged out (e.g. unlinked from the phone) —
          // the stored auth is no longer valid, so clear it and wait for a
          // fresh QR scan rather than looping on a dead credential set.
          rmSync(dataPath, { recursive: true, force: true });
        }
        if (entry.intentionalDisconnect) return;

        // Reconnect with exponential backoff (capped at 30s) — a tight,
        // unthrottled reconnect loop on a genuine protocol/handshake failure
        // just hammers WhatsApp's servers repeatedly instead of recovering.
        const attempts = (entry.reconnectAttempts || 0) + 1;
        const delayMs = Math.min(30_000, 1000 * 2 ** (attempts - 1));
        this.log.info({ studioId, attempts, delayMs }, 'wa-web: reconnecting after backoff');
        setTimeout(() => {
          this._ensureSession(studioId, { reconnectAttempts: attempts }).catch((err) =>
            this.log.error({ err, studioId }, 'wa-web: reconnect after disconnect failed'),
          );
        }, delayMs);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const msg of messages) {
        // Group messages carry the group's @g.us JID as remoteJid — the same
        // one for every message in that group regardless of which member
        // sent it — so a group comes through as one conversation thread
        // (not split per-member), same as the messaging-history.set
        // (backfill) handler below.

        // fromMe messages are forwarded too, not discarded — the Go side
        // dedupes these against messages our own outbound worker already
        // sent (matched by WhatsApp message ID, see waWebSender.SendText).
        // A fromMe message that ISN'T one of ours is one the studio typed
        // directly into WhatsApp on the linked phone, and needs recording
        // just as much as a customer's reply does.
        const rawText = extractMessageText(msg.message);
        let text = resolveMentions(rawText, msg.message, entry.historyDisplayNames);
        this.log.info(
          { studioId, from: msg.key?.remoteJid, fromMe: !!msg.key?.fromMe, body: text.slice(0, 50) },
          'wa-web: message received',
        );
        if (!text) continue;

        // An image/video/audio(voice note)/document/sticker gets its actual
        // bytes downloaded and forwarded as a real attachment — previously
        // every one of these came through as nothing but a placeholder
        // label ("[Image]" etc, see extractMessageText above) with no real
        // content at all. A shared location has no bytes to download (just
        // coordinates), so it's extracted separately and folded into the
        // Go side's message body as readable text instead.
        let attachment = null;
        if (classifyWAMedia(msg.message)) {
          try {
            attachment = await this._downloadAndUploadWAMedia(sock, msg);
            if (attachment && MEDIA_PLACEHOLDER_TEXT.has(text)) text = '';
          } catch (err) {
            this.log.error({ err: err.message, studioId, messageId: msg.key?.id }, 'wa-web: media download/upload failed — recording placeholder text only');
          }
        }
        const location = extractWALocation(msg.message);

        const remoteJid = msg.key?.remoteJid || '';
        const isGroup = remoteJid.endsWith('@g.us');
        // For a group, the CONVERSATION's name is the group's own subject,
        // not whichever member happens to have sent this particular message
        // — pushName is always that individual member's own name, never the
        // group's. Resolve the real group subject via a separate Baileys
        // call; if that lookup fails for any reason, fall back to the old
        // (wrong but non-empty) behavior rather than sending no name at all.
        let displayName = !msg.key?.fromMe ? (msg.pushName || undefined) : undefined;
        // Which specific member sent THIS message — separate from the
        // conversation-level displayName above. msg.key.participant is only
        // present on group messages (Baileys sets it to the sender's own
        // JID within the group); msg.pushName on a group message is already
        // that member's own name (not the group's), so capture it here
        // before displayName gets overwritten with the group subject below.
        // Without this, every message in a group looked identical in the
        // Inbox — no way to tell which member actually sent which one.
        let participantJid;
        let participantName;
        if (isGroup && msg.key?.participant) {
          participantJid = await resolveJid(sock, msg.key.participant, entry.lidToPhone, this.log);
          participantName = msg.pushName || undefined;
        }
        // Learn this sender's name for future @-mention resolution (see
        // resolveMentions above) — historyDisplayNames otherwise only grows
        // during the one-time backfill sync, so a group member who joined
        // after that (or was never captured there) would stay unresolvable
        // forever even after they'd sent plenty of messages themselves.
        const mentionLearnJid = participantJid || (!msg.key?.fromMe ? remoteJid : undefined);
        const mentionLearnName = participantName || (!msg.key?.fromMe ? msg.pushName : undefined);
        if (mentionLearnJid && mentionLearnName && !entry.historyDisplayNames.has(mentionLearnJid)) {
          entry.historyDisplayNames.set(mentionLearnJid, mentionLearnName);
        }
        if (isGroup) {
          const subject = await this._resolveGroupSubject(sock, entry, remoteJid);
          displayName = subject || displayName;
        }

        await this._forwardInbound(studioId, {
          from: await resolveJid(sock, remoteJid, entry.lidToPhone, this.log),
          text,
          messageId: msg.key.id,
          timestamp: Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000),
          fromMe: !!msg.key?.fromMe,
          // WhatsApp attaches the sender's own display name to every message
          // they send — pushName — so a brand-new contact gets a real name
          // immediately, without waiting on history sync to (maybe) supply
          // one later. IS present on our own fromMe messages too (confirmed
          // via logs) — but there it's the studio's OWN account name, not
          // the customer's, and must never be used as their display name
          // (this got a real contact's identity permanently locked to the
          // studio's own name on their first-ever, studio-sent message).
          // For a group, this is the resolved group subject instead (see
          // isGroup above), not any individual member's name.
          pushName: displayName,
          // Only ever set for a group message — the actual sending member,
          // distinct from the group-level pushName above.
          participantJid,
          participantName,
          attachment,
          location,
        });
      }
    });

    // Baileys' delivery/read ack events for messages we sent. Mirrors what
    // Meta's WhatsApp Cloud API webhook already gives us (see
    // Service.HandleStatus) so the Inbox's tick icons work for WA-Web too.
    sock.ev.on('messages.update', (updates) => {
      for (const { key, update } of updates) {
        if (!key?.fromMe || !key?.id || update?.status == null) continue;
        const status = { 0: 'failed', 3: 'delivered', 4: 'read', 5: 'read' }[update.status];
        if (!status) continue; // PENDING/SERVER_ACK — no-op
        this._forwardStatus(studioId, { messageId: key.id, status });
      }
    });

    // Buffer Baileys' automatic post-pairing history push. Fires in one or
    // more chunks (`syncType`-dependent) shortly after a fresh QR link. Does
    // NOT trust `isLatest` to mean "sync is fully done" — see
    // HISTORY_SETTLE_MS's comment for why that flag is unreliable here.
    // Instead, every chunk (whether or not it carries anything importable)
    // resets a settle timer at the bottom of this handler; the import is
    // concluded once that timer fires with no new chunk having arrived.
    sock.ev.on('messaging-history.set', async ({ chats, contacts, messages, isLatest, syncType, progress }) => {
      // Always log the raw chunk, even when nothing ends up qualifying below —
      // otherwise a chunk that arrives but yields zero importable messages
      // (all group chats, all non-text content, etc.) looks identical in the
      // logs to the sync never having fired at all, and that distinction
      // matters for diagnosing "why did nothing import".
      this.log.info(
        { studioId, syncType, isLatest, progress, chatsInChunk: chats?.length ?? 0, messagesInChunk: messages?.length ?? 0 },
        'wa-web: history-sync chunk received',
      );

      if (entry.historyState !== 'pending') return; // resumed session — nothing to capture

      // Same chunk carries each chat's WhatsApp display name (chats[].name /
      // .displayName, contacts[].name) alongside the messages — capture it so
      // the imported conversation shows a real name instead of a bare phone
      // number. Keyed by the raw (pre-resolution) id for now; re-keyed under
      // the resolved jid below once we know it, since chats/contacts here can
      // reference a contact by either its @lid or phone form.
      let namesInChunk = 0;
      for (const c of chats || []) {
        const name = c.displayName || c.name;
        if (name && c.id) { entry.historyDisplayNames.set(c.id, name); namesInChunk++; }
      }
      for (const c of contacts || []) {
        if (c.name && c.id) { entry.historyDisplayNames.set(c.id, c.name); namesInChunk++; }
      }
      // Diagnostic: dump exactly what WhatsApp handed us for chats/contacts —
      // id + name/displayName as-is, before any jid resolution — so a
      // "why didn't the name show up" report can be checked against the raw
      // wire data instead of guessing about jid-format mismatches blind.
      if ((chats?.length ?? 0) > 0 || (contacts?.length ?? 0) > 0) {
        this.log.info(
          {
            studioId,
            namesInChunk,
            totalNamesKnown: entry.historyDisplayNames.size,
            chatsSample: (chats || []).slice(0, 10).map((c) => ({ id: c.id, name: c.name, displayName: c.displayName })),
            contactsSample: (contacts || []).slice(0, 10).map((c) => ({ id: c.id, name: c.name })),
          },
          'wa-web: history-sync chunk — chat/contact names seen',
        );
      }

      if (!messages?.length) {
        this._resetHistorySettleTimer(studioId);
        return;
      }
      let skippedNoJid = 0;
      let skippedNoText = 0;
      let namedMessages = 0;
      let unnamedMessages = 0;
      const unmatchedSample = [];
      for (const msg of messages) {
        // fromMe (a message the studio itself sent) is imported too, same as
        // live messages (see handleWAWebBackfillOne on the Go side, which
        // already records it as outbound/SourceStudioUser) — a chat whose
        // history is mostly or entirely outbound must not come out as "no
        // history to import" just because the customer's replies happen to
        // be sparse or absent.
        const rawJid = msg.key.remoteJid;
        const jid = await resolveJid(sock, rawJid, entry.lidToPhone, this.log);
        if (!jid) { skippedNoJid++; continue; } // no resolvable jid at all
        const rawText = extractMessageText(msg.message);
        if (!rawText) { skippedNoText++; continue; }
        // chats[]/contacts[] essentially never carry a name for a 1:1 chat
        // (confirmed by direct log inspection — WhatsApp's linked-device
        // protocol doesn't sync the phone's private address book to a web
        // session at all, only group subjects and a couple of system
        // entries). msg.pushName — the sender's own self-declared WhatsApp
        // display name, broadcast on every message they send — is the only
        // other name source available, and IS present on historical messages
        // same as live ones. Not the phone's saved contact name, but the
        // closest thing actually obtainable here; only trust it for
        // messages actually from the contact (fromMe's pushName is the
        // studio's own name, not theirs).
        const name = entry.historyDisplayNames.get(rawJid) || entry.historyDisplayNames.get(jid)
          || (!msg.key.fromMe ? msg.pushName : undefined);
        if (name) {
          entry.historyDisplayNames.set(jid, name); // ensure it's reachable under the resolved key too
          namedMessages++;
        } else {
          unnamedMessages++;
          if (unmatchedSample.length < 10) unmatchedSample.push({ rawJid, jid, fromMe: !!msg.key.fromMe, pushName: msg.pushName });
        }
        const text = resolveMentions(rawText, msg.message, entry.historyDisplayNames);
        const bucket = entry.historyBuffer.get(jid) || [];
        const ts = Number(msg.messageTimestamp) || Math.floor(Date.now() / 1000);
        bucket.push({
          from: jid,
          text,
          messageId: msg.key.id,
          timestamp: ts,
          fromMe: !!msg.key.fromMe,
        });
        entry.historyBuffer.set(jid, bucket);
        // Monotonic "ever seen" counter, independent of historyBuffer
        // itself — historyBuffer gets cleared on each incremental flush
        // (see _flushHistoryBuffer), so summing it no longer reflects total
        // progress across rounds. This is what growth-detection and the
        // live progress counter actually track.
        entry.historyEverSeenCount = (entry.historyEverSeenCount || 0) + 1;
        // Track the oldest message's own WAMessageKey (remoteJid as
        // WhatsApp sent it, not our resolved jid — fetchMessageHistory
        // needs the original key shape) so a later deep-fetch round can use
        // it as the "give me what's before this" cursor.
        const oldest = entry.historyOldestPerChat.get(jid);
        if (!oldest || ts < oldest.timestamp) {
          entry.historyOldestPerChat.set(jid, { key: msg.key, timestamp: ts });
        }
      }
      // Diagnostic: for every message that DIDN'T resolve to a known name,
      // show exactly what jid we looked it up under vs what's actually in
      // historyDisplayNames — pinpoints a jid-format mismatch (e.g. chats[]
      // keyed by @lid while messages arrive keyed by phone JID) instead of
      // guessing about it.
      if (namedMessages || unnamedMessages) {
        this.log.info(
          { studioId, namedMessages, unnamedMessages, unmatchedSample, knownNameKeys: [...entry.historyDisplayNames.keys()].slice(0, 20) },
          'wa-web: history-sync chunk — name match results',
        );
      }
      if (skippedNoJid || skippedNoText) {
        this.log.info({ studioId, skippedNoJid, skippedNoText }, 'wa-web: history-sync chunk — messages skipped');
      }
      this._resetHistorySettleTimer(studioId);
    });

    // Fired when WhatsApp explicitly shares the real phone number behind a
    // @lid chat (a SHARE_PHONE_NUMBER protocol message) — the only source
    // Baileys exposes for @lid -> phone-number resolution. Not guaranteed
    // for every contact, so @lid chats without one just display the LID.
    sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => {
      if (!lid || !jid) return;
      entry.lidToPhone.set(lid, normalizeJid(jid, entry.lidToPhone));
      this.log.info({ studioId, lid, jid }, 'wa-web: resolved @lid to phone number');
    });

    // The actual source of a contact's saved name — confirmed by direct log
    // inspection that messaging-history.set's own chats[]/contacts[] arrays
    // carry a `name` for group chats and little else; a 1:1 chat's saved
    // address-book name (what shows in the phone's own WhatsApp app) comes
    // through WhatsApp's separate contact app-state sync instead, which
    // Baileys surfaces as these three events — 'contacts.set' fires once
    // with the full list on a fresh pairing's initial sync (parallel to
    // 'messaging-history.set' for messages), 'contacts.upsert'/'.update'
    // fire incrementally afterward. `c.name` is the phone's saved contact
    // name (set on this device); `c.notify` is the fallback — the pushName
    // the other party set on their own account. Fires independently of
    // message history sync and can arrive before, during, or well after it,
    // so every name here is both cached (for backfill/live message-name
    // lookups still in flight) and pushed immediately (in case backfill has
    // already concluded and a conversation is already sitting there with no
    // name).
    const onContacts = async (contacts) => {
      for (const c of contacts || []) {
        const name = c.name || c.notify;
        if (!name || !c.id) continue;
        // Never record the studio's own account as if it were a contact —
        // WhatsApp's contact sync includes a self-entry, and its "name" is
        // the studio's own WhatsApp profile name (e.g. the studio's brand),
        // not a customer's. Matched by stripped numeric prefix so it still
        // catches device-suffixed / @lid forms of the same own-number.
        const numericId = c.id.replace(/^(\d+).*$/, '$1');
        if (entry.phone && numericId === entry.phone.replace(/^\+/, '')) continue;
        entry.historyDisplayNames.set(c.id, name);
        const jid = await resolveJid(sock, c.id, entry.lidToPhone, this.log);
        if (jid) {
          entry.historyDisplayNames.set(jid, name);
          await this._pushContactName(studioId, jid, name);
        }
      }
    };
    sock.ev.on('contacts.set', ({ contacts }) => onContacts(contacts));
    sock.ev.on('contacts.upsert', onContacts);
    sock.ev.on('contacts.update', onContacts);
  }

  // POSTs with a few retries (backing off) so a transient Go-API restart
  // right when a session connects/disconnects doesn't leave channel_accounts
  // permanently out of sync with the real session state. Each attempt is
  // logged; a final failure is logged as an error but never throws — the
  // periodic reconciliation loop (startStatusReconciliation) is the backstop
  // that eventually corrects the DB even if every retry here fails.
  async _notifyWithRetry(path, body, { attempts = 4 } = {}) {
    for (let i = 1; i <= attempts; i++) {
      try {
        const res = await fetch(`${this.projectxApiUrl}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.ok) return true;
        this.log.warn({ path, body, status: res.status, attempt: i }, 'wa-web: notify non-ok');
      } catch (err) {
        this.log.warn({ err: err.message, path, body, attempt: i }, 'wa-web: notify failed, retrying');
      }
      if (i < attempts) await sleep(i * 1000);
    }
    this.log.error({ path, body }, 'wa-web: notify failed after all retries — will self-heal on next status reconciliation');
    return false;
  }

  async _notifyConnected(studioId, phone) {
    await this._notifyWithRetry('/internal/wa-web/connected', { studioId, phone });
  }

  async _notifyDisconnected(studioId) {
    await this._notifyWithRetry('/internal/wa-web/disconnected', { studioId });
  }

  // Periodic backstop: re-pushes the real in-memory session status for every
  // known session to the Go API, so channel_accounts.status can never drift
  // permanently out of sync even if a connect/disconnect notification was
  // missed entirely (e.g. Go API was down through all retry attempts above).
  startStatusReconciliation(intervalMs = 60_000) {
    setInterval(() => {
      for (const [studioId, s] of this.sessions.entries()) {
        if (s.status === 'connected' && s.phone) {
          this._notifyWithRetry('/internal/wa-web/connected', { studioId, phone: s.phone }, { attempts: 1 })
            .catch(() => {});
        }
      }
    }, intervalMs);
  }

  // Downloads an inbound attachment via Baileys (the only side that can
  // reach WhatsApp's media CDN) and pushes the bytes to the Go API to be
  // saved under ./uploads, getting back the URL to reference from the
  // message row — mirrors tg-web's _downloadAndUploadMedia.
  async _downloadAndUploadWAMedia(sock, msg) {
    const media = classifyWAMedia(msg.message);
    if (!media) return null;

    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { logger: this.log, reuploadRequest: sock.updateMediaMessage });
    if (!buffer || buffer.length === 0) return null;

    const form = new FormData();
    form.append('mimeType', media.mimeType || '');
    form.append('file', new Blob([buffer]), media.fileName || 'file');

    const res = await fetch(`${this.projectxApiUrl}/internal/wa-web/media`, { method: 'POST', body: form });
    if (!res.ok) throw new Error(`media upload failed: HTTP ${res.status}`);
    const body = await res.json();
    return { url: body.url, type: media.type, mime: media.mimeType, name: body.name };
  }

  async _forwardInbound(studioId, { from, text, messageId, timestamp, fromMe, pushName, participantJid, participantName, attachment, location }) {
    try {
      const res = await fetch(`${this.projectxApiUrl}/internal/wa-web/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studioId, from, text, messageId, timestamp, fromMe: !!fromMe, pushName, participantJid, participantName,
          attachmentUrl: attachment?.url, attachmentType: attachment?.type,
          attachmentMime: attachment?.mime, attachmentName: attachment?.name,
          latitude: location?.latitude, longitude: location?.longitude,
          locationName: location?.name, locationAddress: location?.address,
        }),
      });
      const body = await res.text();
      this.log.info({ studioId, from, status: res.status, body }, 'wa-web: forwarded inbound');
    } catch (err) {
      this.log.error({ err, studioId }, 'wa-web: forward inbound failed');
    }
  }

  async _forwardStatus(studioId, { messageId, status }) {
    try {
      await fetch(`${this.projectxApiUrl}/internal/wa-web/message-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studioId, messageId, status }),
      });
    } catch (err) {
      this.log.error({ err, studioId, messageId }, 'wa-web: forward status failed');
    }
  }
}

// Pulls the plain-text body out of a Baileys message object. Plain-text
// messages carry it directly (`conversation` / `extendedTextMessage`), but
// disappearing messages and view-once messages wrap the real content one
// level deeper — read literally, those wrappers have no text of their own,
// so a message can be 100% real text and still come back empty without
// unwrapping them first. Recurses since these wrappers can nest (e.g. a
// view-once message sent with disappearing messages also on).
function extractMessageText(message) {
  if (!message) return '';
  if (message.conversation) return message.conversation;
  if (message.extendedTextMessage?.text) return message.extendedTextMessage.text;
  // Media messages carry their text as a caption, not conversation/
  // extendedTextMessage — without reading these, every photo/video a
  // customer sends (very common mid-conversation: gym selfies, payment
  // screenshots, etc.) came back as "" and the whole message was dropped,
  // both live and during backfill (both paths call this same function).
  if (message.imageMessage?.caption) return message.imageMessage.caption;
  if (message.videoMessage?.caption) return message.videoMessage.caption;
  if (message.documentMessage?.caption) return message.documentMessage.caption;
  // Tapping a button/list option (e.g. picking a trial date/time slot) is a
  // real reply with real content, just shaped differently on the wire —
  // prefer the human-readable label over the raw row/button id.
  if (message.buttonsResponseMessage) {
    return message.buttonsResponseMessage.selectedDisplayText || message.buttonsResponseMessage.selectedButtonId || '';
  }
  if (message.listResponseMessage) {
    return message.listResponseMessage.title
      || message.listResponseMessage.singleSelectReply?.selectedRowId
      || '';
  }
  if (message.templateButtonReplyMessage?.selectedDisplayText) return message.templateButtonReplyMessage.selectedDisplayText;
  // Content types with no text at all — still worth a placeholder so the
  // conversation shows the customer engaged at this point instead of this
  // turn vanishing from history entirely (e.g. a voice-note reply looking
  // like the customer never responded).
  if (message.audioMessage) return message.audioMessage.ptt ? '[Voice note]' : '[Audio]';
  if (message.stickerMessage) return '[Sticker]';
  if (message.locationMessage || message.liveLocationMessage) return '[Location]';
  if (message.contactMessage || message.contactsArrayMessage) return '[Contact card]';
  if (message.imageMessage) return '[Image]';
  if (message.videoMessage) return '[Video]';
  if (message.documentMessage) return '[Document]';
  const wrapped =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message ||
    message.documentWithCaptionMessage?.message;
  return wrapped ? extractMessageText(wrapped) : '';
}

// Placeholder bodies extractMessageText returns for a media type we now
// actually download — once the real attachment comes through, showing both
// the attachment AND a redundant "[Image]" line above it is just noise;
// cleared to '' by the caller once the download succeeds (an unknown/failed
// download keeps the placeholder, so the turn doesn't look like it vanished).
const MEDIA_PLACEHOLDER_TEXT = new Set(['[Image]', '[Video]', '[Audio]', '[Voice note]', '[Sticker]', '[Document]']);

// Mirrors tg-web's classifyMedia — maps a Baileys message to what to
// download and how to label it. Returns null for a text/location/contact/
// reaction message, i.e. nothing with actual media bytes to fetch.
function classifyWAMedia(message) {
  if (!message) return null;
  if (message.imageMessage) return { type: 'image', mimeType: message.imageMessage.mimetype || 'image/jpeg', fileName: 'image.jpg' };
  if (message.videoMessage) return { type: 'video', mimeType: message.videoMessage.mimetype || 'video/mp4', fileName: 'video.mp4' };
  if (message.audioMessage) {
    const voice = !!message.audioMessage.ptt;
    return { type: 'audio', mimeType: message.audioMessage.mimetype || 'audio/ogg', fileName: voice ? 'voice-note.ogg' : 'audio.ogg' };
  }
  if (message.documentMessage) return { type: 'document', mimeType: message.documentMessage.mimetype, fileName: message.documentMessage.fileName || 'file' };
  // A sticker is a static/animated webp image — same 'image' Attachment
  // type as a photo, which the Go/web side already knows how to render.
  if (message.stickerMessage) return { type: 'image', mimeType: message.stickerMessage.mimetype || 'image/webp', fileName: 'sticker.webp' };
  const wrapped =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message ||
    message.documentWithCaptionMessage?.message;
  return wrapped ? classifyWAMedia(wrapped) : null;
}

// WhatsApp has no attachment concept for a shared location — just
// coordinates (+ optional name/address) on the message itself — so this
// returns plain data for the caller to fold into the message body as text,
// not something routed through _downloadAndUploadWAMedia.
function extractWALocation(message) {
  if (!message) return null;
  const loc = message.locationMessage || message.liveLocationMessage;
  if (loc && (loc.degreesLatitude || loc.degreesLongitude)) {
    return { latitude: loc.degreesLatitude, longitude: loc.degreesLongitude, name: loc.name || '', address: loc.address || '' };
  }
  const wrapped =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message;
  return wrapped ? extractWALocation(wrapped) : null;
}

// WhatsApp's @-mention syntax embeds the mentioned person's raw numeric JID
// directly in the message text (e.g. "@264033282334953"), not their name —
// contextInfo.mentionedJid gives the list of who was mentioned, in the same
// numeric form embedded in the text, but still no names. Without this, a
// group message mentioning someone showed raw WhatsApp IDs instead of a
// readable name. Resolves against whatever name we already know for that
// JID (from history sync or an earlier message of theirs — see
// historyDisplayNames) and leaves the raw number as-is if we don't know
// them yet, rather than guessing.
function resolveMentions(text, message, displayNames) {
  const mentioned = message?.extendedTextMessage?.contextInfo?.mentionedJid;
  if (!mentioned?.length || !text.includes('@')) return text;
  let out = text;
  for (const jid of mentioned) {
    const digits = jid.split('@')[0];
    if (!digits) continue;
    const name = displayNames.get(jid)
      || displayNames.get(`${digits}@s.whatsapp.net`)
      || displayNames.get(`${digits}@c.us`)
      || displayNames.get(`${digits}@lid`);
    if (name) out = out.split('@' + digits).join('@' + name);
  }
  return out;
}

// WhatsApp JIDs can carry a ":<deviceId>" suffix on the user portion for
// multi-device addressing (e.g. "917483974512:0@s.whatsapp.net" — device 0
// of that number). We identify contacts by phone number, not by which of
// their devices sent a given message, so this must be stripped before the
// JID is used as a conversation/contact key — otherwise the same person
// messaging from two devices (or even just Baileys echoing back a fromMe
// send with the device-qualified form) would fragment into multiple
// contacts, or display as "917483974512:0" instead of a clean number.
function stripDeviceSuffix(jid) {
  return jid.replace(/^(\d+):\d+@/, '$1@');
}

// Normalizes a Baileys JID to the @c.us / @lid convention the Go API's
// identity-stitching logic already expects (it previously only ever saw
// whatsapp-web.js's addressing scheme). Cache-only — does not attempt a
// fresh lookup. Used where the jid in hand is already a real phone JID
// (e.g. the target of a chats.phoneNumberShare event) or where an async
// lookup genuinely isn't possible.
function normalizeJid(jid, lidToPhone) {
  if (!jid) return jid;
  jid = stripDeviceSuffix(jid);
  if (jid.endsWith('@s.whatsapp.net')) return jid.replace('@s.whatsapp.net', '@c.us');
  if (jid.endsWith('@lid') && lidToPhone?.has(jid)) return lidToPhone.get(jid);
  return jid; // unresolved @lid and @g.us pass through as-is
}

// Actively resolves a @lid JID to the real phone number behind it, using
// Baileys' LIDMappingStore (sock.signalRepository.lidMapping) — added in
// Baileys 7.x specifically to make this possible. Older 6.x had no such
// API; the only signal was a passive chats.phoneNumberShare event that
// WhatsApp fires at its own discretion, which left most @lid contacts
// permanently showing as a raw numeric ID instead of a phone number.
// Falls back to the cache-only behavior (and ultimately the raw jid) if
// the lookup throws or comes back empty — WhatsApp doesn't guarantee a
// mapping is available for every contact.
async function resolveJid(sock, jid, lidToPhone, log) {
  if (!jid) return jid;
  jid = stripDeviceSuffix(jid);
  if (jid.endsWith('@s.whatsapp.net')) return jid.replace('@s.whatsapp.net', '@c.us');
  if (!jid.endsWith('@lid')) return jid; // @g.us passes through as-is
  if (lidToPhone.has(jid)) return lidToPhone.get(jid);
  try {
    const pn = await sock.signalRepository?.lidMapping?.getPNForLID(jid);
    if (pn) {
      const resolved = stripDeviceSuffix(pn.endsWith('@s.whatsapp.net') ? pn.replace('@s.whatsapp.net', '@c.us') : pn);
      lidToPhone.set(jid, resolved);
      log?.info({ lid: jid, resolved }, 'wa-web: resolved @lid to phone number via lidMapping store');
      return resolved;
    }
  } catch (err) {
    log?.warn({ err: err.message, lid: jid }, 'wa-web: lidMapping lookup failed, leaving unresolved');
  }
  return jid; // no mapping available yet — display the raw lid until one is
}

// Converts a stored contact value (bare digits, or already-suffixed
// @c.us/@lid from the Go side) into a Baileys-addressable JID.
function toJid(to) {
  if (to.endsWith('@c.us')) return to.replace('@c.us', '@s.whatsapp.net');
  if (to.endsWith('@lid') || to.endsWith('@s.whatsapp.net') || to.endsWith('@g.us')) return to;
  const digits = to.replace(/[^\d]/g, '');
  return `${digits}@s.whatsapp.net`;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

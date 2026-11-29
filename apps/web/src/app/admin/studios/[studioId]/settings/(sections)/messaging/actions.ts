'use server';

import { revalidatePath } from 'next/cache';
import {
  saveAIActiveHours, saveAIReplyDelay, saveColdLeadThresholds, saveInitialContactDelay, saveStaffActiveWindow,
  saveWhatsAppDailyMessageLimit, saveWhatsAppSendSpacing,
} from '../../actions';
import { runAll, type Save } from './saveResult';

// One Server Action per card, built on the existing per-setting PUTs in settings/actions.ts. Each returns what FormCard expects.
async function done(studioId: string, res: Save): Promise<Save> {
  if (res.ok) revalidatePath(`/admin/studios/${studioId}/settings/messaging`);
  return res;
}

export async function saveSending(studioId: string, gapSeconds: number, dailyLimit: number): Promise<Save> {
  return done(studioId, await runAll({
    gap: () => saveWhatsAppSendSpacing(studioId, gapSeconds),
    limit: () => saveWhatsAppDailyMessageLimit(studioId, dailyLimit),
  }));
}

export async function saveColdLeads(studioId: string, neverRepliedDays: number, quietDays: number): Promise<Save> {
  return done(studioId, await runAll({ cold: () => saveColdLeadThresholds(studioId, neverRepliedDays, quietDays) }));
}

export async function saveTiming(studioId: string, firstMessageMinutes: number, aiReplySeconds: number, staffWindowMinutes: number): Promise<Save> {
  return done(studioId, await runAll({
    firstDelay: () => saveInitialContactDelay(studioId, firstMessageMinutes),
    aiDelay: () => saveAIReplyDelay(studioId, aiReplySeconds),
    staffWindow: () => saveStaffActiveWindow(studioId, staffWindowMinutes),
  }));
}

export async function saveAiHours(studioId: string, enabled: boolean, start: string, end: string, timezone: string): Promise<Save> {
  return done(studioId, await runAll({ hours: () => saveAIActiveHours(studioId, enabled, start, end, timezone) }));
}

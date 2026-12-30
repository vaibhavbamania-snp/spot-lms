import { ViolationType } from '@prisma/client';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export interface ModerationResult {
  cleanContent: string;
  isBlocked: boolean;
  reasons: string[];
  violationType?: ViolationType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH';
  source: 'RULES' | 'DETOXIFY' | 'RULES+DETOXIFY';
}

const PROFANE_TERMS = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'damn', 'stfu', 'bullshit',
  'idiot', 'moron', 'stupid', 'loser', 'dumbass', 'retard', 'slut', 'whore',
  'crap', 'shut up', 'dick', 'pussy', 'cunt', 'motherfucker', 'kill yourself',
];

// Escape regex metacharacters
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Track recent messages per user for spam & repeat detection (with bounded cleanup)
const recentByUser = new Map<string, Array<{ text: string; ts: number }>>();
const MAX_HISTORY_PER_USER = 10;
const SPAM_WINDOW_MS = 10_000;
const SPAM_MAX_MESSAGES = 5;
const REPEAT_WINDOW_MS = 30_000;

function normalizeLeetspeak(input: string): string {
  return input
    .toLowerCase()
    .replace(/@/g, 'a')
    .replace(/0/g, 'o')
    .replace(/1|!/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5|\$/g, 's')
    .replace(/7/g, 't')
    .replace(/[._\-*]+/g, '')
    .replace(/(.)\1{2,}/g, '$1$1');
}

function detectProfanity(text: string): string[] {
  const lowered = text.toLowerCase();
  const normalized = normalizeLeetspeak(text);
  const hits: string[] = [];

  for (const term of PROFANE_TERMS) {
    const pattern = new RegExp(`\\b${escapeRegex(term)}\\b`, 'i');
    const compact = term.replace(/\s+/g, '');
    if (pattern.test(lowered) || normalized.includes(compact)) {
      hits.push(term);
    }
  }
  return Array.from(new Set(hits));
}

function isExcessiveCaps(text: string): boolean {
  const letters = text.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 10) return false;
  const upper = letters.replace(/[^A-Z]/g, '').length;
  return upper / letters.length >= 0.75;
}

function checkSpamAndRepeats(userId: string, text: string): { isSpam: boolean; isRepeat: boolean } {
  const now = Date.now();
  const normalizedText = text.trim().toLowerCase();
  const entries = (recentByUser.get(userId) ?? []).filter((e) => now - e.ts <= REPEAT_WINDOW_MS);

  const recentInBurst = entries.filter((e) => now - e.ts <= SPAM_WINDOW_MS);
  const isSpam = recentInBurst.length >= SPAM_MAX_MESSAGES;
  const repeatCount = entries.filter((e) => e.text === normalizedText).length;
  const isRepeat = normalizedText.length >= 3 && repeatCount >= 2;

  entries.push({ text: normalizedText, ts: now });
  if (entries.length > MAX_HISTORY_PER_USER) {
    entries.splice(0, entries.length - MAX_HISTORY_PER_USER);
  }
  recentByUser.set(userId, entries);

  // Periodically prune stale map entries to prevent memory leaks
  if (recentByUser.size > 5000) {
    for (const [uid, list] of recentByUser.entries()) {
      if (list.length === 0 || now - list[list.length - 1].ts > REPEAT_WINDOW_MS) {
        recentByUser.delete(uid);
      }
    }
  }

  return { isSpam, isRepeat };
}

async function callDetoxifyHook(text: string): Promise<{ isToxic: boolean; labels: string[] }> {
  if (!env.DETOXIFY_SERVICE_URL) {
    return { isToxic: false, labels: [] };
  }
  try {
    const res = await fetch(`${env.DETOXIFY_SERVICE_URL.replace(/\/$/, '')}/moderate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(env.DETOXIFY_TIMEOUT_MS),
    });
    if (!res.ok) return { isToxic: false, labels: [] };
    const data = (await res.json()) as { is_abusive?: boolean; detected_categories?: string[] };
    return {
      isToxic: Boolean(data.is_abusive),
      labels: Array.isArray(data.detected_categories) ? data.detected_categories : [],
    };
  } catch (err) {
    logger.warn('Detoxify hook unavailable, using built-in TS rules', {
      error: err instanceof Error ? err.message : String(err),
    });
    return { isToxic: false, labels: [] };
  }
}

export async function moderateMessage(userId: string, rawText: string, skipRateChecks = false): Promise<ModerationResult> {
  const reasons: string[] = [];
  let isBlocked = false;
  let violationType: ViolationType | undefined;
  let severity: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
  let source: ModerationResult['source'] = 'RULES';

  // 1. Profanity & leetspeak rules
  const profaneHits = detectProfanity(rawText);
  if (profaneHits.length > 0) {
    isBlocked = true;
    violationType = ViolationType.ABUSIVE_LANGUAGE;
    severity = 'HIGH';
    reasons.push(`Abusive language (${profaneHits.length} term(s))`);
  }

  // 2. Spam & repeated message rules
  if (!skipRateChecks) {
    const { isSpam, isRepeat } = checkSpamAndRepeats(userId, rawText);
    if (isSpam) {
      isBlocked = true;
      violationType = violationType ?? ViolationType.SPAM;
      severity = severity === 'HIGH' ? 'HIGH' : 'MEDIUM';
      reasons.push('Rapid message spam detected');
    }
    if (isRepeat) {
      isBlocked = true;
      violationType = violationType ?? ViolationType.REPEATED_MESSAGE;
      severity = severity === 'HIGH' ? 'HIGH' : 'MEDIUM';
      reasons.push('Repeated duplicate message');
    }
  }

  // 3. Excessive caps check
  if (isExcessiveCaps(rawText)) {
    reasons.push('Excessive uppercase letters');
    if (!isBlocked) {
      violationType = ViolationType.EXCESSIVE_CAPS;
      severity = 'LOW';
    }
  }

  // 4. Optional Python Detoxify neural toxicity check
  if (env.DETOXIFY_SERVICE_URL) {
    const ml = await callDetoxifyHook(rawText);
    if (ml.isToxic) {
      isBlocked = true;
      source = 'RULES+DETOXIFY';
      violationType = ViolationType.ABUSIVE_LANGUAGE;
      severity = 'HIGH';
      reasons.push(...ml.labels);
    }
  }

  const cleanContent = isBlocked
    ? `[Message removed by moderation: ${reasons.join(', ')}]`
    : isExcessiveCaps(rawText)
      ? rawText.charAt(0).toUpperCase() + rawText.slice(1).toLowerCase()
      : rawText;

  return {
    cleanContent,
    isBlocked,
    reasons,
    violationType,
    severity,
    source,
  };
}

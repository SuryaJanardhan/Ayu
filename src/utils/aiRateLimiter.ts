import { getTodayDateString } from './date';

const COOLDOWN_MS = 2500;
const DAILY_SOFT_CAP = 50;
let lastCallTimestamp = 0;

function getUsageKey(dateStr = getTodayDateString()): string {
  return `ayu_cf_ai_calls_${dateStr}`;
}

export function getAiUsageStats(): { todayCalls: number; dailyCap: number; cooldownMs: number; remainingCalls: number } {
  let todayCalls = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      todayCalls = parseInt(localStorage.getItem(getUsageKey()) || '0', 10) || 0;
    }
  } catch {
    todayCalls = 0;
  }
  return {
    todayCalls,
    dailyCap: DAILY_SOFT_CAP,
    cooldownMs: COOLDOWN_MS,
    remainingCalls: Math.max(0, DAILY_SOFT_CAP - todayCalls),
  };
}

export function getCooldownRemainingMs(): number {
  const elapsed = Date.now() - lastCallTimestamp;
  return elapsed < COOLDOWN_MS ? COOLDOWN_MS - elapsed : 0;
}

export function canMakeAiCall(): { allowed: boolean; reason?: string } {
  const remaining = getCooldownRemainingMs();
  if (remaining > 0) {
    const waitSec = Math.ceil(remaining / 1000);
    return { allowed: false, reason: `Rate limit guard: wait ${waitSec}s before next AI call.` };
  }

  const { todayCalls, dailyCap } = getAiUsageStats();
  if (todayCalls >= dailyCap) {
    return {
      allowed: false,
      reason: `Daily free-tier safety cap (${dailyCap} calls) reached. Log manually or raise cap.`,
    };
  }

  return { allowed: true };
}

export function recordAiCall(): void {
  lastCallTimestamp = Date.now();
  try {
    if (typeof localStorage !== 'undefined') {
      const key = getUsageKey();
      const current = parseInt(localStorage.getItem(key) || '0', 10) || 0;
      localStorage.setItem(key, String(current + 1));
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

import { NotificationRule } from '../types';

const STORAGE_KEY = 'ayu_notification_rules_v1';

export const DEFAULT_NOTIFICATION_RULES: NotificationRule[] = [
  {
    id: 'morning_weigh_in',
    emoji: '⚖️',
    title: 'Morning Check-in',
    body: 'Log your morning weight and review today targets.',
    hour: 7,
    minute: 30,
    enabled: true,
  },
  {
    id: 'lunch_snap',
    emoji: '🥗',
    title: 'Log Lunch',
    body: 'Snap your plate to estimate calories and protein.',
    hour: 13,
    minute: 0,
    enabled: true,
  },
  { id: 'water_10', emoji: '💧', title: 'Water Check', body: 'Time for a glass of water.', hour: 10, minute: 0, enabled: true },
  { id: 'water_12', emoji: '💧', title: 'Water Check', body: 'Time for a glass of water.', hour: 12, minute: 0, enabled: true },
  { id: 'water_14', emoji: '💧', title: 'Water Check', body: 'Time for a glass of water.', hour: 14, minute: 0, enabled: true },
  { id: 'water_16', emoji: '💧', title: 'Water Check', body: 'Time for a glass of water.', hour: 16, minute: 0, enabled: true },
  {
    id: 'workout_reminder',
    emoji: '🏋️',
    title: 'Training Time',
    body: 'Ready to train? Previous weights are pre-filled.',
    hour: 18,
    minute: 30,
    enabled: true,
  },
  {
    id: 'evening_wrapup',
    emoji: '🌙',
    title: 'Evening Wrap-up',
    body: 'Log dinner and review macros before sleep.',
    hour: 21,
    minute: 0,
    enabled: true,
  },
];

export function loadNotificationRules(): NotificationRule[] {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_NOTIFICATION_RULES;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_NOTIFICATION_RULES));
      localStorage.setItem('ayu_water_schedule_v2', '1');
      return DEFAULT_NOTIFICATION_RULES;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_NOTIFICATION_RULES;
    if (!localStorage.getItem('ayu_water_schedule_v2')) {
      const updated = parsed.filter((rule) => rule.id !== 'afternoon_hydration');
      for (const rule of DEFAULT_NOTIFICATION_RULES.filter((rule) => rule.id.startsWith('water_'))) {
        if (!updated.some((existing) => existing.id === rule.id)) updated.push(rule);
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      localStorage.setItem('ayu_water_schedule_v2', '1');
      return updated;
    }
    return parsed;
  } catch {
    return DEFAULT_NOTIFICATION_RULES;
  }
}

export function saveNotificationRules(rules: NotificationRule[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rules));
    }
    syncNotificationsToNative(rules);
  } catch {
    // Ignore storage errors
  }
}

export function syncNotificationsToNative(rules: NotificationRule[]): void {
  const rnWebView = (
    window as unknown as { ReactNativeWebView?: { postMessage: (msg: string) => void } }
  )?.ReactNativeWebView;

  if (rnWebView && typeof rnWebView.postMessage === 'function') {
    rnWebView.postMessage(
      JSON.stringify({
        type: 'AYU_SYNC_NOTIFICATIONS',
        notifications: rules.filter((r) => r.enabled),
      })
    );
  }
}

export function triggerTestNotification(): boolean {
  const rnWebView = (
    window as unknown as { ReactNativeWebView?: { postMessage: (msg: string) => void } }
  )?.ReactNativeWebView;

  if (rnWebView && typeof rnWebView.postMessage === 'function') {
    rnWebView.postMessage(JSON.stringify({ type: 'AYU_TEST_NOTIFICATION' }));
    return true;
  }
  return false;
}

export function sendImmediateNotification(title: string, body: string): boolean {
  const rnWebView = (
    window as unknown as { ReactNativeWebView?: { postMessage: (msg: string) => void } }
  )?.ReactNativeWebView;

  if (rnWebView && typeof rnWebView.postMessage === 'function') {
    rnWebView.postMessage(
      JSON.stringify({
        type: 'AYU_IMMEDIATE_NOTIFICATION',
        title,
        body,
      })
    );
    return true;
  }
  return false;
}

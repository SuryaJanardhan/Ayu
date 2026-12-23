import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync('App.native.js', 'utf8');
function nativeCallback(name: string, end: string, dependencies: Record<string, unknown>) {
  const start = source.indexOf(`  const ${name} = useCallback(`);
  const stop = source.indexOf(end, start);
  return new Function(...Object.keys(dependencies), 'useCallback', `${source.slice(start, stop)}; return ${name};`)(
    ...Object.values(dependencies), (fn: unknown) => fn
  );
}

describe('Native reminders', () => {
  it('creates the Android channel before requesting notification permission', async () => {
    const calls: string[] = [];
    const notifications = {
      setNotificationChannelAsync: async () => { calls.push('channel'); },
      requestPermissionsAsync: async () => { calls.push('permission'); return { status: 'granted' }; },
    };
    const ensure = nativeCallback('ensureNotificationPermissionAndChannel', '\n\n  const syncLocalNotifications', {
      Platform: { OS: 'android', Version: 33 },
      PermissionsAndroid: { PERMISSIONS: {} },
    });
    expect(await ensure(notifications)).toBe(true);
    expect(calls).toEqual(['channel', 'permission']);
  });

  it('uses an existing grant without requesting permission again', async () => {
    const requestPermissionsAsync = vi.fn().mockRejectedValue(new Error('Must not request again'));
    const ensure = nativeCallback('ensureNotificationPermissionAndChannel', '\n\n  const syncLocalNotifications', {
      Platform: { OS: 'android', Version: 33 }, PermissionsAndroid: { PERMISSIONS: {} },
    });
    expect(await ensure({ setNotificationChannelAsync: vi.fn(),
      getPermissionsAsync: async () => ({ granted: true, status: 'granted' }), requestPermissionsAsync })).toBe(true);
    expect(requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('passes a schedulable test trigger to the installed Expo parser', async () => {
    const parserSource = readFileSync('node_modules/expo-notifications/build/scheduleNotificationAsync.js', 'utf8')
      .replace(/^import .*;$/gm, '').replace(/export default /g, '').replace(/export /g, '');
    const parseTrigger = new Function('Platform', `${parserSource}\n; return parseTrigger;`)({ select: (values: any) => values.android });
    expect(parseTrigger({ channelId: 'ayu-reminders' }).type).toBe('channel');
    const scheduleNotificationAsync = vi.fn(async (request) => {
      const trigger = parseTrigger(request.trigger);
      if (trigger?.type === 'channel') throw new Error('ChannelAwareTrigger is not schedulable');
      return 'test-id';
    });
    const postToWebView = vi.fn();
    const send = nativeCallback('sendTestNotification', '\n\n  const requestMediaPermissions', {
      getNotificationsModule: () => ({ scheduleNotificationAsync }),
      ensureNotificationPermissionAndChannel: async () => true, postToWebView,
    });
    await send();
    expect(postToWebView.mock.calls[postToWebView.mock.calls.length - 1][0].message).toBe('Test scheduled for 2 seconds from now. Check the notification shade.');
    expect(parseTrigger(scheduleNotificationAsync.mock.calls[0][0].trigger).type).toBe('timeInterval');
  });

  it('schedules a midnight reminder at hour zero', async () => {
    const scheduleNotificationAsync = vi.fn();
    const sync = nativeCallback('syncLocalNotifications', '\n\n  const sendTestNotification', {
      getNotificationsModule: () => ({
        cancelAllScheduledNotificationsAsync: vi.fn(), scheduleNotificationAsync,
      }),
      ensureNotificationPermissionAndChannel: async () => true,
      postToWebView: vi.fn(),
    });
    await sync([{ id: 'midnight', title: 'Reminder', hour: 0, minute: 15 }]);
    expect(scheduleNotificationAsync.mock.calls[0][0].trigger.hour).toBe(0);
  });
});

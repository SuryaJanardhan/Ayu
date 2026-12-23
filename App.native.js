import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  StyleSheet,
  SafeAreaView,
  StatusBar,
  Animated,
  Image,
  Text,
  AppState,
  Platform,
  PermissionsAndroid,
  Keyboard,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { Pedometer } from 'expo-sensors';

function getHealthConnectModule() {
  try {
    return require('react-native-health-connect');
  } catch {
    return null;
  }
}

function getNotificationsModule() {
  try {
    const mod = require('expo-notifications');
    if (mod?.setNotificationHandler) {
      mod.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
    }
    return mod;
  } catch {
    return null;
  }
}

const yogiImage = require('./assets/InShot_20261128_153518789.png');

let htmlBundle = '';
try {
  htmlBundle = require('./bundleHtml');
} catch (e) {
  htmlBundle = '<!DOCTYPE html><html><body><h3>Building Ayu...</h3></body></html>';
}

export default function App() {
  const webViewRef = useRef(null);
  const lastStepCountRef = useRef(0);
  const [splashHidden, setSplashHidden] = useState(false);
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const dismissedRef = useRef(false);

  const dismissSplash = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start(() => setSplashHidden(true));
  };

  const postToWebView = useCallback((payloadObj) => {
    if (!webViewRef.current) return;
    const payload = JSON.stringify(payloadObj);
    webViewRef.current.injectJavaScript(
      `window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(payload)} })); true;`
    );
  }, []);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => postToWebView({ type: 'AYU_KEYBOARD_VISIBILITY', visible: true }));
    const hidden = Keyboard.addListener('keyboardDidHide', () => postToWebView({ type: 'AYU_KEYBOARD_VISIBILITY', visible: false }));
    return () => { shown.remove(); hidden.remove(); };
  }, [postToWebView]);

  const syncHealthConnect = useCallback(
    async (allowPrompt = false) => {
      const hc = getHealthConnectModule();
      if (!hc) return;

      try {
        if (typeof hc.getSdkStatus === 'function') {
          const sdkStatus = await hc.getSdkStatus();
          if (sdkStatus !== 3) return;
        }

        const initialized = await hc.initialize();
        if (!initialized) return;

        const needed = [
          { accessType: 'read', recordType: 'Steps' },
          { accessType: 'read', recordType: 'SleepSession' },
          { accessType: 'read', recordType: 'Weight' },
          { accessType: 'read', recordType: 'RestingHeartRate' },
        ];

        let granted = [];
        if (typeof hc.getGrantedPermissions === 'function') {
          granted = (await hc.getGrantedPermissions()) || [];
        }

        if (granted.length === 0) {
          if (!allowPrompt) {
            postToWebView({
              type: 'AYU_HEALTH_CONNECT_STATUS',
              status: 'permission_needed',
              message: 'Health Connect ready. Tap Sync to grant permissions.',
            });
            return;
          }
          granted = (await hc.requestPermission(needed)) || [];
          if (granted.length === 0) {
            postToWebView({
              type: 'AYU_HEALTH_CONNECT_STATUS',
              status: 'permission_denied',
              message: 'Health Connect permissions not granted.',
            });
            return;
          }
        }

      const now = new Date();
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
      const timeRangeFilter = {
        operator: 'between',
        startTime: startOfDay.toISOString(),
        endTime: now.toISOString(),
      };

      const data = {};

      try {
        const stepsAgg = await hc.aggregateRecord({
          recordType: 'Steps',
          timeRangeFilter,
        });
        if (typeof stepsAgg?.COUNT_TOTAL === 'number') {
          data.steps = Math.round(stepsAgg.COUNT_TOTAL);
        }
      } catch (_e) {
        // Ignore individual metric read failure
      }

      try {
        const sleepStart = new Date(startOfDay.getTime() - 12 * 3600 * 1000);
        const sleepRes = await hc.readRecords('SleepSession', {
          timeRangeFilter: {
            operator: 'between',
            startTime: sleepStart.toISOString(),
            endTime: now.toISOString(),
          },
        });
        const records = sleepRes?.records || [];
        if (records.length > 0) {
          const totalMs = records.reduce((sum, rec) => {
            const s = new Date(rec.startTime).getTime();
            const e = new Date(rec.endTime).getTime();
            return sum + Math.max(0, e - s);
          }, 0);
          if (totalMs > 0) {
            data.sleep_hours = Number((totalMs / 3600000).toFixed(1));
          }
        }
      } catch (_e) {
        // Ignore sleep read failure
      }

      try {
        const weightStart = new Date(now.getTime() - 7 * 24 * 3600 * 1000);
        const weightRes = await hc.readRecords('Weight', {
          timeRangeFilter: {
            operator: 'between',
            startTime: weightStart.toISOString(),
            endTime: now.toISOString(),
          },
        });
        const wRecords = weightRes?.records || [];
        if (wRecords.length > 0) {
          const latest = wRecords[wRecords.length - 1];
          const kg = latest?.weight?.inKilograms;
          if (typeof kg === 'number' && kg > 0) {
            data.weight_kg = Number(kg.toFixed(1));
          }
        }
      } catch (_e) {
        // Ignore weight read failure
      }

      try {
        const hrRes = await hc.readRecords('RestingHeartRate', { timeRangeFilter });
        const hrRecords = hrRes?.records || [];
        if (hrRecords.length > 0) {
          const latestHr = hrRecords[hrRecords.length - 1]?.beatsPerMinute;
          if (typeof latestHr === 'number' && latestHr > 0) {
            data.resting_hr = Math.round(latestHr);
          }
        }
      } catch (_e) {
        // Ignore HR read failure
      }

      if (Object.keys(data).length > 0) {
        postToWebView({ type: 'AYU_HEALTH_CONNECT_SYNC', data });
        postToWebView({
          type: 'AYU_HEALTH_CONNECT_STATUS',
          status: 'connected',
          message: `Synced (${[
            data.steps !== undefined ? `${data.steps} steps` : null,
            data.sleep_hours !== undefined ? `${data.sleep_hours}h sleep` : null,
            data.weight_kg !== undefined ? `${data.weight_kg}kg` : null,
            data.resting_hr !== undefined ? `${data.resting_hr} bpm` : null,
          ]
            .filter(Boolean)
            .join(', ')})`,
        });
      } else {
        postToWebView({
          type: 'AYU_HEALTH_CONNECT_STATUS',
          status: 'connected_empty',
          message: 'Connected to Health Connect (no records for today yet).',
        });
      }
    } catch (err) {
      postToWebView({
        type: 'AYU_HEALTH_CONNECT_STATUS',
        status: 'error',
        message: err?.message || 'Health Connect unavailable on this device.',
      });
    }
  }, [postToWebView]);

  const ensureNotificationPermissionAndChannel = useCallback(async (Notifications) => {
    if (Platform.OS === 'android' && typeof Notifications.setNotificationChannelAsync === 'function') {
      await Notifications.setNotificationChannelAsync('ayu-reminders', {
        name: 'Ayu Reminders',
        importance: Notifications.AndroidImportance?.HIGH ?? 4,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
      });
    }
    let permission = typeof Notifications.getPermissionsAsync === 'function'
      ? await Notifications.getPermissionsAsync() : null;
    if (!(permission?.granted || permission?.status === 'granted')) {
      if (permission?.canAskAgain === false) {
        throw new Error(`Android reports notifications blocked (status: ${permission.status}, granted: ${permission.granted}). Check Settings → Apps → Ayu → Notifications for this installed app.`);
      }
      permission = await Notifications.requestPermissionsAsync();
      // Read the current OS state rather than relying only on a prompt result.
      if (typeof Notifications.getPermissionsAsync === 'function') {
        permission = await Notifications.getPermissionsAsync();
      }
    }
    if (!(permission?.granted || permission?.status === 'granted')) {
      throw new Error(`Android notification permission: ${permission?.status || 'unknown'}; granted: ${String(permission?.granted)}. The app has not confirmed notification access.`);
    }
    if (Platform.OS === 'android' && typeof Notifications.getNotificationChannelAsync === 'function') {
      const channel = await Notifications.getNotificationChannelAsync('ayu-reminders');
      if (channel?.importance === 0) {
        throw new Error('App notifications are allowed, but the Ayu Reminders category is disabled. Enable that category in Android notification settings.');
      }
    }
    return true;
  }, []);

  const syncLocalNotifications = useCallback(
    async (notifications) => {
      const Notifications = getNotificationsModule();
      if (!Notifications) {
        postToWebView({
          type: 'AYU_NOTIF_STATUS',
          ok: false,
          count: 0,
          message: 'This installed app lacks native notification support. Install an APK built with expo-notifications; an OTA update cannot add it.',
        });
        return;
      }
      if (!Array.isArray(notifications)) return;

      try {
        const allowed = await ensureNotificationPermissionAndChannel(Notifications);
        if (!allowed) {
          postToWebView({
            type: 'AYU_NOTIF_STATUS',
            ok: false,
            count: 0,
            message: 'Notification permission denied in Android settings.',
          });
          return;
        }

        await Notifications.cancelAllScheduledNotificationsAsync();
        let scheduledCount = 0;
        let nextReminderAt = null;
        for (const item of notifications) {
          const kind = item.emoji === '💧' || item.id?.startsWith('water_') ? 'water'
            : item.id === 'workout_reminder' ? 'workout'
            : item.id === 'morning_weigh_in' ? 'morning'
            : item.id === 'evening_wrapup' ? 'evening' : 'meal';
          let bundledSounds = false;
          try { bundledSounds = Number(require('expo-application').nativeBuildVersion) >= 2; } catch { /* Older binary uses system sound. */ }
          const sound = bundledSounds ? `${kind}.wav` : 'default';
          const channelId = `ayu-${kind}-${bundledSounds ? 'sound-v1' : 'system-v1'}`;
          if (typeof Notifications.setNotificationChannelAsync === 'function') {
            await Notifications.setNotificationChannelAsync(channelId, {
              name: `Ayu ${kind} reminders`, importance: Notifications.AndroidImportance?.HIGH ?? 4,
              sound, vibrationPattern: kind === 'water' ? [0, 100, 100, 100] : [0, 250, 250, 250],
            });
          }

          await Notifications.scheduleNotificationAsync({
            content: {
              title: `${item.emoji || '🔔'} ${item.title}`,
              body: item.body || 'Ayu reminder',
              sound,
            },
            trigger: {
              channelId,
              hour: Number.isInteger(Number(item.hour)) && Number(item.hour) >= 0 && Number(item.hour) <= 23
                ? Number(item.hour) : 9,
              minute: Number(item.minute) || 0,
              repeats: true,
            },
          });
          if (typeof Notifications.getNextTriggerDateAsync === 'function') {
            const next = await Notifications.getNextTriggerDateAsync({
              hour: Number.isInteger(Number(item.hour)) && Number(item.hour) >= 0 && Number(item.hour) <= 23 ? Number(item.hour) : 9,
              minute: Number(item.minute) || 0,
              repeats: true,
              channelId,
            });
            if (next !== null && (nextReminderAt === null || next < nextReminderAt)) nextReminderAt = next;
          }
          scheduledCount++;
        }
        postToWebView({
          type: 'AYU_NOTIF_STATUS',
          ok: true,
          count: scheduledCount,
          message: `${scheduledCount} daily reminders scheduled${nextReminderAt !== null ? ` · Next: ${new Date(nextReminderAt).toLocaleString()}` : ''}. Android may delay delivery without exact-alarm access.`,
        });
      } catch (err) {
        postToWebView({
          type: 'AYU_NOTIF_STATUS',
          ok: false,
          count: 0,
          message: err?.message || 'Failed to schedule notifications.',
        });
      }
    },
    [ensureNotificationPermissionAndChannel, postToWebView]
  );

  const sendTestNotification = useCallback(async () => {
    postToWebView({ type: 'AYU_NOTIF_STATUS', ok: true, message: 'Native test received. Checking notification permission…' });
    const Notifications = getNotificationsModule();
    if (!Notifications) {
      postToWebView({
        type: 'AYU_NOTIF_STATUS',
        ok: false,
        count: 0,
        message: 'This installed app lacks native notification support. Install an APK built with expo-notifications; an OTA update cannot add it.',
      });
      return;
    }

    try {
      let permissionTimer;
      let allowed;
      try {
        allowed = await Promise.race([
          ensureNotificationPermissionAndChannel(Notifications),
          new Promise((_, reject) => {
            permissionTimer = setTimeout(() => reject(new Error('Notification permission request stalled. Open Android Settings → Apps → Ayu → Notifications and allow notifications, then retry.')), 15000);
          }),
        ]);
      } finally {
        clearTimeout(permissionTimer);
      }
      if (!allowed) {
        postToWebView({
          type: 'AYU_NOTIF_STATUS',
          ok: false,
          count: 0,
          message: 'Allow notifications in Android settings first.',
        });
        return;
      }

      await Notifications.scheduleNotificationAsync({
        content: {
          title: '🔔 Ayu Notifications Active',
          body: 'Local reminders are working on this device.',
          sound: 'default',
        },
        trigger: {
          channelId: 'ayu-reminders',
          seconds: 2,
          repeats: false,
        },
      });
      postToWebView({
        type: 'AYU_NOTIF_STATUS',
        ok: true,
        message: 'Test scheduled for 2 seconds from now. Check the notification shade.',
      });
    } catch (err) {
      postToWebView({
        type: 'AYU_NOTIF_STATUS',
        ok: false,
        message: err?.message || 'Test notification failed.',
      });
    }
  }, [ensureNotificationPermissionAndChannel, postToWebView]);

  const requestMediaPermissions = useCallback(async () => {
    if (Platform.OS !== 'android') return true;
    try {
      const perms = [PermissionsAndroid.PERMISSIONS.CAMERA];
      if (Platform.Version >= 33 && PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES) {
        perms.push(PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES);
      } else if (PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE) {
        perms.push(PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE);
      }
      const results = await PermissionsAndroid.requestMultiple(perms);
      return results[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  }, []);

  const handleWebViewMessage = useCallback(
    async (event) => {
      try {
        const msg = JSON.parse(event?.nativeEvent?.data || '{}');
        if (msg.type === 'AYU_NATIVE_FETCH') {
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timeout = controller ? setTimeout(() => controller.abort(), 30000) : null;
          try {
            const res = await fetch(msg.url, {
              ...(msg.options || {}),
              signal: controller?.signal,
            });
            const text = await res.text();
            postToWebView({
              type: 'AYU_NATIVE_FETCH_RESULT',
              requestId: msg.requestId,
              ok: res.ok,
              status: res.status,
              text,
            });
          } catch (err) {
            const isAbort = err && err.name === 'AbortError';
            postToWebView({
              type: 'AYU_NATIVE_FETCH_RESULT',
              requestId: msg.requestId,
              ok: false,
              status: 0,
              error: isAbort ? 'Native fetch timed out after 30s' : err?.message || 'Native fetch failed',
            });
          } finally {
            if (timeout) clearTimeout(timeout);
          }
        } else if (msg.type === 'AYU_SYNC_NOTIFICATIONS') {
          await syncLocalNotifications(msg.notifications);
        } else if (msg.type === 'AYU_TEST_NOTIFICATION') {
          await sendTestNotification();
        } else if (msg.type === 'AYU_IMMEDIATE_NOTIFICATION') {
          await Notifications.scheduleNotificationAsync({
            content: {
              title: String(msg.title || 'Ayu Update'),
              body: String(msg.body || ''),
              sound: 'default',
            },
            trigger: {
              channelId: 'ayu-reminders',
              seconds: 2,
              repeats: false,
            },
          });
        } else if (msg.type === 'AYU_REQUEST_HEALTH_SYNC') {
          await syncHealthConnect(true);
        } else if (msg.type === 'AYU_REQUEST_MEDIA_PERMISSIONS') {
          const granted = await requestMediaPermissions();
          postToWebView({ type: 'AYU_MEDIA_PERMISSIONS_RESULT', granted });
        }
      } catch {
        // Ignore malformed bridge messages
      }
    },
    [postToWebView, requestMediaPermissions, sendTestNotification, syncHealthConnect, syncLocalNotifications]
  );

  useEffect(() => {
    requestMediaPermissions();
    syncHealthConnect(false);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        syncHealthConnect(false);
        postToWebView({ type: 'AYU_APP_ACTIVE' });
      }
    });
    return () => sub.remove();
  }, [requestMediaPermissions, syncHealthConnect]);

  useEffect(() => {
    // Safety fallback in case onLoadEnd is delayed
    const safetyTimer = setTimeout(dismissSplash, 2500);
    return () => clearTimeout(safetyTimer);
  }, []);

  useEffect(() => {
    let subscription = null;

    async function startPedometer() {
      try {
        const available = await Pedometer.isAvailableAsync();
        if (!available) return;

        const { status } = await Pedometer.requestPermissionsAsync();
        if (status !== 'granted') return;

        lastStepCountRef.current = 0;
        subscription = Pedometer.watchStepCount((result) => {
          const total = result?.steps || 0;
          const delta = total - lastStepCountRef.current;
          lastStepCountRef.current = total;
          if (delta > 0 && webViewRef.current) {
            const payload = JSON.stringify({ type: 'AYU_PHONE_STEPS_DELTA', delta });
            webViewRef.current.injectJavaScript(
              `window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(payload)} })); true;`
            );
          }
        });
      } catch (_err) {
        // Ignore on unsupported simulators/devices
      }
    }

    startPedometer();
    return () => {
      if (subscription) subscription.remove();
    };
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFF9F3" translucent={false} />
      <WebView
        ref={webViewRef}
        originWhitelist={['*']}
        source={{ html: htmlBundle, baseUrl: 'https://ayu.local' }}
        onLoadEnd={dismissSplash}
        onMessage={handleWebViewMessage}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        allowsInlineMediaPlayback={true}
        mediaPlaybackRequiresUserAction={false}
        javaScriptCanOpenWindowsAutomatically={true}
        allowFileAccess={true}
        allowFileAccessFromFileURLs={true}
        allowUniversalAccessFromFileURLs={true}
        scalesPageToFit={true}
        showsVerticalScrollIndicator={false}
        showsHorizontalScrollIndicator={false}
        style={styles.webview}
      />
      {!splashHidden && (
        <Animated.View pointerEvents="none" style={[styles.splashOverlay, { opacity: fadeAnim }]}>
          <Image source={yogiImage} style={styles.splashImg} resizeMode="contain" />
          <Text style={styles.splashTitle}>Ayu</Text>
        </Animated.View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFF9F3',
  },
  webview: {
    flex: 1,
    backgroundColor: '#FFF9F3',
  },
  splashOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFF9F3',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  splashImg: {
    width: 140,
    height: 140,
  },
  splashTitle: {
    marginTop: 8,
    fontSize: 26,
    fontWeight: '800',
    color: '#1A1033',
    letterSpacing: -0.5,
  },
});

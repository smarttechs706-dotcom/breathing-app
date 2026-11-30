import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

// expo-notifications' native module isn't present in Expo Go on Android
// (SDK 53+) — importing it at module-load time crashes app startup there.
// Deferred to inside each function so the rest of the app still loads; a
// real dev-client/standalone build still gets full native functionality
// since the require just runs later, same as a top-level import would.
function notifications(): typeof import('expo-notifications') {
  return require('expo-notifications');
}

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
// expo-notifications only breaks in Expo Go on Android (SDK 53+) — iOS/web
// Expo Go are unaffected. Every exported function below that touches
// expo-notifications checks this first.
const notificationsUnavailable = isExpoGo && Platform.OS === 'android';

// architecture.md's "Notifications" section: daily reminder scheduled
// locally on-device, user-configurable time — no backend, no push token.
// Same AsyncStorage pattern as onboarding.ts (namespaced key,
// fail-open on error).
const REMINDER_SETTINGS_KEY = 'breathe_reminder_settings_v1';

// Android channel settings (sound/importance/vibration) can't be changed in
// code once a channel exists on a device, so the original 'default' channel
// (importance 3, no vibration) is left alone and reminders use this new one.
const REMINDER_CHANNEL_ID = 'reminder-v2';

/** Shown on the Settings reminder card and the onboarding reminder screen. */
export const REMINDER_TIP =
  'For on-time reminders, set Battery to No restrictions for Relief and keep notification volume on.';

export type ApplyReminderResult = { ok: true } | { ok: false; error: string };

export interface ReminderSettings {
  enabled: boolean;
  /** 0-23. null = no time has ever been chosen yet — never a fixed default. */
  hour: number | null;
  /** 0 | 15 | 30 | 45. null = no time has ever been chosen yet. */
  minute: number | null;
}

const DEFAULT_SETTINGS: ReminderSettings = {
  enabled: false,
  hour: null,
  minute: null,
};

export async function getReminderSettings(): Promise<ReminderSettings> {
  try {
    const raw = await AsyncStorage.getItem(REMINDER_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveReminderSettings(settings: ReminderSettings): Promise<void> {
  try {
    await AsyncStorage.setItem(REMINDER_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Best-effort — matches onboarding.ts's fail-open behavior.
  }
}

export type NotificationPermissionResult = 'granted' | 'denied' | 'unavailable';

export async function requestNotificationPermission(): Promise<NotificationPermissionResult> {
  if (notificationsUnavailable) return 'unavailable';
  try {
    const Notifications = notifications();
    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) return 'granted';
    const requested = await Notifications.requestPermissionsAsync();
    return requested.granted ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

// Android requires a channel before a notification can display. No-op on
// iOS/web. Call once at app startup. Also no-ops in Expo Go, since this is
// the one call site invoked unconditionally on every mount
// (app/_layout.tsx) — the only path that could crash Expo Go at startup
// rather than only when the user actually opens Settings/onboarding.
export async function initNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android' || notificationsUnavailable) return;
  try {
    const Notifications = notifications();
    await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'Daily reminder',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  } catch (err) {
    if (__DEV__) console.warn('[reminders] channel setup failed', err);
  }
}

// Without a handler, expo-notifications does NOT present a notification that
// arrives while the app is in the foreground — confirmed on-device
// 2026-09-29: a reminder that fired with Settings open was never posted,
// while backgrounded/killed-app fires were. Same expo-go/web guards as
// initNotificationChannel; call once at startup.
export function initNotificationHandler(): void {
  if (Platform.OS === 'web' || notificationsUnavailable) return;
  try {
    notifications().setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // Best-effort — matches this module's existing fail-open pattern.
  }
}

// The daily reminder's wording: the only place these texts live. Each day of
// the batch gets one, at random, never the same as the day before.
export const REMINDER_MESSAGES = [
  "A few slow breaths, whenever you're ready.",
  'Your breath is a quiet place to return to.',
  'A gentle pause is waiting for you.',
  'Let your shoulders drop. One slow breath is enough to begin.',
  'Your next calm minute is ready when you are.',
  'A calmer moment is only a few breaths away.',
  'Make some room for stillness today.',
  'Pause, breathe, and let the day soften.',
  'Take a minute to settle. Relief is here.',
  'Slow down for a moment. Your breath is already here.',
] as const;

// A repeating trigger can only carry one fixed text, so the reminder is a
// batch of one-off notifications, one per day for this many days, topped up
// on every app open/foreground and on every settings change. If the app is
// not opened for this long, reminders stop after the last day.
export const REMINDER_BATCH_DAYS = 30;

// Every reminder's identifier starts with this; anything else scheduled
// (e.g. a future weekly recap) is never touched by the reminder code.
const REMINDER_ID_PREFIX = 'daily-reminder-';

// Which message each calendar day ('YYYY-MM-DD') got, so a refresh keeps the
// days already planned and the day after a refresh never repeats the day
// before it. Pruned to yesterday onwards on every save.
const REMINDER_BATCH_KEY = 'breathe_reminder_batch_v1';

type MessagesByDay = Record<string, number>;

export interface PlannedReminder {
  dayKey: string;
  date: Date;
  messageIndex: number;
}

function dayKeyOf(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

function isMessageIndex(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < REMINDER_MESSAGES.length;
}

/**
 * The next REMINDER_BATCH_DAYS reminders at hour:minute, starting today if
 * that time is still ahead, otherwise tomorrow. Days already in `previous`
 * keep their message; every other day gets a random one. No two consecutive
 * days (including the day before the batch) ever share a message.
 */
export function planReminderBatch(
  now: Date,
  hour: number,
  minute: number,
  previous: MessagesByDay = {},
  random: () => number = Math.random
): PlannedReminder[] {
  const y = now.getFullYear();
  const mo = now.getMonth();
  const d = now.getDate();
  const start = new Date(y, mo, d, hour, minute).getTime() > now.getTime() ? 0 : 1;
  // Built from calendar fields, so the wall-clock time holds across DST.
  const dates = Array.from(
    { length: REMINDER_BATCH_DAYS },
    (_, i) => new Date(y, mo, d + start + i, hour, minute)
  );
  const keys = dates.map(dayKeyOf);
  const dayBefore = previous[dayKeyOf(new Date(y, mo, d + start - 1))];

  const picked: number[] = [];
  keys.forEach((key, i) => {
    const prev = i === 0 ? dayBefore : picked[i - 1];
    const kept = previous[key];
    if (isMessageIndex(kept) && kept !== prev) {
      picked.push(kept);
      return;
    }
    const next = i + 1 < keys.length ? previous[keys[i + 1]] : undefined;
    const choices = REMINDER_MESSAGES.map((_, n) => n).filter((n) => n !== prev && n !== next);
    picked.push(choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))]);
  });

  return dates.map((date, i) => ({ dayKey: keys[i], date, messageIndex: picked[i] }));
}

async function readMessagesByDay(): Promise<MessagesByDay> {
  try {
    const raw = await AsyncStorage.getItem(REMINDER_BATCH_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveMessagesByDay(
  now: Date,
  plan: PlannedReminder[],
  previous: MessagesByDay
): Promise<void> {
  const yesterday = dayKeyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  const next: MessagesByDay = {};
  for (const [key, index] of Object.entries(previous)) {
    if (key >= yesterday && isMessageIndex(index)) next[key] = index;
  }
  for (const item of plan) next[item.dayKey] = item.messageIndex;
  try {
    await AsyncStorage.setItem(REMINDER_BATCH_KEY, JSON.stringify(next));
  } catch {
    // Best-effort: without it the next refresh just picks fresh messages.
  }
}

// A reminder of this app: the batch, or the single DAILY reminder older
// installs still have scheduled.
function isReminderRequest(request: { identifier: string; trigger: unknown }): boolean {
  const trigger = request.trigger as { type?: string } | null;
  return request.identifier.startsWith(REMINDER_ID_PREFIX) || trigger?.type === 'daily';
}

async function cancelEach(ids: string[]): Promise<void> {
  for (const id of ids) {
    try {
      await notifications().cancelScheduledNotificationAsync(id);
    } catch {
      // Best-effort cleanup; callers decide what a failure means.
    }
  }
}

// One schedule/cancel at a time, so a foreground refresh and a Settings change
// can never interleave and leave two batches.
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

// The settings the scheduled batch was last built from. Callers save their
// settings only after applyReminderSchedule returns, so a refresh queued in
// between must use these, not the stored (still old) ones.
let lastApplied: ReminderSettings | null = null;
let batchCounter = 0;

// The time part of an identifier, e.g. '0815'.
function timeTag(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}${String(minute).padStart(2, '0')}`;
}

function reminderIdentifier(batchId: string, item: PlannedReminder, hour: number, minute: number): string {
  return `${REMINDER_ID_PREFIX}${batchId}-${item.dayKey}-${timeTag(hour, minute)}`;
}

// True when what is scheduled is already a full batch for these settings:
// exactly REMINDER_BATCH_DAYS reminders (no old DAILY one), one for each of the
// next REMINDER_BATCH_DAYS days at this time. Read from the identifiers, since
// the trigger shape the OS reports back differs between Android and iOS. Once
// a reminder has fired the batch is one short, so this is a rebuild at most
// once a day.
function isFullBatchScheduled(
  scheduled: { identifier: string; trigger: unknown }[],
  hour: number,
  minute: number
): boolean {
  const ours = scheduled.filter(isReminderRequest);
  if (ours.length !== REMINDER_BATCH_DAYS) return false;
  const tag = timeTag(hour, minute);
  const expected = new Set(planReminderBatch(new Date(), hour, minute).map((p) => `${p.dayKey}-${tag}`));
  const found = new Set(ours.map((r) => r.identifier.slice(-`YYYY-MM-DD-${tag}`.length)));
  return found.size === expected.size && [...expected].every((key) => found.has(key));
}

// Shared by every caller while a refresh is queued or running, so cold start
// and a foreground event landing together cause one refresh, not two.
let pendingRefresh: Promise<void> | null = null;

/**
 * Called on cold start and every time the app returns to the foreground. Tops
 * the batch up from the current settings, or does nothing when a full batch at
 * that time is already scheduled. Never throws.
 */
export function refreshReminderBatch(): Promise<void> {
  if (Platform.OS === 'web' || notificationsUnavailable) return Promise.resolve();
  if (pendingRefresh) return pendingRefresh;
  pendingRefresh = serialized(async () => {
    try {
      const settings = lastApplied ?? (await getReminderSettings());
      if (!settings.enabled || settings.hour === null || settings.minute === null) return;
      const scheduled = await notifications().getAllScheduledNotificationsAsync();
      if (isFullBatchScheduled(scheduled, settings.hour, settings.minute)) return;
      await applyNow(settings);
    } catch (err) {
      if (__DEV__) console.warn('[reminders] refresh failed', err);
    }
  }).finally(() => {
    pendingRefresh = null;
  });
  return pendingRefresh;
}

// The single entry point both Settings and onboarding call after any
// enable/disable/time change.
//
// No-ops entirely on web: expo-notifications' scheduling functions throw
// UnavailabilityError there rather than being a harmless no-op — confirmed
// via the isolated web verification server (see PROGRESS.md). The
// preference itself still persists via AsyncStorage either way; only the
// OS-level scheduling call is skipped on a platform with no such OS.
export function applyReminderSchedule(settings: ReminderSettings): Promise<ApplyReminderResult> {
  if (Platform.OS === 'web' || notificationsUnavailable) return Promise.resolve({ ok: true });
  return serialized(() => applyNow(settings));
}

async function applyNow(settings: ReminderSettings): Promise<ApplyReminderResult> {
  try {
    const Notifications = notifications();
    const oldIds = (await Notifications.getAllScheduledNotificationsAsync())
      .filter(isReminderRequest)
      .map((request) => request.identifier);

    if (!settings.enabled || settings.hour === null || settings.minute === null) {
      for (const id of oldIds) await Notifications.cancelScheduledNotificationAsync(id);
      lastApplied = settings;
      return { ok: true };
    }

    const now = new Date();
    const previous = await readMessagesByDay();
    const plan = planReminderBatch(now, settings.hour, settings.minute, previous);
    const batchId = `${Date.now().toString(36)}${(batchCounter++).toString(36)}`;

    // F-05 (DEEP-AUDIT-3): schedule the whole new batch FIRST. If any of it
    // fails, remove what was scheduled; the old batch was never touched.
    const newIds: string[] = [];
    try {
      for (const item of plan) {
        const identifier = reminderIdentifier(batchId, item, settings.hour, settings.minute);
        await Notifications.scheduleNotificationAsync({
          identifier,
          content: {
            title: 'Relief',
            body: REMINDER_MESSAGES[item.messageIndex],
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: item.date,
            channelId: REMINDER_CHANNEL_ID,
          },
        });
        newIds.push(identifier);
      }
    } catch (scheduleErr) {
      await cancelEach(newIds);
      throw scheduleErr;
    }

    // Only now remove the old reminders, so there is one batch at the end.
    let cancelledOld = 0;
    try {
      for (const id of oldIds) {
        await Notifications.cancelScheduledNotificationAsync(id);
        cancelledOld++;
      }
    } catch (cancelErr) {
      if (cancelledOld === 0) {
        // The old batch is still whole: keep it, remove the new one, report.
        await cancelEach(newIds);
        throw cancelErr;
      }
      // The old batch is already partly gone, so removing the complete new
      // batch would leave fewer reminders than before. Keep it; the next
      // refresh removes the old leftovers.
      if (__DEV__) console.warn('[reminders] some old reminders could not be cancelled', cancelErr);
    }

    await saveMessagesByDay(now, plan, previous);
    lastApplied = settings;
    return { ok: true };
  } catch (err) {
    // Callers only save the preference / show the new time when this is ok,
    // so "enabled" in Settings can't diverge from what is actually scheduled.
    if (__DEV__) console.warn('[reminders] schedule failed', err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to schedule the reminder.',
    };
  }
}

export async function clearReminderSettings(): Promise<void> {
  lastApplied = null;
  await AsyncStorage.removeItem(REMINDER_SETTINGS_KEY);
  await AsyncStorage.removeItem(REMINDER_BATCH_KEY);
}

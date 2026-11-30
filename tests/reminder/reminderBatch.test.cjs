// The rotating daily reminder: a 30-day batch of one-off notifications.
// Run with: node --test tests/reminder/reminderBatch.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');

const { loadTs } = require('../auth/helpers.cjs');

globalThis.__DEV__ = false;

const PREFIX = 'daily-reminder-';

// A small seeded random, so a failing run can be repeated.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// An in-memory stand-in for expo-notifications. `fail` can be changed mid-test.
function fakeNotifications() {
  const scheduled = new Map();
  const fail = { scheduleAt: Infinity, cancelAt: Infinity };
  const calls = { schedule: 0, cancel: 0 };
  let schedules = 0;
  let cancels = 0;
  let osIds = 0;
  const api = {
    async cancelAllScheduledNotificationsAsync() {
      throw new Error('cancelAll must never be used');
    },
    SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily' },
    AndroidImportance: { HIGH: 4 },
    async setNotificationChannelAsync() {},
    async getAllScheduledNotificationsAsync() {
      return [...scheduled.values()];
    },
    async scheduleNotificationAsync({ identifier, content, trigger }) {
      calls.schedule++;
      if (schedules++ >= fail.scheduleAt) throw new Error('schedule failed');
      const id = identifier ?? `os-${osIds++}`;
      scheduled.set(id, { identifier: id, content, trigger });
      return id;
    },
    async cancelScheduledNotificationAsync(id) {
      calls.cancel++;
      if (cancels++ >= fail.cancelAt) throw new Error('cancel failed');
      scheduled.delete(id);
    },
  };
  return {
    api,
    scheduled,
    fail,
    calls,
    resetCounters() {
      schedules = 0;
      cancels = 0;
    },
  };
}

function setup() {
  const notif = fakeNotifications();
  const storage = new Map();
  const asyncStorage = {
    async getItem(k) {
      return storage.has(k) ? storage.get(k) : null;
    },
    async setItem(k, v) {
      storage.set(k, v);
    },
    async removeItem(k) {
      storage.delete(k);
    },
  };
  const mod = loadTs('src/utils/reminders.ts', {
    stubs: {
      '@react-native-async-storage/async-storage': asyncStorage,
      'expo-constants': {
        executionEnvironment: 'standalone',
        ExecutionEnvironment: { StoreClient: 'storeClient' },
      },
      'react-native': { Platform: { OS: 'android' } },
      'expo-notifications': notif.api,
    },
  });
  return { mod, notif, storage };
}

function reminders(notif) {
  return [...notif.scheduled.values()].filter((r) => r.identifier.startsWith(PREFIX));
}

function assertBatchAt(notif, hour, minute) {
  const batch = reminders(notif);
  assert.equal(batch.length, 30, 'exactly 30 daily-reminder-* notifications');
  const days = new Set(batch.map((r) => r.trigger.date.toDateString()));
  assert.equal(days.size, 30, 'one per day, no duplicates');
  for (const r of batch) {
    assert.equal(r.trigger.type, 'date');
    assert.equal(r.trigger.channelId, 'reminder-v2');
    assert.equal(r.trigger.date.getHours(), hour);
    assert.equal(r.trigger.date.getMinutes(), minute);
    assert.equal(r.content.title, 'Relief');
  }
  const sorted = [...batch].sort((a, b) => a.trigger.date - b.trigger.date);
  for (let i = 1; i < sorted.length; i++) {
    assert.notEqual(sorted[i].content.body, sorted[i - 1].content.body, 'no back-to-back repeat');
  }
  return sorted;
}

const on = (hour, minute) => ({ enabled: true, hour, minute });

// --- Rotation --------------------------------------------------------------

test('rotation: 30 consecutive days at the chosen time, never the same text two days running', () => {
  const { mod } = setup();
  for (let seed = 1; seed <= 500; seed++) {
    const now = new Date(2026, 10, 30, 7, 0);
    const plan = mod.planReminderBatch(now, 8, 15, {}, seeded(seed));
    assert.equal(plan.length, 30);
    plan.forEach((item, i) => {
      assert.equal(item.date.getHours(), 8);
      assert.equal(item.date.getMinutes(), 15);
      assert.equal(item.date.getTime(), new Date(2026, 10, 30 + i, 8, 15).getTime());
      assert.ok(item.messageIndex >= 0 && item.messageIndex < 10);
      if (i > 0) assert.notEqual(item.messageIndex, plan[i - 1].messageIndex);
    });
  }
});

test('rotation: a time already passed today starts tomorrow', () => {
  const { mod } = setup();
  const plan = mod.planReminderBatch(new Date(2026, 10, 30, 9, 0), 8, 0);
  assert.equal(plan[0].date.getTime(), new Date(2026, 11, 1, 8, 0).getTime());
  const exact = mod.planReminderBatch(new Date(2026, 10, 30, 8, 0), 8, 0);
  assert.equal(exact[0].date.getTime(), new Date(2026, 11, 1, 8, 0).getTime());
});

test('rotation: across 120 days of daily refreshes (and a time change), no back-to-back repeat', () => {
  const { mod } = setup();
  const random = seeded(42);
  let previous = {};
  const delivered = [];
  for (let day = 0; day < 120; day++) {
    // Opened at 7:00 each day; the time moves from 8:00 to 9:00 on day 50.
    const now = new Date(2026, 0, 1 + day, 7, 0);
    const hour = day < 50 ? 8 : 9;
    const plan = mod.planReminderBatch(now, hour, 0, previous, random);
    // Overlapping days keep their text, so the batch is stable across refreshes.
    for (const item of plan) {
      if (item.dayKey in previous) assert.equal(item.messageIndex, previous[item.dayKey]);
    }
    delivered.push(plan[0].messageIndex); // today's fires before tomorrow's refresh
    previous = Object.fromEntries(plan.map((p) => [p.dayKey, p.messageIndex]));
  }
  for (let i = 1; i < delivered.length; i++) assert.notEqual(delivered[i], delivered[i - 1]);
  assert.ok(new Set(delivered).size === 10, 'all 10 texts get used');
});

test('rotation: the first day never repeats the stored day before it', () => {
  const { mod } = setup();
  const now = new Date(2026, 10, 30, 9, 0); // starts tomorrow, so "day before" = today
  for (let shown = 0; shown < 10; shown++) {
    for (let seed = 1; seed <= 50; seed++) {
      const plan = mod.planReminderBatch(now, 8, 0, { '2026-11-30': shown }, seeded(seed));
      assert.notEqual(plan[0].messageIndex, shown);
    }
  }
});

// --- Scheduling, refresh, cancel ------------------------------------------------

test('enable: schedules exactly 30 one-off reminders at the time', async () => {
  const { mod, notif } = setup();
  assert.deepEqual(await mod.applyReminderSchedule(on(8, 0)), { ok: true });
  assertBatchAt(notif, 8, 0);
});

test('refresh: replaces the old DAILY reminder with the batch, leaves the rest', async () => {
  const { mod, notif, storage } = setup();
  storage.set('breathe_reminder_settings_v1', JSON.stringify(on(8, 0)));
  // An older install: the single repeating reminder, plus something unrelated.
  notif.scheduled.set('legacy', { identifier: 'legacy', content: {}, trigger: { type: 'daily', hour: 8, minute: 0 } });
  notif.scheduled.set('weekly-recap', { identifier: 'weekly-recap', content: {}, trigger: { type: 'weekly' } });

  await mod.refreshReminderBatch();
  assertBatchAt(notif, 8, 0);
  assert.ok(!notif.scheduled.has('legacy'), 'old DAILY reminder removed');
  assert.ok(notif.scheduled.has('weekly-recap'), 'non-reminder notification untouched');
  assert.equal(notif.scheduled.size, 31);
});

test('refresh: a full batch at the saved time is left alone (no schedule, no cancel)', async () => {
  const { mod, notif, storage } = setup();
  storage.set('breathe_reminder_settings_v1', JSON.stringify(on(8, 0)));
  await mod.refreshReminderBatch();
  const ids = reminders(notif).map((r) => r.identifier).sort();
  notif.calls.schedule = 0;
  notif.calls.cancel = 0;

  await mod.refreshReminderBatch();
  await mod.refreshReminderBatch();
  assert.deepEqual(notif.calls, { schedule: 0, cancel: 0 });
  assert.deepEqual(reminders(notif).map((r) => r.identifier).sort(), ids);
});

test('refresh: rebuilds once a reminder has fired, keeping the same text for each day', async () => {
  const { mod, notif, storage } = setup();
  storage.set('breathe_reminder_settings_v1', JSON.stringify(on(8, 0)));
  await mod.refreshReminderBatch();
  const first = assertBatchAt(notif, 8, 0);
  notif.scheduled.delete(first[0].identifier); // the earliest one has fired

  await mod.refreshReminderBatch();
  const after = assertBatchAt(notif, 8, 0); // full 30 again, no duplicates
  const bodyByDay = new Map(first.map((r) => [r.trigger.date.toDateString(), r.content.body]));
  for (const r of after) {
    const day = r.trigger.date.toDateString();
    if (bodyByDay.has(day)) assert.equal(r.content.body, bodyByDay.get(day));
  }
});

test('refresh: a batch at a different time than the saved one is rebuilt', async () => {
  const { mod, notif, storage } = setup();
  storage.set('breathe_reminder_settings_v1', JSON.stringify(on(8, 0)));
  await mod.refreshReminderBatch();
  // A fresh module load (cold start) with the saved time now 9:00.
  const reload = setup();
  for (const [k, v] of notif.scheduled) reload.notif.scheduled.set(k, v);
  reload.storage.set('breathe_reminder_settings_v1', JSON.stringify(on(9, 0)));
  await reload.mod.refreshReminderBatch();
  assertBatchAt(reload.notif, 9, 0);
});

test('refresh: cold start and a foreground event together run one refresh', async () => {
  const { mod, notif, storage } = setup();
  storage.set('breathe_reminder_settings_v1', JSON.stringify(on(8, 0)));
  await Promise.all([mod.refreshReminderBatch(), mod.refreshReminderBatch(), mod.refreshReminderBatch()]);
  assert.equal(notif.calls.schedule, 30);
  assertBatchAt(notif, 8, 0);
});

test('refresh does nothing while the reminder is off', async () => {
  const { mod, notif } = setup();
  await mod.refreshReminderBatch();
  assert.equal(notif.scheduled.size, 0);
});

test('time change 8:00 -> 9:00: exactly 30 remain, all at 9:00, none at 8:00', async () => {
  const { mod, notif } = setup();
  await mod.applyReminderSchedule(on(8, 0));
  assert.deepEqual(await mod.applyReminderSchedule(on(9, 0)), { ok: true });
  assertBatchAt(notif, 9, 0);
  assert.equal(reminders(notif).filter((r) => r.trigger.date.getHours() === 8).length, 0);
});

test('a refresh right after a time change uses the new time, even before it is saved', async () => {
  const { mod, notif, storage } = setup();
  storage.set('breathe_reminder_settings_v1', JSON.stringify(on(8, 0)));
  await mod.refreshReminderBatch();
  // Settings/onboarding apply first, then save; a foreground refresh can land in between.
  await Promise.all([mod.applyReminderSchedule(on(9, 0)), mod.refreshReminderBatch()]);
  assertBatchAt(notif, 9, 0);
});

test('reminder off: cancels every reminder, leaves the rest', async () => {
  const { mod, notif } = setup();
  await mod.applyReminderSchedule(on(8, 0));
  notif.scheduled.set('weekly-recap', { identifier: 'weekly-recap', content: {}, trigger: { type: 'weekly' } });
  assert.deepEqual(await mod.applyReminderSchedule({ enabled: false, hour: 8, minute: 0 }), { ok: true });
  assert.equal(reminders(notif).length, 0);
  assert.ok(notif.scheduled.has('weekly-recap'));
  // And a later foreground refresh does not bring them back.
  await mod.refreshReminderBatch();
  assert.equal(reminders(notif).length, 0);
});

test('delete my data path: off with no time also cancels everything', async () => {
  const { mod, notif } = setup();
  await mod.applyReminderSchedule(on(8, 0));
  assert.deepEqual(await mod.applyReminderSchedule({ enabled: false, hour: null, minute: null }), { ok: true });
  assert.equal(reminders(notif).length, 0);
});

// --- Failures never leave fewer reminders than before -------------------------

test('a failed schedule midway removes the partial new batch and keeps the old one', async () => {
  const { mod, notif } = setup();
  await mod.applyReminderSchedule(on(8, 0));
  const before = reminders(notif).map((r) => r.identifier).sort();
  notif.resetCounters();
  notif.fail.scheduleAt = 12;
  const result = await mod.applyReminderSchedule(on(9, 0));
  assert.equal(result.ok, false);
  assert.deepEqual(reminders(notif).map((r) => r.identifier).sort(), before);
  assertBatchAt(notif, 8, 0);
});

test('the first old cancel fails: old batch kept whole, new batch removed again', async () => {
  const { mod, notif } = setup();
  await mod.applyReminderSchedule(on(8, 0));
  const before = reminders(notif).map((r) => r.identifier).sort();
  // The very first cancel (of an old one) fails...
  const original = notif.api.cancelScheduledNotificationAsync;
  let calls = 0;
  notif.api.cancelScheduledNotificationAsync = async (id) => {
    // ...but rolling back the new batch works.
    if (calls++ === 0) throw new Error('cancel failed');
    notif.scheduled.delete(id);
  };
  const result = await mod.applyReminderSchedule(on(9, 0));
  notif.api.cancelScheduledNotificationAsync = original;
  assert.equal(result.ok, false);
  assert.deepEqual(reminders(notif).map((r) => r.identifier).sort(), before);
  assertBatchAt(notif, 8, 0);
});

test('an old cancel fails partway: the new batch stays, never fewer reminders than before', async () => {
  const { mod, notif } = setup();
  await mod.applyReminderSchedule(on(8, 0));
  notif.resetCounters();
  notif.fail.cancelAt = 10; // 10 old ones cancelled, then cancelling fails
  const result = await mod.applyReminderSchedule(on(9, 0));
  assert.deepEqual(result, { ok: true });
  const nine = reminders(notif).filter((r) => r.trigger.date.getHours() === 9);
  const eight = reminders(notif).filter((r) => r.trigger.date.getHours() === 8);
  assert.equal(nine.length, 30, 'the complete new batch is kept');
  assert.equal(eight.length, 20, 'only the leftover old ones remain');
  assert.ok(reminders(notif).length >= 30);

  // The next refresh (cancels working again) clears the leftovers.
  notif.fail.cancelAt = Infinity;
  await mod.refreshReminderBatch();
  assertBatchAt(notif, 9, 0);
});

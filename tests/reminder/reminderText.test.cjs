// The daily reminder's wording. Source check only. Run with:
//   node --test tests/reminder/reminderText.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src/utils/reminders.ts'), 'utf8');

const MESSAGES = [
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
];

test('daily reminder: title "Relief", a body from the list, same channel, one-off date triggers', () => {
  assert.ok(/content: \{\s*title: 'Relief',\s*body: REMINDER_MESSAGES\[item\.messageIndex\],\s*\}/.test(src));
  assert.ok(!/Time to breathe|mindful pause/.test(src), 'old wording gone');
  assert.ok(src.includes("name: 'Daily reminder',"), 'channel name unchanged');
  assert.ok(src.includes('type: Notifications.SchedulableTriggerInputTypes.DATE,'));
  assert.ok(!src.includes('SchedulableTriggerInputTypes.DAILY'), 'no repeating trigger left');
  assert.ok(src.includes('channelId: REMINDER_CHANNEL_ID,'));
  assert.ok(!src.includes('cancelAllScheduledNotificationsAsync'), 'never cancels other notifications');
});

test('the 10 texts live in one list, in this order, and nowhere else', () => {
  const list = src.match(/export const REMINDER_MESSAGES = \[([\s\S]*?)\] as const;/);
  assert.ok(list, 'REMINDER_MESSAGES list found');
  for (const message of MESSAGES) {
    assert.equal(src.split(message).length - 1, 1, `"${message}" appears exactly once`);
  }
  const positions = MESSAGES.map((m) => list[1].indexOf(m));
  assert.ok(positions.every((p) => p >= 0), 'every text is inside the list');
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, 'in the given order');
});

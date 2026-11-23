// The daily reminder's wording. Source check only. Run with:
//   node --test tests/reminder/reminderText.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src/utils/reminders.ts'), 'utf8');

test('daily reminder: title "Relief", the new body, same channel, daily trigger', () => {
  assert.ok(/content: \{\s*title: 'Relief',\s*body: "A few slow breaths, whenever you're ready\.",\s*\}/.test(src));
  assert.ok(!/Time to breathe|mindful pause/.test(src), 'old wording gone');
  assert.ok(src.includes("name: 'Daily reminder',"), 'channel name unchanged');
  assert.ok(src.includes('type: Notifications.SchedulableTriggerInputTypes.DAILY,'));
  assert.ok(src.includes('channelId: REMINDER_CHANNEL_ID,'));
});

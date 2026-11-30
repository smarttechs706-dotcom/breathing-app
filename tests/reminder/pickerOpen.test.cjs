// The time picker builds its wheels once per open, and the Reminder screen's
// Confirm shows "Saving…" and ignores extra taps. Run with:
//   node --test tests/reminder/pickerOpen.test.cjs
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const { loadTs } = require('../auth/helpers.cjs');

const root = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const picker = read('src/components/TimePickerModal.tsx');
const screen = read('app/reminder.tsx');
const { nextOpenState } = loadTs('src/components/wheelLoop.ts');

// --- The picker: one build per open ------------------------------------------

test('open count: +1 on each open, nothing else changes it', () => {
  let s = { visible: false, opens: 0 };
  const step = (visible) => {
    const next = nextOpenState(s, visible);
    const changed = next !== s;
    s = next;
    return changed;
  };
  assert.equal(step(false), false, 'staying closed: no change');
  assert.equal(step(true), true, 'open');
  assert.equal(s.opens, 1);
  assert.equal(step(true), false, 're-render while open: no change, so no extra render');
  assert.equal(step(true), false);
  assert.equal(s.opens, 1, 'still one build for this open');
  assert.equal(step(false), true, 'close');
  assert.equal(s.opens, 1, 'closing does not count');
  assert.equal(step(true), true, 'reopen');
  assert.equal(s.opens, 2, 'reopen gives a new key, so a fresh build at the saved time');
  // A settled state is returned as the same object, which is what stops the
  // render-time update after one extra render.
  assert.equal(nextOpenState(s, true), s);
});

test('no effect bumps a counter any more; the count is set during render', () => {
  assert.ok(!picker.includes('openToken'), 'openToken gone');
  assert.ok(!/useLayoutEffect\(\(\) => \{\s*if \(!visible\) return;/.test(picker), 'old layout effect gone');
  assert.ok(picker.includes('const nextOpen = nextOpenState(openState, visible);'));
  assert.ok(picker.includes('if (nextOpen !== openState) setOpenState(nextOpen);'));
});

test('still opens on the saved time: keys carry the open count and the saved time', () => {
  assert.ok(picker.includes('const wheelKey = `${nextOpen.opens}-${initialHour}-${initialMinute}`;'));
  for (const wheel of ['hour', 'minute', 'period']) {
    assert.equal(picker.split('key={`' + wheel + '-${wheelKey}`}').length - 1, 1, `${wheel} wheel keyed`);
  }
  assert.ok(picker.includes('initialValue={initial12.hour12}'));
  assert.ok(picker.includes('initialValue={initialMin}'));
  assert.ok(picker.includes('initialValue={initial12.period}'));
  assert.ok(picker.includes('initialHour !== null ? to12Hour(initialHour)'));
});

test('the wheel itself (scrolling, snapping, positioning, value read-back) is byte-for-byte unchanged', () => {
  // fc02f32: the last commit before the open-count change.
  const before = execFileSync('git', ['show', 'fc02f32:src/components/TimePickerModal.tsx'], { cwd: root })
    .toString()
    .replace(/\r\n/g, '\n');
  const block = (text) => {
    const start = text.indexOf('function WheelColumnInner<T>(');
    const end = text.indexOf('const WheelColumn = forwardRef(', start);
    assert.ok(start > -1 && end > start, 'WheelColumnInner found');
    return text.slice(start, end);
  };
  assert.equal(block(picker), block(before));
  // The constants it uses are unchanged too.
  const constants = (text) => text.slice(text.indexOf('const ITEM_HEIGHT'), text.indexOf('interface WheelColumnHandle'));
  assert.equal(constants(picker), constants(before));
});

test('Confirm always reads "Confirm" and ignores taps while saving; same pill, no indicator', () => {
  assert.ok(picker.includes('saving = false,'), 'optional, off by default (onboarding unchanged)');
  assert.ok(/onPress=\{handleConfirm\}\s*disabled=\{saving\}/.test(picker));
  assert.ok(picker.includes('<Text style={styles.confirmButtonText}>Confirm</Text>'), 'label is always Confirm');
  assert.ok(!picker.includes('Saving'), 'no Saving label');
  assert.ok(!/ActivityIndicator|opacity: saving|saving \?/.test(picker), 'no spinner, dimming or label swap');
  assert.ok(picker.includes('accessibilityState={{ disabled: saving, busy: saving }}'));
  assert.ok(picker.includes('style={styles.confirmButton}'));
  assert.ok(picker.includes('colors={[colors.inversePrimary, colors.onPrimaryFixedVariant]}'));
});

// --- The Reminder screen ---------------------------------------------------------

function body(text, start) {
  const i = text.indexOf(start);
  assert.ok(i > -1, `${start} found`);
  return text.slice(i, text.indexOf('\n  }\n', i));
}

test('Confirm: one save at a time, the flag always cleared', () => {
  const fn = body(screen, 'async function handleConfirmTime(');
  const guard = fn.indexOf('if (savingRef.current) return;');
  const set = fn.indexOf('savingRef.current = true;');
  const apply = fn.indexOf('await applyReminderSchedule(next)');
  assert.ok(guard > -1 && guard < set && set < apply, 'guard, then mark, then schedule');
  assert.ok(fn.includes('setSaving(true);'));
  assert.ok(/finally \{\s*savingRef\.current = false;\s*setSaving\(false\);\s*\}/.test(fn));
});

test('Confirm: the new time is shown and saved only after ok (unchanged order)', () => {
  const fn = body(screen, 'async function handleConfirmTime(');
  const order = [
    'await applyReminderSchedule(next);',
    'setPickerVisible(false);',
    'if (!result.ok) {',
    'setPermissionError(REMINDER_SCHEDULE_ERROR);\n        return;',
    'setPermissionError(null);',
    'await saveReminderSettings(next);',
    'setReminderSettings(next);',
  ].map((s) => fn.indexOf(s));
  assert.ok(order.every((i) => i > -1), 'all steps present');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'in this order');
});

test('Cancel, Android Back and a tap outside do nothing while saving', () => {
  const fn = body(screen, 'function handleCancelTime(');
  assert.ok(fn.indexOf('if (savingRef.current) return;') < fn.indexOf('setPickerVisible(false);'));
  assert.ok(screen.includes('onCancel={handleCancelTime}'));
  assert.ok(screen.includes('saving={saving}'));
  // In the picker, Back (onRequestClose), the outside tap and Cancel all call onCancel.
  assert.ok(picker.includes('onRequestClose={onCancel}'));
  assert.ok(picker.includes('<Pressable style={styles.backdrop} onPress={onCancel}>'));
  assert.ok(picker.includes('<Pressable onPress={onCancel} hitSlop={8}'));
});

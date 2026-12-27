import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseChangelog, filterUpdates } from "./changelog";
import { vietnameseUpdates } from "./changelog.vi";

const markdown = readFileSync(new URL("../../../CHANGELOG.md", import.meta.url), "utf8");
const updates = parseChangelog(markdown);

test("every published month has matching Vietnamese entries in newest-first order", () => {
  const ids = updates.map(month => month.id);
  assert.ok(ids.length);
  assert.deepEqual(ids, [...new Set(ids)].sort().reverse());
  assert.deepEqual(Object.keys(vietnameseUpdates).sort(), [...ids].sort());
  assert.equal(updates.flatMap(month => month.entries).length, markdown.match(/^- /gm)?.length);
  for (const { id, entries } of updates) {
    assert.match(id, /^\d{4}-(0[1-9]|1[0-2])$/);
    assert.ok(entries.length);
    assert.equal(vietnameseUpdates[id].length, entries.length, id);
    const dates = entries.map(entry => entry.date);
    assert.deepEqual(dates, [...dates].sort().reverse());
    for (const { date, text } of entries) {
      assert.ok(date && date.startsWith(id + "-"), text);
      assert.equal(new Date(date).toISOString().slice(0, 10), date);
      assert.doesNotMatch(text, /github\.com/);
    }
  }
});

test("search combines year and keyword filters and accepts unaccented Vietnamese", () => {
  const results = filterUpdates(updates, "vi", "2026", "  NHAT KY  ");
  assert.ok(results.some(month => month.id === "2026-12"));
  assert.equal(filterUpdates(updates, "en", "2025", "Prepal").length, 0);
  assert.ok(filterUpdates(updates, "en", "2026", "PREPAL").length);
});

test("each day has one list with all changes in their original order", () => {
  for (const language of ["en", "vi"] as const) {
    const months = filterUpdates(updates, language, "", "");
    assert.equal(months.length, updates.length);
    months.forEach(({ days, id }, index) => {
      const { entries } = updates[index];
      assert.deepEqual(days.map(day => day.date), [...new Set(entries.map(entry => entry.date))]);
      assert.deepEqual(days.flatMap(day => day.entries),
        language === "vi" ? vietnameseUpdates[id] : entries.map(entry => entry.text));
      for (const day of days) {
        assert.equal(day.entries.length, entries.filter(entry => entry.date === day.date).length);
      }
    });
  }
});

test("a date search keeps the full list and a keyword search keeps only matching changes", () => {
  const [month] = filterUpdates(updates, "vi", "", "2026-12-06");
  assert.equal(month.id, "2026-12");
  assert.equal(month.days.length, 1);
  assert.equal(month.days[0].date, "2026-12-06");
  assert.equal(month.days[0].entries.length, 3);
  assert.ok(month.days[0].entries.some(text => text.includes("tạo quiz khi trò chuyện")));
  const [english] = filterUpdates(updates, "en", "", "exam import recovery");
  assert.equal(english.days.length, 1);
  assert.equal(english.days[0].dateLabel, "Dec 6");
  assert.equal(english.days[0].entries.length, 1);
});

test("new untranslated months still appear, including wrapped bullets and Windows newlines", () => {
  const data = parseChangelog("# Changes\r\n\r\n## March 2099\r\n\r\n- **2099-03-02** — New\r\n  feature\r\n- **2099-03-01** — Another change");
  const [month] = filterUpdates(data, "vi", "", "feature");
  assert.equal(month.id, "2099-03");
  assert.equal(month.days.length, 1);
  assert.deepEqual(month.days[0].entries, ["New\r\n  feature"]);
  assert.equal(month.days[0].date, "2099-03-02");
});

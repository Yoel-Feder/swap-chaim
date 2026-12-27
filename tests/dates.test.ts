import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, addMonths, latestDue, monthDays } from "@/lib/dates";

test("days and months carry over the end of a year", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-03-01", -1), "2028-02-29");
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
});

test("a repeating card is due on the latest of its days so far", () => {
  assert.equal(latestDue("2026-12-27", "weekly", 27, "2027-01-02"), "2026-12-27");
  assert.equal(latestDue("2026-12-27", "weekly", 27, "2027-01-03"), "2027-01-03");
  assert.equal(latestDue("2026-12-27", "daily", 27, "2027-01-05"), "2027-01-05");
  // The 31st is the last day of a shorter month, and the 31st again after it.
  assert.equal(latestDue("2027-01-31", "monthly", 31, "2027-02-28"), "2027-02-28");
  assert.equal(latestDue("2027-01-31", "monthly", 31, "2027-03-31"), "2027-03-31");
});

test("a month is shown in whole weeks from Sunday", () => {
  // January 2027 starts on a Friday and ends on a Sunday.
  const january = monthDays("2027-01");
  assert.equal(january.length, 42);
  assert.equal(january[0], "2026-12-27");
  assert.equal(january.at(-1), "2027-02-06");
  // February 2026 fits exactly.
  assert.equal(monthDays("2026-02").length, 28);
});

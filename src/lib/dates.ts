import type { Repeat } from "@/lib/board-model";

// Calendar days are written YYYY-MM-DD and months YYYY-MM. They're worked out in UTC,
// so a change to or from summer time can't move them.

const DAY_MS = 24 * 60 * 60 * 1000;

const at = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (date: Date) => date.toISOString().slice(0, 10);

export const addDays = (day: string, days: number) =>
  toDay(new Date(at(day).getTime() + days * DAY_MS));

/** 0 is Sunday. */
export const weekday = (day: string) => at(day).getUTCDay();

export function addMonths(month: string, months: number) {
  const date = at(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return toDay(date).slice(0, 7);
}

/** The whole weeks that hold a month, from Sunday to Saturday. */
export function monthDays(month: string) {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const days = [];
  const end = addDays(last, 6 - weekday(last));
  for (let day = addDays(first, -weekday(first)); day <= end; day = addDays(day, 1)) days.push(day);
  return days;
}

export const formatDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  at(day).toLocaleDateString("en-US", { timeZone: "UTC", ...options });

/** The days after `day` that a repeating card comes back, up to `end`. */
export function comingDays(day: string, repeat: Repeat, end: string) {
  const dayOfMonth = Number(day.slice(8));
  const days = [];
  for (let next = nextDue(day, repeat, dayOfMonth); next <= end; next = nextDue(next, repeat, dayOfMonth)) {
    days.push(next);
  }
  return days;
}

/** When a repeating card is next due. `dayOfMonth` keeps a card for the 31st at the month's end. */
function nextDue(day: string, repeat: Repeat, dayOfMonth: number) {
  if (repeat === "daily") return addDays(day, 1);
  if (repeat === "weekly") return addDays(day, 7);
  const month = addMonths(day.slice(0, 7), 1);
  const last = Number(addDays(`${addMonths(month, 1)}-01`, -1).slice(8));
  return `${month}-${String(Math.min(dayOfMonth, last)).padStart(2, "0")}`;
}

/** The latest day up to `today` that a repeating card is due, or `day` if it isn't due again yet. */
export function latestDue(day: string, repeat: Repeat, dayOfMonth: number, today: string) {
  for (;;) {
    const next = nextDue(day, repeat, dayOfMonth);
    if (next > today) return day;
    day = next;
  }
}

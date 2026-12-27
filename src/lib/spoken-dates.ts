import { addDays, addMonths, weekday } from "@/lib/dates";

// Finds the day in what someone said, such as "tomorrow" or "on January 5th".

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

const NUMBER = `\\d{1,2}|a|${NUMBERS.slice(1).join("|")}`;
const DAY = [
  "today",
  "tonight",
  "tomorrow",
  "the day after tomorrow",
  `in (?:${NUMBER}) (?:day|week)s?`,
  "next week",
  `(?:this |next )?(?:${WEEKDAYS.join("|")})`,
  `(?:${MONTHS.join("|")}) \\d{1,2}(?:st|nd|rd|th)?`,
  "the \\d{1,2}(?:st|nd|rd|th)",
].join("|");
const AT_END = new RegExp(`^(.*?)(?:^| )(?:(?:due|for|on|by) )*(${DAY})$`, "i");

function count(word: string) {
  if (word === "a") return 1;
  const number = NUMBERS.indexOf(word);
  return number === -1 ? Number(word) : number;
}

/** The first `month` from this one on in which `day` exists and hasn't passed. */
function nextOn(day: number, today: string, month?: number) {
  for (let ahead = 0; ahead <= 60; ahead++) {
    const candidate = addMonths(today.slice(0, 7), ahead);
    if (month !== undefined && Number(candidate.slice(5)) !== month) continue;
    const date = `${candidate}-${String(day).padStart(2, "0")}`;
    // A day that doesn't exist, such as February 30, carries over into the next month.
    if (day >= 1 && day <= 31 && date >= today && addDays(`${candidate}-01`, day - 1) === date) {
      return date;
    }
  }
  return null;
}

function resolve(said: string, today: string) {
  const words = said.toLowerCase().split(" ");
  const last = words[words.length - 1];
  if (last === "today" || last === "tonight") return today;
  if (last === "tomorrow") return addDays(today, words.length > 1 ? 2 : 1);
  if (last === "week" && words[0] === "next") return addDays(today, 7);
  if (words[0] === "in") return addDays(today, count(words[1]) * (last.startsWith("week") ? 7 : 1));
  const day = WEEKDAYS.indexOf(last);
  // Always ahead: on a Friday, "Friday" is the next one.
  if (day !== -1) return addDays(today, ((day - weekday(today) + 6) % 7) + 1);
  const month = MONTHS.indexOf(words[0]);
  return nextOn(parseInt(last), today, month === -1 ? undefined : month + 1);
}

/** Takes a day off the end of what was said. */
export function splitDate(said: string, today: string): { rest: string; day: string } | null {
  const match = AT_END.exec(said.trim());
  const day = match && resolve(match[2], today);
  return day ? { rest: match[1].trim(), day } : null;
}

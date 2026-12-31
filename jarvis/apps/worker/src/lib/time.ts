/** Offset of `timeZone` from UTC at the given instant, in ms. */
function offset(utc: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(utc).map((p) => [p.type, Number(p.value)]),
  );
  return Date.UTC(parts.year!, parts.month! - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(utc / 1000) * 1000;
}

const LOCAL = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d)(?::(\d\d))?)?$/;

/** "2027-01-05T09:00" as wall-clock time in `timeZone` → UTC ms. */
export function localToUtc(local: string, timeZone: string): number {
  const m = LOCAL.exec(local);
  if (!m) throw new Error(`Not a local date-time: ${local}`);
  const [, y, mo, d, h = "0", mi = "0", s = "0"] = m;
  const wall = Date.UTC(+y!, +mo! - 1, +d!, +h, +mi, +s);
  if (new Date(wall).getUTCDate() !== +d!) throw new Error(`No such date: ${local}`);
  // Second pass corrects the guess when it lands on the other side of a DST change.
  const guess = wall - offset(wall, timeZone);
  return wall - offset(guess, timeZone);
}

export function utcToLocal(utc: number, timeZone: string): string {
  return new Date(utc + offset(utc, timeZone)).toISOString().slice(0, 16);
}

/** The next time a clock in `timeZone` shows `time` on one of `days` (0 is Sunday), strictly after `after`. */
export function nextOccurrence(time: string, days: number[], timeZone: string, after = Date.now()): number {
  const today = Date.parse(`${utcToLocal(after, timeZone).slice(0, 10)}T00:00:00Z`);
  for (let i = 0; i <= 8; i++) {
    const date = new Date(today + i * 86400_000);
    if (!days.includes(date.getUTCDay())) continue;
    const at = localToUtc(`${date.toISOString().slice(0, 10)}T${time}`, timeZone);
    if (at > after) return at;
  }
  throw new Error("No day chosen");
}

/** Whether a clock time falls in a window that may run past midnight. */
export const inWindow = (time: string, from: string, to: string) => (from <= to ? time >= from && time < to : time >= from || time < to);

export const describeNow = (timeZone: string, now = Date.now()) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "full", timeStyle: "short" }).format(now);

export function isTimeZone(value: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}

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

export const describeNow = (timeZone: string, now = Date.now()) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "full", timeStyle: "short" }).format(now);

export function isTimeZone(value: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}

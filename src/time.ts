// The standard names no time zone
const clockFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Kyiv',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});
const DAY = 24 * 60 * 60 * 1000;

/** What a clock in Kyiv shows, as the timestamp at which a UTC clock shows the same. */
function toKyivClock(timestamp: number): number {
  const parts = new Map(clockFormat.formatToParts(timestamp).map(({ type, value }) => [type, Number(value)]));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.get(type)!;

  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
}

function toDigits(clock: number): string {
  return new Date(clock).toISOString().slice(2, 19).replace(/\D/g, '');
}

/** YYMMDDHHMMSS in Kyiv time, for dates in the years 2000 to 2099. */
export function formatKyivTime(date: Date): string {
  return toDigits(toKyivClock(date.getTime()));
}

/** Reads YYMMDDHHMMSS in Kyiv time. Returns undefined if there is no such date. */
export function parseKyivTime(text: string): Date | undefined {
  if (!/^\d{12}$/.test(text)) return undefined;

  const [year, month, day, hour, minute, second] = text.match(/\d\d/g)!.map(Number) as [
    number, number, number, number, number, number,
  ];
  const clock = Date.UTC(2000 + year, month - 1, day, hour, minute, second);
  // Date.UTC turns 30 February into 1 or 2 March
  if (toDigits(clock) !== text) return undefined;

  const withOffsetOf = (timestamp: number) => clock - (toKyivClock(timestamp) - timestamp);
  const earlier = withOffsetOf(clock - DAY);
  const later = withOffsetOf(clock + DAY);

  // They differ only around a clock change. The hour that repeats in autumn is read as the first
  // one, and the hour that is skipped in spring as the time after it
  const isAfterChange = toKyivClock(earlier) !== clock && toKyivClock(later) === clock;
  return new Date(isAfterChange ? later : earlier);
}

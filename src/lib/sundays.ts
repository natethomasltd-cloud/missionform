// Shadow Sundays (MF-017): the next Sundays a volunteer can pick, and how a Sunday reads on screen.
// Dates are plain calendar dates; no time zone shifts them.
export function nextSundays(count = 6, from = new Date()): string[] {
  const d = new Date(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate()));
  d.setUTCDate(d.getUTCDate() + (7 - d.getUTCDay()));   // the coming Sunday (a week out if today is Sunday)
  return Array.from({ length: count }, (_, i) => new Date(d.getTime() + i * 7 * 86400000).toISOString().slice(0, 10));
}
export const sundayWords = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' });

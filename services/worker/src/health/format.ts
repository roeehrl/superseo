/** Shared Prometheus rendering and time helpers for worker health metrics. */

export type LabelValues = Readonly<Record<string, string>>;
export type Sample = readonly [labels: string, value: number];
export type Gauge = (name: string, help: string, values: readonly Sample[]) => void;
export type Counter = (name: string, help: string, values: readonly Sample[]) => void;

export const escapeLabel = (value: string): string => value.replace(/["\\\n]/g, '');

export function formatLabels(values: LabelValues): string {
  const entries = Object.entries(values);
  if (entries.length === 0) return '';
  return `{${entries.map(([name, value]) => `${name}="${escapeLabel(value)}"`).join(',')}}`;
}

export const toSeconds = (ms: number): number => Math.max(0, Math.round(ms / 1000));

/** Whole calendar days from `now` until `until` in `timeZone`, clamped at 0. */
export function daysUntilInZone(until: Date, now: Date, timeZone: string): number {
  const dayNumber = (at: Date): number => {
    try {
      const formatted = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(at);
      return Date.parse(`${formatted}T00:00:00Z`) / 86_400_000;
    } catch {
      return Date.parse(`${at.toISOString().slice(0, 10)}T00:00:00Z`) / 86_400_000;
    }
  };
  return Math.max(0, dayNumber(until) - dayNumber(now));
}

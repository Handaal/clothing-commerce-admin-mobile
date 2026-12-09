import { getLocale } from "./store";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/u;

function localeTag(): string {
  return getLocale() === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
}

/** A calendar date ("2026-11-20") is a day, not an instant: build it in local time so it never shifts. */
function toDate(value: string | number | Date): { date: Date; dateOnly: boolean } {
  if (value instanceof Date) return { date: value, dateOnly: false };
  if (typeof value === "string") {
    const match = DATE_ONLY.exec(value.trim());
    if (match) {
      return {
        date: new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
        dateOnly: true,
      };
    }
  }
  return { date: new Date(value), dateOnly: false };
}

/**
 * Format an API timestamp in the APP's language (not the phone's), e.g. "20 Nov 2026, 14:05" or its
 * Arabic equivalent. A plain calendar date ("2026-11-20") is shown as a date only ("20 Nov 2026").
 * Latin digits are kept in Arabic too, matching the rest of the app (see locales.ts).
 * Malformed values are returned verbatim so nothing is silently hidden.
 */
export function formatDateTime(value: string | number | Date): string {
  const { date, dateOnly } = toDate(value);
  if (Number.isNaN(date.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat(
      localeTag(),
      dateOnly ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" },
    ).format(date);
  } catch {
    return dateOnly ? date.toLocaleDateString() : date.toLocaleString();
  }
}

/** Date only, e.g. "20 Nov 2026" — for days, periods and due dates. */
export function formatDate(value: string | number | Date): string {
  const { date } = toDate(value);
  if (Number.isNaN(date.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat(localeTag(), { dateStyle: "medium" }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

/** Time of day only, e.g. "14:05". */
export function formatTime(value: string | number | Date): string {
  const { date } = toDate(value);
  if (Number.isNaN(date.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat(localeTag(), { timeStyle: "short" }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

/** Optional timestamp: formatted when present, otherwise the given fallback (e.g. "Never"). */
export function formatDateTimeOr(value: string | null | undefined, fallback: string): string {
  return value ? formatDateTime(value) : fallback;
}

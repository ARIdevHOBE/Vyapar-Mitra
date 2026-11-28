/**
 * Asia/Kolkata date anchoring and delivery time parsing.
 * Authority: TRD.md, APP_FLOW.md, TESTING.md
 */

import { normalizeLookupKey } from './normalize';

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Formats an instant as YYYY-MM-DD in Asia/Kolkata (+05:30).
 */
export function getKolkataDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function isValidIsoDate(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Pure calendar arithmetic for YYYY-MM-DD, handling month/year/leap rollover.
 */
export function addDaysToIsoDate(isoDate: string, days: number): string {
  if (!isValidIsoDate(isoDate)) {
    throw new RangeError(`Invalid ISO date: ${isoDate}`);
  }
  const [yStr, mStr, dStr] = isoDate.split('-');
  const dt = new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr) + days));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats YYYY-MM-DD with month name (e.g. "29 Nov 2026" or "29 Nov").
 */
export function formatDeliveryDateDisplay(
  isoDate: string,
  includeYear = true,
): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [yStr, mStr, dStr] = isoDate.split('-');
  const monthName = MONTH_SHORT_NAMES[Number(mStr) - 1] ?? mStr;
  const dayNum = Number(dStr);
  return includeYear ? `${dayNum} ${monthName} ${yStr}` : `${dayNum} ${monthName}`;
}

export interface DateResolution {
  resolvedDate: string | null;
  requiresExplicitReview: boolean;
  issueCode?: 'KAL_AMBIGUOUS' | 'KAL_CONFIRM_DATE' | 'PARSO_CONFIRM_DATE' | 'INVALID_DATE';
  message?: string;
}

const FUTURE_DELIVERY_CUES =
  /\b(deliver|delivery|dispatch|send|drop|reach|before|by|morning|evening|afternoon|subah|shaam|sham|dopahar|bhej|bhejna|bhejwa|dena|chahiye|pahuncha)\b|डिलीवर|डिलीवरी|भेज|देना|चाहिए|सुबह|शाम|तक/i;

export function parseDeliveryDateText(
  rawDateText: string | null,
  anchorIsoDate: string,
  fullContextText = '',
): DateResolution {
  if (!rawDateText || !rawDateText.trim()) {
    return { resolvedDate: null, requiresExplicitReview: false };
  }

  const norm = normalizeLookupKey(rawDateText);

  if (norm === 'today' || norm === 'aaj' || norm === 'आज') {
    return { resolvedDate: anchorIsoDate, requiresExplicitReview: false };
  }

  if (norm === 'tomorrow' || norm === 'tmrw' || norm === 'tomorow') {
    return {
      resolvedDate: addDaysToIsoDate(anchorIsoDate, 1),
      requiresExplicitReview: false,
    };
  }

  if (norm === 'kal' || norm === 'कल' || norm.startsWith('kal ') || norm.startsWith('कल ')) {
    const hasFutureContext =
      FUTURE_DELIVERY_CUES.test(fullContextText) || FUTURE_DELIVERY_CUES.test(norm);
    const tomorrow = addDaysToIsoDate(anchorIsoDate, 1);
    if (hasFutureContext) {
      return {
        resolvedDate: tomorrow,
        requiresExplicitReview: true,
        issueCode: 'KAL_CONFIRM_DATE',
        message: `"kal" proposed as ${formatDeliveryDateDisplay(tomorrow)} — confirm delivery date.`,
      };
    }
    return {
      resolvedDate: null,
      requiresExplicitReview: true,
      issueCode: 'KAL_AMBIGUOUS',
      message: '"kal" can mean yesterday or tomorrow — choose the delivery date.',
    };
  }

  if (norm === 'day after tomorrow') {
    return {
      resolvedDate: addDaysToIsoDate(anchorIsoDate, 2),
      requiresExplicitReview: false,
    };
  }

  if (norm === 'parso' || norm === 'parson' || norm === 'परसों') {
    const proposed = addDaysToIsoDate(anchorIsoDate, 2);
    return {
      resolvedDate: proposed,
      requiresExplicitReview: true,
      issueCode: 'PARSO_CONFIRM_DATE',
      message: `"parso" proposed as ${formatDeliveryDateDisplay(proposed)} — confirm delivery date.`,
    };
  }

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(norm) && isValidIsoDate(norm)) {
    return { resolvedDate: norm, requiresExplicitReview: false };
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(norm);
  if (dmyMatch) {
    const dd = dmyMatch[1]!.padStart(2, '0');
    const mm = dmyMatch[2]!.padStart(2, '0');
    const yyyy = dmyMatch[3]!;
    const iso = `${yyyy}-${mm}-${dd}`;
    if (isValidIsoDate(iso)) {
      return { resolvedDate: iso, requiresExplicitReview: false };
    }
  }

  // "29 Nov" or "29 Nov 2026"
  const dayMonthMatch = /^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?$/.exec(norm);
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const month = MONTHS[dayMonthMatch[2]!];
    if (month) {
      const anchorYear = Number(anchorIsoDate.slice(0, 4));
      let year = dayMonthMatch[3] ? Number(dayMonthMatch[3]) : anchorYear;
      let candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      // If year was omitted and date is earlier in the year than anchor, roll to next year.
      if (!dayMonthMatch[3] && isValidIsoDate(candidate) && candidate < anchorIsoDate) {
        year += 1;
        candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
      if (isValidIsoDate(candidate)) {
        return { resolvedDate: candidate, requiresExplicitReview: false };
      }
    }
  }

  return {
    resolvedDate: null,
    requiresExplicitReview: true,
    issueCode: 'INVALID_DATE',
    message: `Could not resolve delivery date "${rawDateText.trim()}". Select a date.`,
  };
}

export interface TimeResolution {
  normalizedTime: string | null;
  needsAmPmClarification: boolean;
  message?: string;
}

export function parseDeliveryTimeText(rawTimeText: string | null): TimeResolution {
  if (!rawTimeText || !rawTimeText.trim()) {
    return { normalizedTime: null, needsAmPmClarification: false };
  }

  const trimmed = rawTimeText.trim();
  const norm = normalizeLookupKey(trimmed);

  const hasMeridiem =
    /\b(am|pm|a\.m\.|p\.m\.)\b/i.test(norm) ||
    /\b(morning|evening|afternoon|night|noon|subah|shaam|sham|dopahar|raat)\b/i.test(norm) ||
    /सुबह|शाम|दोपहर|रात/.test(trimmed);

  // Check for "before 10", "by 10", "10 baje se pehle", or bare hour like "10" or "10:30"
  const hasHourNumber = /\b([1-9]|1[0-2])(?::[0-5]\d)?\b/.test(norm);
  const is24Hour = /\b(1[3-9]|2[0-3]):[0-5]\d\b/.test(norm);

  if (hasHourNumber && !hasMeridiem && !is24Hour) {
    return {
      normalizedTime: trimmed,
      needsAmPmClarification: true,
      message: `Clarify AM or PM for "${trimmed}".`,
    };
  }

  // Canonicalize simple "before 10 am" -> "before 10 AM"
  const beforeAmPm = /^(before|by)\s+(\d{1,2}(?::\d{2})?)\s*(am|pm)$/i.exec(norm);
  if (beforeAmPm) {
    return {
      normalizedTime: `${beforeAmPm[1]!.toLowerCase()} ${beforeAmPm[2]!} ${beforeAmPm[3]!.toUpperCase()}`,
      needsAmPmClarification: false,
    };
  }

  return {
    normalizedTime: trimmed,
    needsAmPmClarification: false,
  };
}

/**
 * Shared local-timezone Date/Time manipulation & validation helpers
 * used across Add/Edit Transaction, Voice Entry, DatePickerField, and TimePickerField.
 */

export function captureRecordingTimestamp(): Date {
  return new Date();
}

export function isValidDateTime(value: Date | string | null | undefined): boolean {
  if (value === null || value === undefined || value === '') return false;
  const d = value instanceof Date ? value : new Date(value);
  return !isNaN(d.getTime());
}

/**
 * Updates only the calendar date (year, monthIndex 0-11, day) while preserving the existing time-of-day.
 */
export function updateDatePreservingTime(
  current: Date,
  year: number,
  monthIndex: number,
  day: number
): Date {
  const base = isValidDateTime(current) ? current : new Date();
  const next = new Date(
    year,
    monthIndex,
    day,
    base.getHours(),
    base.getMinutes(),
    base.getSeconds(),
    base.getMilliseconds()
  );
  return next;
}

/**
 * Shifts the calendar date by `daysOffset` relative to `referenceBase`, preserving `timeSource`'s time-of-day.
 */
export function shiftDatePreservingTime(
  referenceBase: Date,
  daysOffset: number,
  timeSource: Date = referenceBase
): Date {
  const base = isValidDateTime(referenceBase) ? new Date(referenceBase.getTime()) : new Date();
  const time = isValidDateTime(timeSource) ? timeSource : base;
  const target = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + daysOffset,
    time.getHours(),
    time.getMinutes(),
    time.getSeconds(),
    time.getMilliseconds()
  );
  return target;
}

/**
 * Updates only the hour (0-23) and minute (0-59) while preserving the existing calendar date.
 */
export function updateTimePreservingDate(
  current: Date,
  hour24: number,
  minute: number
): Date {
  if (!isValidDateTime(current)) {
    throw new Error('Cannot update time on an invalid date.');
  }
  if (!Number.isInteger(hour24) || hour24 < 0 || hour24 > 23) {
    throw new Error('Hour must be an integer between 0 and 23.');
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    throw new Error('Minute must be an integer between 0 and 59.');
  }

  return new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate(),
    hour24,
    minute,
    0,
    0
  );
}

/**
 * Formats a Date into local 12-hour readable time (e.g. "8:45 PM").
 */
export function formatReadableTime(date: Date): string {
  if (!isValidDateTime(date)) return 'Invalid time';
  const h24 = date.getHours();
  const mins = String(date.getMinutes()).padStart(2, '0');
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mins} ${period}`;
}

/**
 * Validates and converts a Date instance into an ISO-8601 UTC instant string for API/DB persistence.
 */
export function toIsoTimestamp(date: Date): string {
  if (!isValidDateTime(date)) {
    throw new Error('Invalid transaction date/time.');
  }
  return date.toISOString();
}


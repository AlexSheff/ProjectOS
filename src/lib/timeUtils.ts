export function resolveTimeZone(timeZone?: string): string {
  const candidate = (timeZone || 'UTC').trim() || 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', {timeZone: candidate}).format(new Date(0));
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function getDateKeyInTimeZone(
  input: Date | number = Date.now(),
  timeZone = 'UTC'
): string {
  const tz = resolveTimeZone(timeZone);
  const date = typeof input === 'number' ? new Date(input) : input;
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getMonthKeyInTimeZone(
  input: Date | number = Date.now(),
  timeZone = 'UTC'
): string {
  return getDateKeyInTimeZone(input, timeZone).slice(0, 7);
}

export function formatTimestampInTimeZone(
  input: Date | number = Date.now(),
  timeZone = 'UTC'
): string {
  const tz = resolveTimeZone(timeZone);
  const date = typeof input === 'number' ? new Date(input) : input;
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${formatted.replace(',', '')} (${tz})`;
  } catch {
    return `${date.toISOString().slice(0, 16).replace('T', ' ')} (UTC)`;
  }
}

export function isDueWithinDaysInTimeZone(
  dueDate: string | undefined,
  days: number,
  timeZone = 'UTC',
  nowMs = Date.now()
): boolean {
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}/.test(dueDate)) return false;
  const cutoff = getDateKeyInTimeZone(nowMs + days * 86_400_000, timeZone);
  return dueDate.slice(0, 10) <= cutoff;
}

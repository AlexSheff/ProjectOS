export function extractDigits(input?: string): string {
  if (!input) return '';
  return input.replace(/\D/g, '');
}

export function sanitizeTelHref(phone?: string): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  const digits = extractDigits(trimmed);
  if (digits.length < 3) return null;
  const hasPlus = trimmed.startsWith('+');
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

export function whatsappHref(phone?: string): string | null {
  const digits = extractDigits(phone);
  if (digits.length < 3) return null;
  return `https://wa.me/${digits}`;
}

export function normalizeTelegramHandle(telegram?: string): string {
  if (!telegram) return '';
  return telegram
    .trim()
    .replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '')
    .replace(/^t\.me\//i, '')
    .replace(/^@+/, '')
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9_]/g, '');
}

export function telegramHref(telegram?: string, phone?: string): string | null {
  const handle = normalizeTelegramHandle(telegram);
  if (handle.length >= 2) {
    return `https://t.me/${handle}`;
  }
  const digits = extractDigits(phone);
  if (digits.length >= 3) {
    return `https://t.me/+${digits}`;
  }
  return null;
}

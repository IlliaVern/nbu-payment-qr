import { PaymentError } from './errors.ts';
import { requireString } from './validate.ts';

// The standard allows only characters that exist in Windows-1251, codes 32-255 except these
const FORBIDDEN_CODES = new Set([127, 152, 160]);
const decoder = new TextDecoder('windows-1251');
const WINDOWS_1251 = new Map(
  Array.from({ length: 224 }, (_, i) => i + 32)
    .filter((code) => !FORBIDDEN_CODES.has(code))
    .map((code) => [decoder.decode(Uint8Array.of(code)), code] as const),
);

export function normalizeText(value: unknown, field: string, maxLength: number): string {
  // U+02BC, the Ukrainian letter apostrophe, is not in Windows-1251, but U+2019 is
  const text = requireString(value, field).normalize('NFC').replaceAll('\u02BC', '\u2019').trim();

  if (!text) {
    throw new PaymentError('REQUIRED', `${field} must not be empty`, field);
  }

  const forbidden = [...text].find((char) => !WINDOWS_1251.has(char));
  if (forbidden !== undefined) {
    throw new PaymentError(
      'FORBIDDEN_CHARACTER',
      `${field} has a character the NBU standard does not allow: ${JSON.stringify(forbidden)}`,
      field,
    );
  }

  if (text.length > maxLength) {
    throw new PaymentError('TOO_LONG', `${field} is too long: ${text.length} characters, max ${maxLength}`, field);
  }

  return text;
}

/** Expects text that normalizeText has checked. */
export function encodeWindows1251(text: string): Buffer {
  return Buffer.from(Array.from(text, (char) => (char === '\n' ? 10 : WINDOWS_1251.get(char)!)));
}

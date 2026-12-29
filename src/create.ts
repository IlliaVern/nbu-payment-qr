import { PaymentError } from './errors.ts';
import {
  EDITABLE_BITS,
  ENCODING_CODES,
  PREFIXES,
  TIME_ZONE,
  TRANSFER_CODES,
  type EditableField,
  type PaymentDetails,
  type PaymentDetails003,
  type TextEncoding,
} from './format.ts';
import { encodeWindows1251, normalizeText } from './text.ts';
import { checkOptions, normalizeAmount, requireString, validateIban, validateTaxId } from './validate.ts';

const MAX_NAME_LENGTH = 140;
const MAX_PURPOSE_LENGTH = 420;
const MAX_DISPLAY_LENGTH = 140;
const MAX_REFERENCE_LENGTH = 35;
const MAX_ENCODED_LENGTH = 475;
const DEFAULT_CATEGORY = 'OTHR/OTHR'; // Privat24 is reported to reject an empty one

const COMMON_KEYS = ['format', 'recipientName', 'iban', 'taxId', 'isIdCard', 'purpose', 'amount'];
const KEYS_003 = ['transfer', 'encoding', 'category', 'reference', 'display', 'editable', 'expiresAt', 'createdAt'];

/** An ignored option could leave a payment unlocked, so unknown ones are errors. */
function checkKeys(details: object, format: '002' | '003'): void {
  checkOptions(details, [...COMMON_KEYS, ...KEYS_003]);

  // Not Object.entries: it would miss the getters of a class
  const extra = KEYS_003.find((key) => (details as Record<string, unknown>)[key] !== undefined);
  if (format === '002' && extra !== undefined) {
    throw new PaymentError('UNSUPPORTED', `${extra} is supported only with format 003`, extra);
  }
}

function lookUp<T>(table: Record<string, T>, value: unknown, field: string): T {
  if (typeof value !== 'string' || !Object.hasOwn(table, value)) {
    throw new PaymentError('INVALID', `Invalid ${field}. Use: ${Object.keys(table).join(', ')}`, field);
  }

  return table[value]!;
}

function buildLockMask(editable: readonly EditableField[] | undefined): string {
  if (editable === undefined) return '';

  if (!Array.isArray(editable)) {
    throw new PaymentError('INVALID', 'editable must be an array of field names', 'editable');
  }

  let mask = 0xffff;
  for (const name of editable) {
    mask &= ~(1 << lookUp(EDITABLE_BITS, name, 'editable'));
  }

  return mask.toString(16).toUpperCase().padStart(4, '0');
}

function toInstant(value: unknown, field: string): Temporal.Instant | undefined {
  if (value === undefined) return undefined;
  if (value instanceof Temporal.Instant) return value;

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return Temporal.Instant.fromEpochMilliseconds(value.getTime());
  }

  throw new PaymentError('INVALID', `${field} must be a valid Date or Temporal.Instant`, field);
}

/** YYMMDDHHMMSS in Kyiv time. */
function formatDateTime(instant: Temporal.Instant | undefined, field: string): string {
  if (!instant) return '';

  const dateTime = instant.toZonedDateTimeISO(TIME_ZONE).toPlainDateTime();
  if (dateTime.year < 2000 || dateTime.year > 2099) {
    throw new PaymentError('INVALID', `${field} must be between the years 2000 and 2099`, field);
  }

  return dateTime
    .toString({ fractionalSecondDigits: 0, roundingMode: 'trunc' })
    .replace(/\D/g, '')
    .slice(2);
}

function checkReference(value: unknown): string {
  if (value === undefined) return '';

  const reference = requireString(value, 'reference');

  // ISO 646, so no Cyrillic and no "№"
  if (!/^[\x20-\x7e]+$/.test(reference) || reference.trim() !== reference) {
    throw new PaymentError(
      'INVALID',
      'reference must have only Latin letters, digits and basic punctuation',
      'reference',
    );
  }

  if (reference.length > MAX_REFERENCE_LENGTH) {
    throw new PaymentError(
      'TOO_LONG',
      `reference is too long: ${reference.length} characters, max ${MAX_REFERENCE_LENGTH}`,
      'reference',
    );
  }

  return reference;
}

function build003Fields(details: PaymentDetails003, amount: string, now: Temporal.Instant) {
  const { transfer = 'regular', encoding = 'utf-8', category = DEFAULT_CATEGORY, editable, display } = details;

  if (typeof category !== 'string' || !/^[A-Z0-9]{4}\/[A-Z0-9]{4}$/.test(category)) {
    throw new PaymentError(
      'INVALID',
      `Invalid category. Expected two ISO 20022 codes, e.g. ${DEFAULT_CATEGORY}`,
      'category',
    );
  }

  const lockMask = buildLockMask(editable);
  if (editable && !amount && !editable.includes('amount')) {
    throw new PaymentError('REQUIRED', 'The amount is locked but not set. Set it or make it editable', 'amount');
  }

  const expiresAt = toInstant(details.expiresAt, 'expiresAt');
  if (expiresAt && Temporal.Instant.compare(expiresAt, now) <= 0) {
    throw new PaymentError('EXPIRED', 'expiresAt has already passed', 'expiresAt');
  }

  const createdAt = toInstant(details.createdAt, 'createdAt');
  if (expiresAt && createdAt && Temporal.Instant.compare(createdAt, expiresAt) > 0) {
    throw new PaymentError('INVALID', 'createdAt is later than expiresAt', 'createdAt');
  }

  return {
    encodingCode: lookUp(ENCODING_CODES, encoding, 'encoding'),
    transferCode: lookUp(TRANSFER_CODES, transfer, 'transfer'),
    category,
    reference: checkReference(details.reference),
    display: display === undefined ? '' : normalizeText(display, 'display', MAX_DISPLAY_LENGTH),
    lockMask,
    expiry: formatDateTime(expiresAt, 'expiresAt'),
    creation: formatDateTime(createdAt, 'createdAt'),
  };
}

function encodeLink(format: '002' | '003', fields: string[], encoding: TextEncoding): string {
  const text = fields.map((field) => `${field}\n`).join('');
  const bytes = encoding === 'windows-1251' ? encodeWindows1251(text) : Buffer.from(text, 'utf-8');
  const encoded = bytes.toString('base64url');

  if (encoded.length > MAX_ENCODED_LENGTH) {
    throw new PaymentError(
      'TOO_LONG',
      `The payment details are too long for a QR code: ${encoded.length} bytes, max ${MAX_ENCODED_LENGTH}. Shorten the purpose or other text`,
    );
  }

  return PREFIXES[format] + encoded;
}

/** Separate from createPaymentLink so that tests can set the clock. */
export function buildLink(details: PaymentDetails, now: Temporal.Instant): string {
  if (typeof details !== 'object' || details === null) {
    throw new PaymentError('INVALID', 'The payment details must be an object');
  }

  const format = lookUp({ '002': '002', '003': '003' } as const, details.format ?? '002', 'format');
  checkKeys(details, format);

  const recipient = normalizeText(details.recipientName, 'recipientName', MAX_NAME_LENGTH);
  const { iban, taxId, isIdCard } = details;
  validateIban(iban);
  validateTaxId(taxId, { isIdCard });

  // The standard asks for UAH3, not UAH3.00
  const amount = details.amount === null ? '' : `UAH${normalizeAmount(details.amount).replace(/\.00$/, '')}`;
  const purpose = normalizeText(details.purpose, 'purpose', MAX_PURPOSE_LENGTH);

  if (details.format !== '003') {
    return encodeLink(
      '002',
      [
        'BCD',
        '002',
        '1', // UTF-8
        'UCT',
        '', // BIC (reserved)
        recipient,
        iban,
        amount,
        taxId,
        '', // Purpose code (reserved)
        '', // Reference (reserved)
        purpose,
        '', // Display text (reserved)
      ],
      'utf-8',
    );
  }

  const extra = build003Fields(details, amount, now);
  return encodeLink(
    '003',
    [
      'BCD',
      '003',
      extra.encodingCode,
      extra.transferCode,
      '', // Unique recipient ID (reserved)
      recipient,
      iban,
      amount,
      taxId,
      extra.category,
      extra.reference,
      purpose,
      extra.display,
      extra.lockMask,
      extra.expiry,
      extra.creation,
      '', // Electronic signature (reserved)
    ],
    details.encoding ?? 'utf-8',
  );
}

/**
 * Checks payment details and builds an NBU payment link, which opens in Ukrainian bank apps.
 * @throws {PaymentError}
 */
export function createPaymentLink(details: PaymentDetails): string {
  return buildLink(details, Temporal.Now.instant());
}

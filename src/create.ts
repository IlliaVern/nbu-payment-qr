import { PaymentError } from './errors.ts';
import {
  EDITABLE_BITS,
  ENCODING_CODES,
  PREFIXES,
  TRANSFER_CODES,
  type EditableField,
  type PaymentDetails,
  type PaymentDetails002,
  type PaymentDetails003,
  type TextEncoding,
} from './format.ts';
import { encodeWindows1251, normalizeText } from './text.ts';
import { formatKyivTime } from './time.ts';
import { checkOptions, lookUp, normalizeAmount, requireString, validateIban, validateTaxId } from './validate.ts';

const MAX_NAME_LENGTH = 140;
const MAX_PURPOSE_LENGTH = 420;
const MAX_DISPLAY_LENGTH = 140;
const MAX_REFERENCE_LENGTH = 35;
const MAX_ENCODED_LENGTH = 475;
const DEFAULT_CATEGORY = 'OTHR/OTHR'; // Privat24 is reported to reject an empty one

// The standard writes years with two digits. In winter, Kyiv is 2 hours ahead of UTC
const MIN_TIMESTAMP = Date.parse('2000-01-01T00:00:00+02:00');
const END_TIMESTAMP = Date.parse('2100-01-01T00:00:00+02:00');

const COMMON_KEYS = [
  'format',
  'recipientName',
  'iban',
  'taxId',
  'isIdCard',
  'purpose',
  'amount',
  'encoding',
] satisfies (keyof PaymentDetails002)[];
const KEYS_003 = [
  'transfer',
  'category',
  'reference',
  'display',
  'editable',
  'expiresAt',
  'createdAt',
] satisfies Exclude<keyof PaymentDetails003, keyof PaymentDetails002>[];

/** An ignored option could leave a payment unlocked, so unknown ones are errors. */
function checkKeys(details: PaymentDetails): void {
  checkOptions(details, [...COMMON_KEYS, ...KEYS_003]);

  // Not Object.entries: it would miss the getters of a class
  const extra = KEYS_003.find((key) => (details as PaymentDetails003)[key] !== undefined);
  if (details.format !== '003' && extra !== undefined) {
    throw new PaymentError('UNSUPPORTED', `${extra} is supported only with format 003`, extra);
  }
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

function toDate(value: unknown, field: string): Date | undefined {
  if (value === undefined) return undefined;

  let timestamp: unknown;
  if (value instanceof Date) {
    timestamp = value.getTime();
  } else if (typeof value === 'object' && value !== null && 'epochMilliseconds' in value) {
    timestamp = value.epochMilliseconds;
  }

  if (typeof timestamp !== 'number' || Number.isNaN(timestamp)) {
    throw new PaymentError('INVALID', `${field} must be a valid Date or Temporal.Instant`, field);
  }

  if (timestamp < MIN_TIMESTAMP || timestamp >= END_TIMESTAMP) {
    throw new PaymentError('INVALID', `${field} must be between the years 2000 and 2099`, field);
  }

  return new Date(timestamp);
}

function checkReference(value: unknown): string {
  if (value === undefined) return '';

  const reference = requireString(value, 'reference');

  // ISO 646, so no Cyrillic and no "№"
  if (!/^[\x20-\x7e]+$/.test(reference) || reference.trim() !== reference) {
    throw new PaymentError(
      'INVALID',
      'reference must have only Latin letters, digits and basic punctuation, and no spaces at the ends',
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

function build003Fields(details: PaymentDetails003, amount: string, now: Date) {
  const { transfer = 'regular', category = DEFAULT_CATEGORY, editable, display } = details;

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

  const expiresAt = toDate(details.expiresAt, 'expiresAt');
  // The link has no milliseconds, so it expires at the start of the second
  if (expiresAt && Math.floor(expiresAt.getTime() / 1000) * 1000 <= now.getTime()) {
    throw new PaymentError('EXPIRED', 'expiresAt has already passed', 'expiresAt');
  }

  const createdAt = toDate(details.createdAt, 'createdAt');
  if (expiresAt && createdAt && createdAt > expiresAt) {
    throw new PaymentError('INVALID', 'createdAt is later than expiresAt', 'createdAt');
  }

  const expiry = expiresAt ? formatKyivTime(expiresAt) : '';
  const creation = createdAt ? formatKyivTime(createdAt) : '';
  // The link has no offset, so in the hour that repeats in autumn a later time can read as an earlier one
  if (expiry && creation > expiry) {
    throw new PaymentError(
      'INVALID',
      'createdAt would read as later than expiresAt, because the clocks in Kyiv go back between them',
      'createdAt',
    );
  }

  return {
    transferCode: lookUp(TRANSFER_CODES, transfer, 'transfer'),
    category,
    reference: checkReference(details.reference),
    display: display === undefined ? '' : normalizeText(display, 'display', MAX_DISPLAY_LENGTH),
    lockMask,
    expiry,
    creation,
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
export function buildLink(details: PaymentDetails, now: Date): string {
  if (typeof details !== 'object' || details === null) {
    throw new PaymentError('INVALID', 'The payment details must be an object');
  }

  const { format = '002', encoding = 'utf-8' } = details;
  lookUp(PREFIXES, format, 'format');
  checkKeys(details);
  const encodingCode = lookUp(ENCODING_CODES, encoding, 'encoding');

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
        encodingCode,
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
      encoding,
    );
  }

  const extra = build003Fields(details, amount, now);
  return encodeLink(
    '003',
    [
      'BCD',
      '003',
      encodingCode,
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
    encoding,
  );
}

/**
 * Checks payment details and builds an NBU payment link, which opens in Ukrainian bank apps.
 * @throws {PaymentError}
 */
export function createPaymentLink(details: PaymentDetails): string {
  return buildLink(details, new Date());
}

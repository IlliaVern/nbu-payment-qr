/// <reference lib="esnext.temporal" preserve="true" />
import { PaymentError } from './errors.ts';
import {
  EDITABLE_BITS,
  ENCODING_CODES,
  PREFIXES,
  TIME_ZONE,
  TRANSFER_CODES,
  type CommonDetails,
  type EditableField,
  type TextEncoding,
  type TransferType,
} from './format.ts';
import { normalizeAmount } from './validate.ts';

interface ParsedCommon extends CommonDetails {
  /** Two decimals, e.g. `"150.50"`, or null if the payer enters it. */
  amount: string | null;
}

export interface ParsedPayment002 extends ParsedCommon {
  format: '002';
}

export interface ParsedPayment003 extends ParsedCommon {
  format: '003';
  transfer: TransferType;
  encoding: TextEncoding;
  category?: string;
  reference?: string;
  display?: string;
  /** Missing if the link leaves the choice to the bank app. */
  editable?: EditableField[];
  expiresAt?: Temporal.Instant;
  createdAt?: Temporal.Instant;
}

export type ParsedPayment = ParsedPayment002 | ParsedPayment003;

const FIELD_COUNT = { '002': 13, '003': 17 } as const;
const MAX_DATA_LENGTH = 2000; // The standard allows 475. This only avoids work on huge input

function invalid(message: string, field?: string): PaymentError {
  return new PaymentError('INVALID_LINK', `Invalid payment link: ${message}`, field);
}

function findKey<K extends string>(table: Record<K, string>, code: string | undefined, field: string): K {
  const key = (Object.keys(table) as K[]).find((name) => table[name] === code);
  if (key === undefined) throw invalid(`unknown ${field}`, field);

  return key;
}

function decodeFields(link: string) {
  const prefix = Object.values(PREFIXES).find((value) => link.startsWith(value));
  if (prefix === undefined) {
    throw invalid(`it must start with ${Object.values(PREFIXES).join(' or ')}`);
  }

  const data = link.slice(prefix.length);
  if (data.length > MAX_DATA_LENGTH) throw invalid('it is too long');

  const [, encoded] = data.match(/^([\w-]+)={0,2}$/) ?? [];
  if (encoded === undefined || encoded.length % 4 === 1) throw invalid('the data is not Base64URL');

  const bytes = Buffer.from(encoded, 'base64url');

  // The first lines are ASCII and name the encoding of the rest
  const [mark, format, encodingCode] = bytes.toString('latin1').split(/\r?\n/, 3);
  if (mark !== 'BCD') throw invalid('the data is not a payment');
  if (format !== '002' && format !== '003') throw invalid('unknown format version', 'format');

  const encoding = findKey(ENCODING_CODES, encodingCode, 'encoding');
  let text: string;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw invalid(`the text is not ${encoding}`, 'encoding');
  }

  const fields = text.split(/\r?\n/);

  // Other generators leave out the last line feed. With fewer fields, the link may have been cut
  // short and lost its lock or expiry date
  if (fields.length === FIELD_COUNT[format] + 1 && fields.at(-1) === '') fields.pop();
  if (fields.length !== FIELD_COUNT[format]) {
    throw invalid('wrong number of fields, it may be cut short');
  }

  return { format, encoding, fields };
}

function parseAmount(value: string): string | null {
  if (!value) return null;

  try {
    return normalizeAmount(value.match(/^UAH(.+)$/)?.[1]);
  } catch {
    throw invalid('unreadable amount', 'amount');
  }
}

function parseLockMask(mask: string): EditableField[] {
  if (!/^[\dA-F]{1,4}$/i.test(mask)) throw invalid('unreadable lock mask', 'editable');

  const bits = Number.parseInt(mask, 16);
  return (Object.keys(EDITABLE_BITS) as EditableField[]).filter((name) => !(bits & (1 << EDITABLE_BITS[name])));
}

function parseDateTime(value: string, field: string): Temporal.Instant {
  const [, year, month, day, hour, minute, second] = value.match(/^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/) ?? [];

  try {
    return Temporal.PlainDateTime.from(`20${year}-${month}-${day}T${hour}:${minute}:${second}`)
      .toZonedDateTime(TIME_ZONE)
      .toInstant();
  } catch {
    throw invalid(`unreadable ${field}`, field);
  }
}

/**
 * Reads a payment link without checking the IBAN, tax ID, texts or expiry date. To check them,
 * pass the result to `createPaymentLink`.
 *
 * A 9-digit tax ID gets `isIdCard: true`, although it could also be a tax ID with a digit missing.
 * Text in the reserved fields of format 002 is left out.
 * @throws {PaymentError} with the code `INVALID_LINK`
 */
export function parsePaymentLink(link: string): ParsedPayment {
  if (typeof link !== 'string') throw invalid('it must be a string');

  const { format, encoding, fields } = decodeFields(link);
  const [, , , transferCode, , recipientName = '', iban = '', amount = '', taxId = ''] = fields;
  const [category, reference, purpose = ''] = fields.slice(9);
  const [display, lockMask, expiry, creation] = fields.slice(12);

  const transfer = findKey(TRANSFER_CODES, transferCode, 'transfer');
  if (format === '002' && transfer !== 'regular') {
    throw invalid('format 002 has only regular transfers', 'transfer');
  }

  const common = {
    recipientName,
    iban,
    taxId,
    ...(/^\d{9}$/.test(taxId) && { isIdCard: true }),
    purpose,
    amount: parseAmount(amount),
  };

  if (format === '002') return { format, ...common };

  return {
    format,
    ...common,
    transfer,
    encoding,
    ...(category && { category }),
    ...(reference && { reference }),
    ...(display && { display }),
    ...(lockMask && { editable: parseLockMask(lockMask) }),
    ...(expiry && { expiresAt: parseDateTime(expiry, 'expiresAt') }),
    ...(creation && { createdAt: parseDateTime(creation, 'createdAt') }),
  };
}

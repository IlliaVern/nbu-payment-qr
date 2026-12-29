import { PaymentError } from './errors.ts';

/** TypeScript types do not protect JavaScript callers or parsed JSON. */
export function requireString(value: unknown, field: string): string {
  if (value === undefined || value === null || value === '') {
    throw new PaymentError('REQUIRED', `${field} is required`, field);
  }

  if (typeof value !== 'string') {
    throw new PaymentError('INVALID', `${field} must be a string`, field);
  }

  return value;
}

export function lookUp<T>(table: Record<string, T>, value: unknown, field: string): T {
  if (typeof value !== 'string' || !Object.hasOwn(table, value)) {
    throw new PaymentError('INVALID', `Invalid ${field}. Use: ${Object.keys(table).join(', ')}`, field);
  }

  return table[value]!;
}

/** A misspelled option must not be ignored. */
export function checkOptions(options: unknown, allowed: readonly string[]): void {
  if (typeof options !== 'object' || options === null) {
    throw new PaymentError('INVALID', 'The options must be an object');
  }

  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && !allowed.includes(key)) {
      throw new PaymentError('UNSUPPORTED', `Unknown option ${JSON.stringify(key)}`, key);
    }
  }
}

/**
 * Checks the format and checksum of a Ukrainian IBAN. Spaces are not allowed.
 * @throws {PaymentError}
 */
export function validateIban(iban: string): void {
  requireString(iban, 'iban');

  if (!/^UA\d{27}$/.test(iban)) {
    throw new PaymentError('INVALID', 'Invalid IBAN format. Expected UA and 27 digits without spaces', 'iban');
  }

  // ISO 13616: "UA" counts as 3010. Check digits are always 02-98, but 00, 01 and 99 can pass
  // the division too
  if (/^UA(00|01|99)/.test(iban) || BigInt(`${iban.slice(4)}3010${iban.slice(2, 4)}`) % 97n !== 1n) {
    throw new PaymentError('CHECKSUM', 'The IBAN checksum does not match, check for a typo', 'iban');
  }
}

function weightedSum(digits: number[], weights: number[]): number {
  return weights.reduce((sum, weight, i) => sum + weight * digits[i]!, 0);
}

function isValidIndividualTaxId(code: string): boolean {
  const digits = Array.from(code, Number);
  const sum = weightedSum(digits, [-1, 5, 7, 9, 4, 6, 10, 5, 7]);
  return (((sum % 11) + 11) % 11) % 10 === digits[9];
}

function isValidCompanyCode(code: string): boolean {
  const digits = Array.from(code, Number);
  const number = Number(code);
  const weights = number >= 30000000 && number <= 60000000 ? [7, 1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5, 6, 7];

  let check = weightedSum(digits, weights) % 11;
  if (check === 10) {
    check = weightedSum(digits, weights.map((weight) => weight + 2)) % 11;
  }

  return check % 10 === digits[7];
}

/**
 * Checks a recipient code: a 10-digit tax ID (РНОКПП) or an 8-digit company code (ЄДРПОУ) with
 * its check digit, or a passport number such as `АА123456`, which has none.
 * @param options.isIdCard Set it for a 9-digit ID card number. Otherwise 9 digits are an error,
 *   because a tax ID with a digit missing looks the same.
 * @throws {PaymentError}
 */
export function validateTaxId(taxId: string, options: { isIdCard?: boolean | undefined } = {}): void {
  checkOptions(options, ['isIdCard']);

  if (options.isIdCard !== undefined && typeof options.isIdCard !== 'boolean') {
    throw new PaymentError('INVALID', 'isIdCard must be true or false', 'isIdCard');
  }

  requireString(taxId, 'taxId');

  // Their check digit is correct, but zeros only stand in for a missing number
  if (/^0+$/.test(taxId)) {
    throw new PaymentError('INVALID', 'The tax ID has only zeros. Use the real number', 'taxId');
  }

  if (options.isIdCard) {
    if (/^\d{9}$/.test(taxId)) return;
    throw new PaymentError('INVALID', 'Invalid ID card number. Expected 9 digits', 'taxId');
  }

  if (/^[А-ЯІЇЄҐ]{2}\d{6}$/.test(taxId)) return;

  if (/^\d{9}$/.test(taxId)) {
    throw new PaymentError(
      'INVALID',
      'The tax ID has 9 digits instead of 10. If it is an ID card number, set isIdCard to true',
      'taxId',
    );
  }

  if (!/^(\d{8}|\d{10})$/.test(taxId)) {
    throw new PaymentError(
      'INVALID',
      'Invalid tax ID format. Expected 10 digits (tax ID), 8 digits (company code) or a passport number such as АА123456',
      'taxId',
    );
  }

  const isValid = taxId.length === 10 ? isValidIndividualTaxId(taxId) : isValidCompanyCode(taxId);
  if (!isValid) {
    throw new PaymentError('CHECKSUM', 'The check digit of the tax ID does not match, check for a typo', 'taxId');
  }
}

/** Always returns two decimals, e.g. "150.50". */
export function normalizeAmount(amount: unknown): string {
  if (amount === undefined || amount === '') {
    throw new PaymentError('REQUIRED', 'amount is required. Use null to let the payer enter it', 'amount');
  }

  // 0.1 + 0.2 becomes "0.30000000000000004" and is rejected, not rounded
  const text = typeof amount === 'number' ? String(amount) : amount;
  if (typeof text !== 'string' || !/^\d{1,9}(\.\d{1,2})?$/.test(text)) {
    throw new PaymentError(
      'INVALID',
      'Invalid amount. Use hryvnias with up to 2 decimals, e.g. 1500 or "150.50" (max 999999999.99)',
      'amount',
    );
  }

  if (Number(text) === 0) {
    throw new PaymentError('INVALID', 'The amount must be greater than zero', 'amount');
  }

  return Number(text).toFixed(2);
}

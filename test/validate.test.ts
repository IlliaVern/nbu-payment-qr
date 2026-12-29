import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateIban, validateTaxId } from '../src/index.ts';
import { normalizeAmount } from '../src/validate.ts';
import { assertPaymentError, DETAILS } from './helpers.ts';

test('validateIban catches a wrong format and a typo', () => {
  validateIban(DETAILS.iban);
  assertPaymentError(() => validateIban('UA27300001'), 'INVALID', 'iban');
  assertPaymentError(() => validateIban('UA27 3000010000000000000000001'), 'INVALID', 'iban');
  assertPaymentError(() => validateIban(`${DETAILS.iban}\n`), 'INVALID', 'iban');
  assertPaymentError(() => validateIban('UA273000010000000000000000002'), 'CHECKSUM', 'iban');
  assertPaymentError(() => validateIban(undefined as never), 'REQUIRED', 'iban');
  assertPaymentError(() => validateIban(27 as never), 'INVALID', 'iban');
});

test('validateIban rejects check digits that are never issued', () => {
  for (const iban of ['UA003000010000000000000000002', 'UA013000010000000000000000081', 'UA993000010000000000000000063']) {
    assert.equal(BigInt(`${iban.slice(4)}3010${iban.slice(2, 4)}`) % 97n, 1n); // Passes the division
    assertPaymentError(() => validateIban(iban), 'CHECKSUM', 'iban', iban);
  }
});

test('validateTaxId accepts tax IDs, company codes and passport numbers', () => {
  validateTaxId('1234567899');
  validateTaxId('00032106'); // Ukreximbank
  validateTaxId('14360570'); // PrivatBank
  validateTaxId('31316718'); // Nova Poshta, uses the alternative weights
  validateTaxId('АА123456');
  validateTaxId('ІА123456'); // І is outside the range А-Я
  // Both sides and the ends of the 30-60 million range, which has its own weights
  for (const code of ['29999993', '30000015', '59999994', '60000006', '60000012']) validateTaxId(code);
  // The first remainder is 10, so there is a second pass
  for (const code of ['12345032', '12345261', '41234030', '41234144']) validateTaxId(code);
});

test('validateTaxId rejects typos and wrong formats', () => {
  for (const code of ['1234567890', '14360571', '12345030', '30000003']) {
    assertPaymentError(() => validateTaxId(code), 'CHECKSUM', 'taxId', code);
  }

  assertPaymentError(() => validateTaxId('123'), 'INVALID', 'taxId');
  assertPaymentError(() => validateTaxId('AA123456'), 'INVALID', 'taxId'); // Latin letters look the same
  assertPaymentError(() => validateTaxId('А123456'), 'INVALID', 'taxId');
  assertPaymentError(() => validateTaxId(''), 'REQUIRED', 'taxId');
  assertPaymentError(() => validateTaxId(14360570 as never), 'INVALID', 'taxId'); // Would lose leading zeros
});

test('validateTaxId rejects all zeros, although their check digit is correct', () => {
  for (const code of ['0000000000', '00000000']) {
    assertPaymentError(() => validateTaxId(code), 'INVALID', 'taxId', code);
  }

  assertPaymentError(() => validateTaxId('000000000', { isIdCard: true }), 'INVALID', 'taxId');
});

test('validateTaxId takes 9 digits for a typo unless they are marked as an ID card', () => {
  assertPaymentError(() => validateTaxId('123456789'), 'INVALID', 'taxId');
  validateTaxId('123456789', { isIdCard: true });
  assertPaymentError(() => validateTaxId('1234567899', { isIdCard: true }), 'INVALID', 'taxId');
  assertPaymentError(() => validateTaxId('123456789', { isIdCard: 'false' as never }), 'INVALID', 'isIdCard');
  assertPaymentError(() => validateTaxId('123456789', { idCard: true } as never), 'UNSUPPORTED', 'idCard');
  assertPaymentError(() => validateTaxId('1234567899', null as never), 'INVALID');
});

test('normalizeAmount accepts strings and numbers', () => {
  for (const [input, expected] of [
    ['1500', '1500.00'], ['150.5', '150.50'], [1500, '1500.00'], [150.5, '150.50'], [0.01, '0.01'],
    ['999999999.99', '999999999.99'], [999999999.99, '999999999.99'],
  ] as const) {
    assert.equal(normalizeAmount(input), expected);
  }
});

test('normalizeAmount rejects unclear amounts instead of rounding them', () => {
  for (const input of [
    '0', '0.00', 0, -5, '-5', '1 500', '1,5', '100abc', '1e3', '0.001', 0.1 + 0.2, 1e9, 1e21, NaN, Infinity, 5n, true, {},
  ]) {
    assertPaymentError(() => normalizeAmount(input), 'INVALID', 'amount', String(input));
  }

  assertPaymentError(() => normalizeAmount(undefined), 'REQUIRED', 'amount');
  assertPaymentError(() => normalizeAmount(''), 'REQUIRED', 'amount');
});

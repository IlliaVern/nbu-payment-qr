import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPaymentLink, parsePaymentLink, type PaymentDetails003 } from '../src/index.ts';
import { assertPaymentError, DETAILS } from './helpers.ts';

const FULL: PaymentDetails003 = {
  ...DETAILS,
  format: '003',
  transfer: 'any',
  encoding: 'windows-1251',
  category: 'SUPP/GDDS',
  reference: 'INV-12',
  display: 'Дякуємо!',
  editable: ['amount', 'purpose'],
  expiresAt: new Date('2099-07-01T09:00:00Z'),
  createdAt: new Date('2026-01-01T10:00:00Z'),
};

const encode = (lines: string[], prefix = 'https://qr.bank.gov.ua/', end = '\n') =>
  prefix + Buffer.from(lines.join('\n') + end).toString('base64url');
const LINES = [
  'BCD', '003', '1', 'UCT', '', 'ФОП Тест', DETAILS.iban, 'UAH150.50', '1234567899', 'OTHR/OTHR', '', 'Послуги', '', '', '', '', '',
];
const withLine = (index: number, value: string) => encode(LINES.with(index, value));

test('reads back a format 002 link', () => {
  const link = createPaymentLink(DETAILS);
  const payment = parsePaymentLink(link);
  assert.deepEqual(payment, { format: '002', encoding: 'utf-8', ...DETAILS });
  assert.equal(createPaymentLink(payment), link);
});

test('reads back a format 002 link in windows-1251, also when it would not fit in UTF-8', () => {
  const details = { ...DETAILS, purpose: 'я'.repeat(200), encoding: 'windows-1251' } as const;
  const link = createPaymentLink(details);
  const payment = parsePaymentLink(link);
  assert.deepEqual(payment, { format: '002', ...details });
  assert.equal(createPaymentLink(payment), link);
});

test('reads back every option of format 003', () => {
  const link = createPaymentLink(FULL);
  const payment = parsePaymentLink(link);
  assert.deepEqual(payment, FULL);
  assert.equal(createPaymentLink(payment), link);
});

test('leaves out options that are not in the link', () => {
  assert.deepEqual(parsePaymentLink(createPaymentLink({ ...DETAILS, format: '003', amount: null })), {
    ...DETAILS, format: '003', amount: null, transfer: 'regular', encoding: 'utf-8', category: 'OTHR/OTHR',
  });
});

test('reads locks: none, all, and bits of fields that are always locked', () => {
  const editable = (mask: string) => (parsePaymentLink(withLine(13, mask)) as PaymentDetails003).editable;
  assert.equal(editable(''), undefined);
  assert.deepEqual(editable('FFFF'), []);
  assert.deepEqual(editable('feff'), ['amount']);
  assert.deepEqual(editable('FFFE'), []);
  assert.deepEqual(editable('FF'), ['amount', 'taxId', 'category', 'purpose', 'display']); // The same as 00FF
});

test('marks a 9-digit ID card number, so that the result can be used again', () => {
  const link = createPaymentLink({ ...DETAILS, taxId: '123456789', isIdCard: true });
  assert.equal(parsePaymentLink(link).isIdCard, true);
  assert.equal(createPaymentLink(parsePaymentLink(link)), link);
});

test('reads links from other generators', () => {
  const expected = parsePaymentLink(encode(LINES));
  assert.deepEqual(parsePaymentLink(encode(LINES, undefined, '')), expected); // No last line feed
  assert.deepEqual(parsePaymentLink(encode(LINES, 'https://bank.gov.ua/qr/')), expected); // Prefix of format 002
  assert.deepEqual(parsePaymentLink(encode([LINES.join('\r\n')], undefined, '\r\n')), expected); // Windows line ends
  assert.deepEqual(parsePaymentLink(`${encode(LINES)}==`), expected); // Base64 padding
  assert.deepEqual(parsePaymentLink(withLine(16, 'RFU')), expected); // Placeholder from the official examples
});

test('reads data of the maximum size with Base64 padding', () => {
  const purpose = 'a'.repeat(356 - Buffer.byteLength(`${LINES.with(11, '').join('\n')}\n`));
  const link = withLine(11, purpose);
  assert.equal(link.length - 'https://qr.bank.gov.ua/'.length, 475);
  assert.equal(parsePaymentLink(`${link}==`).purpose, purpose);
});

test('does not check the values, but createPaymentLink does', () => {
  const payment = parsePaymentLink(withLine(6, 'UA1'));
  assert.equal(payment.iban, 'UA1');
  assertPaymentError(() => createPaymentLink(payment), 'INVALID', 'iban');
});

test('rejects anything that is not a payment link', () => {
  for (const link of [
    '',
    'https://example.com/',
    'http://qr.bank.gov.ua/QkNE',
    'https://qr.bank.gov.ua.example.com/QkNE',
    'https://qr.bank.gov.ua/',
    encode(LINES).replace('https://', 'http:///'),
    ` ${encode(LINES)}`,
    `${encode(LINES)}?a=1`,
    `${encode(LINES)}\n`,
    withLine(11, 'a'.repeat(2000)),
    encode(['hello']),
    encode(LINES.slice(0, 15)),
    encode([...LINES, 'more']),
    encode([...LINES, '', '']),
    undefined,
    null,
    5,
  ]) {
    assertPaymentError(() => parsePaymentLink(link as string), 'INVALID_LINK', undefined, String(link));
  }
});

test('rejects a link that was cut short instead of losing its lock and expiry date', () => {
  const link = createPaymentLink({ ...DETAILS, format: '003', editable: [], expiresAt: new Date('2099-01-01') });
  const expected = parsePaymentLink(link);
  for (let length = link.length - 1; length > 0; length--) {
    try {
      // Without the line feeds of the last, empty fields nothing is lost
      assert.deepEqual(parsePaymentLink(link.slice(0, length)), expected);
      assert.ok(link.length - length <= 2, `cut by ${link.length - length}`);
    } catch (error) {
      assertPaymentError(() => { throw error; }, 'INVALID_LINK', (error as { field?: string }).field, `length ${length}`);
    }
  }
});

test('format 002 has only regular transfers', () => {
  const lines = LINES.slice(0, 13).with(1, '002');
  assert.equal(parsePaymentLink(encode(lines)).format, '002');
  assertPaymentError(() => parsePaymentLink(encode(lines.with(3, 'ICT'))), 'INVALID_LINK', 'transfer');
});

test('rejects a stray character at the end, which Base64 decoders ignore', () => {
  const link = withLine(11, 'abc');
  assert.equal((link.length - 'https://qr.bank.gov.ua/'.length) % 4, 0);
  assertPaymentError(() => parsePaymentLink(`${link}A`), 'INVALID_LINK');
});

test('names the field it cannot read', () => {
  for (const [index, value, field] of [
    [1, '001', 'format'], [2, '3', 'encoding'], [3, 'SCT', 'transfer'], [7, 'USD5', 'amount'], [7, 'UAH', 'amount'], [7, 'UAH0', 'amount'],
    [13, 'XYZ', 'editable'], [14, '270230000000', 'expiresAt'], [14, '27', 'expiresAt'], [15, 'soon', 'createdAt'],
  ] as const) {
    assertPaymentError(() => parsePaymentLink(withLine(index, value)), 'INVALID_LINK', field, `${field} ${value}`);
  }
});

test('rejects text that is not in the encoding the link names', () => {
  const link = createPaymentLink(FULL);
  const bytes = Buffer.from(link.slice('https://qr.bank.gov.ua/'.length), 'base64url');
  bytes[8] = '1'.charCodeAt(0); // Windows-1251 text marked as UTF-8
  assertPaymentError(() => parsePaymentLink(`https://qr.bank.gov.ua/${bytes.toString('base64url')}`), 'INVALID_LINK', 'encoding');
});

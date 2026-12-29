import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildLink } from '../src/create.ts';
import { createPaymentLink, type EditableField, type PaymentDetails, type PaymentDetails003 } from '../src/index.ts';
import { assertPaymentError, decode, DETAILS } from './helpers.ts';

const NOW = new Date('2026-06-15T12:00:00Z');
const later = (date: Date, milliseconds: number) => new Date(date.getTime() + milliseconds);

const create002 = (changes: Record<string, unknown> = {}) => createPaymentLink({ ...DETAILS, ...changes } as PaymentDetails);
const create003 = (changes: Record<string, unknown> = {}) =>
  buildLink({ ...DETAILS, format: '003', ...changes } as PaymentDetails003, NOW);

// Example 4 from annex 4 of the resolution, scanned from its QR code
const OFFICIAL_EXAMPLE =
  'https://qr.bank.gov.ua/QkNECjAwMwoyCklDVAoK0s7CIKvUyiCExcLOk7sKVUE2NzMwMDUyODAwMDAwMjY1MDA1MDQzNTQwNzcKVUFIMTUwCjM3MTkzMDcxCk9USFIvR0REUwoxMjI1MTAyNTc2Cj9NZXJjaGFudEJ1c2luZXNzTmFtZT0iUk9aRVRLQS5VQSIsIM_u6vPv6uAg8u7i4PCz4iwg5-Ds7uLr5e3t_yC5ODIxNTU4OTY1Lgo_PEluc3RyRm9yQ2R0ckFndD48SW5zdHJJbmY-TWVyY2hJRDowMTIzNC1UZXJtSWQ6NDMyMTA8L0luc3RySW5mPjwvSW5zdHJGb3JDZHRyQWd0PgpGRkZGCjI1MDMyMTEyMDAwMAoyNTAxMjkxMjAwMDAKUkZV';

test('format 002 is the default and has 13 fields in order', () => {
  const link = create002();
  assert.ok(link.startsWith('https://bank.gov.ua/qr/'));
  assert.deepEqual(decode(link), [
    'BCD', '002', '1', 'UCT', '', 'ФОП Тест', DETAILS.iban, 'UAH150.50', '1234567899', '', '', 'Оплата за послуги', '',
  ]);

  assert.equal(create002({ format: '002' }), link);
});

test('format 003 has 17 fields in order', () => {
  const link = create003();
  assert.ok(link.startsWith('https://qr.bank.gov.ua/'));
  assert.deepEqual(decode(link), [
    'BCD', '003', '1', 'UCT', '', 'ФОП Тест', DETAILS.iban, 'UAH150.50', '1234567899',
    'OTHR/OTHR', '', 'Оплата за послуги', '', '', '', '', '',
  ]);
});

test('every option of format 003 lands in its own field', () => {
  const fields = decode(create003({
    transfer: 'any', category: 'SUPP/GDDS', reference: 'INV-12', display: 'Дякуємо!', editable: ['amount'],
    expiresAt: new Date('2027-01-02T03:04:05+02:00'), createdAt: new Date('2026-11-12T13:14:15.999+02:00'),
  }));

  assert.equal(fields[3], 'XCT');
  assert.deepEqual(fields.slice(9), [
    'SUPP/GDDS', 'INV-12', 'Оплата за послуги', 'Дякуємо!', 'FEFF', '270102030405', '261112131415', '',
  ]);
});

test('reproduces the official example, except for the reserved signature field', () => {
  const link = buildLink(
    {
      format: '003',
      recipientName: 'ТОВ «ФК „ЕВО“»',
      iban: 'UA673005280000026500504354077',
      taxId: '37193071',
      amount: 150,
      purpose: '?MerchantBusinessName="ROZETKA.UA", Покупка товарів, замовлення №821558965.',
      transfer: 'instant',
      category: 'OTHR/GDDS',
      reference: '1225102576',
      display: '?<InstrForCdtrAgt><InstrInf>MerchID:01234-TermId:43210</InstrInf></InstrForCdtrAgt>',
      editable: [],
      expiresAt: new Date('2025-03-21T12:00:00+02:00'),
      createdAt: new Date('2025-01-29T12:00:00+02:00'),
      encoding: 'windows-1251',
    },
    new Date('2025-02-01T00:00:00+02:00'),
  );

  // The example has the placeholder "RFU" where the rules want an empty field
  assert.deepEqual(decode(link, 'windows-1251'), [
    ...new TextDecoder('windows-1251')
      .decode(Buffer.from(OFFICIAL_EXAMPLE.slice('https://qr.bank.gov.ua/'.length), 'base64url'))
      .split('\n')
      .slice(0, -1),
    '',
  ]);
});

test('transfer types map to their codes', () => {
  assert.equal(decode(create003({ transfer: 'regular' }))[3], 'UCT');
  assert.equal(decode(create003({ transfer: 'instant' }))[3], 'ICT');
  assert.equal(decode(create003({ transfer: 'any' }))[3], 'XCT');
});

test('whole amounts have no decimals, and null lets the payer enter the amount', () => {
  assert.equal(decode(create002({ amount: '1500.00' }))[7], 'UAH1500');
  assert.equal(decode(create002({ amount: 1500 }))[7], 'UAH1500');
  assert.equal(decode(create002({ amount: 150.5 }))[7], 'UAH150.50');
  assert.equal(decode(create002({ amount: null }))[7], '');
  assertPaymentError(() => create002({ amount: undefined }), 'REQUIRED', 'amount');
});

test('the lock mask clears only the bits of editable fields', () => {
  const mask = (editable?: EditableField[]) => decode(create003({ editable }))[13];
  assert.equal(mask(), '');
  assert.equal(mask([]), 'FFFF');
  assert.equal(mask(['recipientName']), 'FFBF');
  assert.equal(mask(['iban']), 'FF7F');
  assert.equal(mask(['amount']), 'FEFF'); // The standard's own example
  assert.equal(mask(['taxId']), 'FDFF');
  assert.equal(mask(['category']), 'FBFF');
  assert.equal(mask(['purpose']), 'EFFF');
  assert.equal(mask(['display']), 'DFFF');
  assert.equal(mask(['amount', 'purpose', 'amount']), 'EEFF');
  for (const editable of [['sum'], ['toString'], [undefined], 'amount', null, true]) {
    assertPaymentError(() => create003({ editable }), 'INVALID', 'editable', String(editable));
  }
});

test('a locked amount must be set', () => {
  assertPaymentError(() => create003({ amount: null, editable: [] }), 'REQUIRED', 'amount');
  assertPaymentError(() => create003({ amount: null, editable: ['purpose'] }), 'REQUIRED', 'amount');
  assert.equal(decode(create003({ amount: null, editable: ['amount'] }))[7], '');
  assert.equal(decode(create003({ amount: null }))[7], '');
});

test('dates can be a Temporal.Instant', () => {
  // Node.js 24 has no Temporal. The real one also has a getter in its prototype
  class Instant {
    get epochMilliseconds() {
      return Date.parse('2026-07-15T12:00:00Z');
    }
  }
  assert.equal(decode(create003({ createdAt: new Instant() }))[15], '260715150000');
});

test('dates are limited to the years 2000 to 2099 in Kyiv', () => {
  const first = new Date('2000-01-01T00:00:00+02:00');
  const end = new Date('2100-01-01T00:00:00+02:00');
  assert.equal(decode(create003({ createdAt: first }))[15], '000101000000');
  assert.equal(decode(create003({ createdAt: later(end, -1) }))[15], '991231235959');
  assertPaymentError(() => create003({ createdAt: later(first, -1) }), 'INVALID', 'createdAt');
  assertPaymentError(() => create003({ createdAt: end }), 'INVALID', 'createdAt');
});

test('expiresAt must be in the future', () => {
  assert.equal(decode(create003({ expiresAt: later(NOW, 1000) }))[14], '260615150001');
  assertPaymentError(() => create003({ expiresAt: NOW }), 'EXPIRED', 'expiresAt');
  const expiresAt = new Date(Date.now() - 1000);
  assertPaymentError(() => createPaymentLink({ ...DETAILS, format: '003', expiresAt }), 'EXPIRED', 'expiresAt');
});

test('expiresAt is compared as the link stores it, without milliseconds', () => {
  const now = new Date('2026-06-15T12:00:00.500Z');
  const create = (expiresAt: string) => buildLink({ ...DETAILS, format: '003', expiresAt: new Date(expiresAt) }, now);
  assertPaymentError(() => create('2026-06-15T12:00:00.900Z'), 'EXPIRED', 'expiresAt');
  assert.equal(decode(create('2026-06-15T12:00:01.000Z'))[14], '260615150001');
});

test('an invoice cannot be created after it expires', () => {
  const expiresAt = later(NOW, 3_600_000);
  assertPaymentError(() => create003({ expiresAt, createdAt: later(expiresAt, 1) }), 'INVALID', 'createdAt');
  create003({ expiresAt, createdAt: expiresAt });
});

test('an invoice cannot read as created after it expires when the clocks go back', () => {
  const createdAt = new Date('2027-10-31T00:50:00Z'); // 03:50, before the change
  const expiresAt = new Date('2027-10-31T01:10:00Z'); // 03:10, after it
  assertPaymentError(() => create003({ expiresAt, createdAt }), 'INVALID', 'createdAt');
  assert.equal(decode(create003({ expiresAt }))[14], '271031031000');
});

test('unusable dates are rejected', () => {
  assertPaymentError(() => create003({ createdAt: new Date('1999-06-01') }), 'INVALID', 'createdAt'); // Would read as 2099
  for (const value of ['2030-01-31', 1893456000000, null, new Date('nonsense'), new Date('2150-01-01'), {}, { epochMilliseconds: '1893456000000' }, { epochMilliseconds: NaN }]) {
    assertPaymentError(() => create003({ expiresAt: value }), 'INVALID', 'expiresAt', String(value));
    assertPaymentError(() => create003({ createdAt: value }), 'INVALID', 'createdAt', String(value));
  }
});

test('options are never ignored silently', () => {
  for (const [key, value] of Object.entries({
    transfer: 'any', category: 'OTHR/OTHR', reference: 'A', display: 'A', editable: [],
    expiresAt: new Date(), createdAt: new Date(),
  })) {
    assertPaymentError(() => create002({ [key]: value }), 'UNSUPPORTED', key);
  }

  assertPaymentError(() => create003({ editble: [] }), 'UNSUPPORTED', 'editble');
  assert.equal(create002({ editable: undefined }), create002());

  class Invoice {
    get editable() {
      return [];
    }
  }

  assertPaymentError(() => createPaymentLink(Object.assign(new Invoice(), DETAILS) as never), 'UNSUPPORTED', 'editable');
});

test('invalid choices are rejected', () => {
  for (const [key, value] of [
    ['format', '001'], ['format', 3], ['format', null], ['transfer', 'fast'], ['transfer', 'toString'], ['transfer', ['any']], ['encoding', 'koi8-u'], ['isIdCard', 'false'],
    ['category', ''], ['category', 'OTHR'], ['category', 'othr/othr'], ['category', 'OTHR/OTHR\n'], ['category', null], ['category', ['OTHR/OTHR']],
  ] as const) {
    assertPaymentError(() => create003({ [key]: value }), 'INVALID', key, `${key} ${value}`);
  }

  for (const details of [undefined, null, 'text']) {
    assertPaymentError(() => createPaymentLink(details as never), 'INVALID');
  }
});

test('text keeps to the characters the standard allows', () => {
  assert.equal(decode(create002({ recipientName: ' ФОП Лукʼян ' }))[5], 'ФОП Лук’ян');
  assert.equal(decode(create002({ purpose: 'Мій рахунок №12'.normalize('NFD') }))[11], 'Мій рахунок №12');
  for (const char of ['🙏', '\n', '\r', '\0', '\x7f', '\x98', '\xa0', 'é']) {
    for (const field of ['recipientName', 'purpose', 'display']) {
      assertPaymentError(() => create003({ [field]: `a${char}b` }), 'FORBIDDEN_CHARACTER', field, JSON.stringify(char));
    }
  }
});

test('a forbidden character is named by its code point, and shown only if it is visible', () => {
  for (const [char, name] of [
    ['\u00a0', 'U+00A0'], ['\u200b', 'U+200B'], ['\u202e', 'U+202E'], ['\ud83d', 'U+D83D'], ['\n', 'U+000A'],
    ['é', 'U+00E9 "é"'], ['🙏', 'U+1F64F "🙏"'],
  ] as const) {
    assert.throws(() => create002({ purpose: `a${char}b` }), {
      code: 'FORBIDDEN_CHARACTER',
      message: `purpose has a character the NBU standard does not allow: ${name}`,
    });
  }
});

test('required details must be there', () => {
  for (const field of ['recipientName', 'iban', 'taxId', 'purpose']) {
    assertPaymentError(() => create002({ [field]: undefined }), 'REQUIRED', field);
    assertPaymentError(() => create002({ [field]: null }), 'REQUIRED', field);
    assertPaymentError(() => create002({ [field]: '' }), 'REQUIRED', field);
    assertPaymentError(() => create002({ [field]: 5 }), 'INVALID', field);
  }

  assertPaymentError(() => create002({ purpose: ' ' }), 'REQUIRED', 'purpose');
  assertPaymentError(() => create003({ display: '' }), 'REQUIRED', 'display');
});

test('the IBAN and tax ID are checked', () => {
  assertPaymentError(() => create002({ iban: 'UA273000010000000000000000002' }), 'CHECKSUM', 'iban');
  assertPaymentError(() => create003({ taxId: '1234567890' }), 'CHECKSUM', 'taxId');
  assertPaymentError(() => create002({ taxId: '123456789' }), 'INVALID', 'taxId');
  assert.equal(decode(create002({ taxId: '123456789', isIdCard: true }))[8], '123456789');
});

test('length limits of single fields', () => {
  assert.equal(decode(create002({ recipientName: 'a'.repeat(140) }))[5]!.length, 140);
  assertPaymentError(() => create002({ recipientName: 'a'.repeat(141) }), 'TOO_LONG', 'recipientName');
  assert.equal(decode(create003({ display: 'a'.repeat(140) }))[12]!.length, 140);
  assertPaymentError(() => create003({ display: 'a'.repeat(141) }), 'TOO_LONG', 'display');
  assert.equal(decode(create003({ reference: 'A'.repeat(35) }))[10]!.length, 35);
  assertPaymentError(() => create003({ reference: 'A'.repeat(36) }), 'TOO_LONG', 'reference');
  // Within the limit of the field, but never fits in the link
  assertPaymentError(() => create002({ purpose: 'a'.repeat(420) }), 'TOO_LONG');
  assertPaymentError(() => create002({ purpose: 'a'.repeat(421) }), 'TOO_LONG', 'purpose');
});

test('reference allows only plain Latin text', () => {
  assertPaymentError(() => create003({ reference: '' }), 'REQUIRED', 'reference');
  for (const reference of ['№12', 'Рахунок', 'café', 'a\nb', ' a']) {
    assertPaymentError(() => create003({ reference }), 'INVALID', 'reference', reference);
  }
});

test('the encoded data can have exactly 475 bytes', () => {
  const length = (chars: number) => create002({ purpose: 'a'.repeat(chars) }).length - 'https://bank.gov.ua/qr/'.length;
  const spare = 356 - Buffer.byteLength(`${decode(create002({ purpose: 'a' })).join('\n')}\n`);
  assert.equal(length(1 + spare), 475); // 356 bytes before Base64URL
  assertPaymentError(() => length(2 + spare), 'TOO_LONG');
});

test('windows-1251 is marked and fits text that is too long in UTF-8', () => {
  const details = { recipientName: 'ФОП Лукʼян Ґедзь', purpose: 'Послуги №1 '.repeat(18).trim() };
  for (const create of [create002, create003]) {
    assertPaymentError(() => create(details), 'TOO_LONG');

    const fields = decode(create({ ...details, encoding: 'windows-1251' }), 'windows-1251');
    assert.equal(fields[2], '2');
    assert.equal(fields[5], 'ФОП Лук’ян Ґедзь');
    assert.equal(fields[11], details.purpose);
  }
});

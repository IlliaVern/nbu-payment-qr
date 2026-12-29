import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatKyivTime, parseKyivTime } from '../src/time.ts';

const read = (text: string) => parseKyivTime(text)?.toISOString();

test('Kyiv time is 2 hours ahead of UTC in winter and 3 in summer', () => {
  for (const [text, iso] of [
    ['260115140000', '2026-01-15T12:00:00.000Z'],
    ['260715150000', '2026-07-15T12:00:00.000Z'],
    ['260101000000', '2025-12-31T22:00:00.000Z'],
    ['240229235959', '2024-02-29T21:59:59.000Z'],
  ] as const) {
    assert.equal(formatKyivTime(new Date(iso)), text);
    assert.equal(read(text), iso);
  }
});

test('clock changes: 29 March 2026 at 03:00 and 25 October 2026 at 04:00', () => {
  assert.equal(read('260329025959'), '2026-03-29T00:59:59.000Z');
  assert.equal(read('260329040000'), '2026-03-29T01:00:00.000Z');
  assert.equal(read('260329033000'), '2026-03-29T01:30:00.000Z'); // Skipped, so 04:30

  assert.equal(read('261025025959'), '2026-10-24T23:59:59.000Z');
  assert.equal(read('261025033000'), '2026-10-25T00:30:00.000Z'); // The first of two
  assert.equal(read('261025040000'), '2026-10-25T02:00:00.000Z');
  assert.equal(formatKyivTime(new Date('2026-10-25T01:30:00Z')), '261025033000'); // The second of two
});

test('dates that do not exist are not read', () => {
  for (const text of ['', '27', '2701020304056', '27010203040a', '270230000000', '261301000000', '260100000000', '260101240000', '260101006000', '260101000060']) {
    assert.equal(parseKyivTime(text), undefined, text);
  }
});

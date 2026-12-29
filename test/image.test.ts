import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Resvg } from '@resvg/resvg-js';
import { PNG } from 'pngjs';
import { createPaymentLink, createQrPng, createQrSvg, PaymentError } from '../src/index.ts';
import { renderPng } from '../src/png.ts';
import { renderSvg } from '../src/svg.ts';
import { createSymbol, type QrSymbol } from '../src/symbol.ts';
import { assertPaymentError, DETAILS, scanPng } from './helpers.ts';

// Capacity in bytes with error correction M, and the badge diameter the NBU requires
const VERSIONS = [
  { version: 10, capacity: 213, badge: 17 },
  { version: 11, capacity: 251, badge: 19 },
  { version: 12, capacity: 287, badge: 19 },
  { version: 13, capacity: 331, badge: 21 },
  { version: 14, capacity: 362, badge: 23 },
  { version: 15, capacity: 412, badge: 23 },
  { version: 16, capacity: 450, badge: 25 },
  { version: 17, capacity: 504, badge: 25 },
];
const MODULE_SIZE = 10;
const LINK_002 = createPaymentLink(DETAILS);
const LINK_003 = createPaymentLink({ ...DETAILS, format: '003' });

const textOfLength = (length: number) => 'https://bank.gov.ua/qr/'.padEnd(length, 'QkNECjAwMgoxClVDVAoK0KTQntCf');
const fill = ({ matrix, version }: QrSymbol, dark: boolean) => ({ matrix: matrix.map((row) => row.map(() => dark)), version });
const rasterize = (svg: string, width: number) => new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng();

const RENDERERS = {
  PNG: (symbol: QrSymbol) => renderPng(symbol),
  SVG: (symbol: QrSymbol) => rasterize(renderSvg(symbol), symbol.matrix.length * MODULE_SIZE),
};

for (const [name, render] of Object.entries(RENDERERS)) {
  for (const { version, capacity, badge } of VERSIONS) {
    test(`${name}, version ${version}: scans, and the badge has the required size`, () => {
      const text = textOfLength(capacity);
      const symbol = createSymbol(text, 'M');
      assert.equal(symbol.version, version);
      assert.equal(scanPng(render(symbol)), text);

      const png = PNG.sync.read(render(fill(symbol, true))); // Any white must be the badge
      const center = png.width / 2;
      const column = Array.from({ length: png.height }, (_, y) => png.data[(y * png.width + center) * 4]!);
      const first = column.findIndex((shade) => shade > 127);
      const last = column.findLastIndex((shade) => shade > 127);
      assert.ok(Math.abs(last - first + 1 - badge * MODULE_SIZE) <= 1);
      assert.ok(column.slice(first, last).some((shade) => shade < 10));
    });
  }

  test(`${name}: the sign is upright and fits the circle the NBU allows for it`, () => {
    const png = PNG.sync.read(render(fill(createSymbol('short', 'M'), false))); // Only the sign is dark
    const center = png.width / 2;
    const isDark = (dx: number, dy: number) => png.data[((center + dy) * png.width + center + dx) * 4]! < 128;

    // The upper end of the sign is on the left and the lower end on the right
    assert.deepEqual([isDark(-33, -51), isDark(33, 51)], [true, true]);
    assert.deepEqual([isDark(-33, 51), isDark(33, -51)], [false, false]);

    let radius = 0;
    for (let y = -center; y < center; y++) {
      for (let x = -center; x < center; x++) {
        if (isDark(x, y)) radius = Math.max(radius, Math.hypot(x + 0.5, y + 0.5));
      }
    }

    const allowed = ((17 - 4) / 2) * MODULE_SIZE;
    assert.ok(radius <= allowed + 0.7 && radius > allowed - 2, `radius ${radius}, allowed ${allowed}`);
  });

  test(`${name}: every module outside the badge is in its place`, () => {
    const symbol = createSymbol('short', 'M');
    const png = PNG.sync.read(render(symbol));
    const middle = symbol.matrix.length / 2;
    symbol.matrix.forEach((cells, row) => {
      cells.forEach((dark, column) => {
        if (Math.hypot(row + 0.5 - middle, column + 0.5 - middle) < 17 / 2 + 1) return;
        const pixel = (column + 0.5) * MODULE_SIZE + (row + 0.5) * MODULE_SIZE * png.width;
        assert.equal(png.data[pixel * 4], dark ? 0 : 255, `row ${row}, column ${column}`);
      });
    });
  });
}

test('codes never go below version 10 or above version 17', () => {
  assert.equal(createSymbol('short', 'M').version, 10);
  assert.equal(createSymbol('short', 'M').matrix.length, 57 + 4 * 2); // Version 10 and the quiet zone
  assertPaymentError(() => createSymbol(textOfLength(505), 'M'), 'TOO_LONG');
  assertPaymentError(() => createSymbol(textOfLength(5000), 'M'), 'TOO_LONG');
});

test('only a text that is too long is reported as TOO_LONG', () => {
  assert.throws(() => createSymbol(textOfLength(5000), 'M'), (error) => {
    return error instanceof PaymentError && error.code === 'TOO_LONG' && error.cause instanceof Error;
  });
  // Any other failure of qr is a bug, not a problem with the input
  assert.throws(() => createSymbol(5 as never, 'M'), (error) => !(error instanceof PaymentError));
});

test('createQrPng and createQrSvg draw the link', () => {
  for (const link of [LINK_002, LINK_003]) {
    assert.equal(scanPng(createQrPng(link)), link);
    assert.equal(scanPng(rasterize(createQrSvg(link), 800)), link);
  }
});

test('moduleSize sets the size of the PNG', () => {
  const modules = PNG.sync.read(createQrPng(LINK_002)).width / 10;
  for (const moduleSize of [4, 7, 40]) {
    const png = createQrPng(LINK_002, { moduleSize });
    assert.equal(PNG.sync.read(png).width, modules * moduleSize);
    assert.equal(scanPng(png), LINK_002);
  }

  for (const moduleSize of [0, 3, 41, 4.5, NaN, '10' as never]) {
    assertPaymentError(() => createQrPng(LINK_002, { moduleSize }), 'INVALID', 'moduleSize', String(moduleSize));
  }
});

test('error correction Q is applied, and only for format 003', () => {
  assert.deepEqual(createQrPng(LINK_003, { errorCorrection: 'Q' }), renderPng(createSymbol(LINK_003, 'Q')));
  assert.equal(createQrSvg(LINK_003, { errorCorrection: 'Q' }), renderSvg(createSymbol(LINK_003, 'Q')));
  assert.notDeepEqual(createSymbol(LINK_003, 'Q').matrix, createSymbol(LINK_003, 'M').matrix);
  assert.equal(scanPng(createQrPng(LINK_003, { errorCorrection: 'Q' })), LINK_003);
  assertPaymentError(() => createQrPng(LINK_002, { errorCorrection: 'Q' }), 'UNSUPPORTED', 'errorCorrection');
  assertPaymentError(() => createQrSvg(LINK_003, { errorCorrection: 'H' as never }), 'INVALID', 'errorCorrection');
});

test('error correction Q fits up to 340 bytes of encoded data', () => {
  const link = (length: number) => 'https://qr.bank.gov.ua/'.padEnd('https://qr.bank.gov.ua/'.length + length, 'QkNE');
  assert.equal(createSymbol(link(340), 'Q').version, 17);
  assertPaymentError(() => createSymbol(link(342), 'Q'), 'TOO_LONG');
});

test('wrong options are rejected, not ignored', () => {
  for (const create of [createQrPng, createQrSvg]) {
    assertPaymentError(() => create(LINK_003, null as never), 'INVALID');
    assertPaymentError(() => create(LINK_003, { errorCorection: 'Q' } as never), 'UNSUPPORTED', 'errorCorection');
    assertPaymentError(() => create(LINK_003, { errorCorrection: Object.create(null) }), 'INVALID', 'errorCorrection');
  }

  assertPaymentError(() => createQrSvg(LINK_003, { moduleSize: 20 } as never), 'UNSUPPORTED', 'moduleSize');
});

test('only NBU payment links get the hryvnia sign', () => {
  assertPaymentError(() => createQrPng('https://example.com/'), 'INVALID_LINK');
  assertPaymentError(() => createQrSvg('https://example.com/'), 'INVALID_LINK');
});

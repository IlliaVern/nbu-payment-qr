/// <reference types="node" preserve="true" />
import { crc32, deflateSync } from 'node:zlib';
import { createBadge, crossings } from './badge.ts';
import { PaymentError } from './errors.ts';
import { createPaymentSymbol, type ErrorCorrection, type QrSymbol } from './symbol.ts';
import { checkOptions } from './validate.ts';

const DEFAULT_MODULE_SIZE = 10;
const MIN_MODULE_SIZE = 4;
const MAX_MODULE_SIZE = 40;
const SUBSAMPLES = 4; // Per pixel in each direction, to smooth the edges of the badge

export interface PngOptions {
  /** `M` by default. `Q` is available only for format 003. */
  errorCorrection?: ErrorCorrection | undefined;
  /** Size of one QR module in pixels, from 4 to 40. 10 by default, which gives images 650-930 px wide. */
  moduleSize?: number | undefined;
}

function drawBadge(pixels: Uint8Array, stride: number, { matrix, version }: QrSymbol, moduleSize: number): void {
  const { radius, sign } = createBadge(version);
  const middle = matrix.length / 2;

  const from = Math.floor((middle - radius) * moduleSize);
  const to = Math.ceil((middle + radius) * moduleSize);

  const toModules = (pixel: number, sample: number) => (pixel + (sample + 0.5) / SUBSAMPLES) / moduleSize - middle;

  for (let py = from; py < to; py++) {
    const inCircle = new Uint8Array(to - from); // Covered subsamples of each pixel
    const inSign = new Uint8Array(to - from);

    for (let sy = 0; sy < SUBSAMPLES; sy++) {
      const y = toModules(py, sy);
      const edges = crossings(sign, y);
      let passed = 0;

      for (let px = from; px < to; px++) {
        for (let sx = 0; sx < SUBSAMPLES; sx++) {
          const x = toModules(px, sx);
          while (passed < edges.length && edges[passed]! <= x) passed++;

          if (x * x + y * y > radius * radius) continue;

          inCircle[px - from]!++;
          if (passed % 2 === 1) inSign[px - from]!++;
        }
      }
    }

    for (let px = from; px < to; px++) {
      const isModuleDark = matrix[Math.floor(py / moduleSize)]![Math.floor(px / moduleSize)]!;
      const outside = SUBSAMPLES ** 2 - inCircle[px - from]!;
      const dark = inSign[px - from]! + (isModuleDark ? outside : 0);
      pixels[py * stride + 1 + px] = Math.round(255 * (1 - dark / SUBSAMPLES ** 2));
    }
  }
}

function chunk(type: string, data: Uint8Array): Buffer<ArrayBuffer> {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);

  const result = Buffer.alloc(body.length + 8);
  result.writeUInt32BE(data.length, 0);
  body.copy(result, 4);
  result.writeUInt32BE(crc32(body), body.length + 4);

  return result;
}

export function renderPng(symbol: QrSymbol, moduleSize = DEFAULT_MODULE_SIZE): Buffer<ArrayBuffer> {
  const { matrix } = symbol;
  const width = matrix.length * moduleSize;
  const stride = width + 1; // Each row starts with its filter type, 0 for none
  const pixels = Buffer.alloc(stride * width);

  matrix.forEach((cells, row) => {
    const start = row * moduleSize * stride;

    cells.forEach((dark, column) => {
      const x = start + 1 + column * moduleSize;
      pixels.fill(dark ? 0 : 255, x, x + moduleSize);
    });

    for (let i = 1; i < moduleSize; i++) {
      pixels.copy(pixels, start + i * stride, start, start + stride);
    }
  });

  drawBadge(pixels, stride, symbol, moduleSize);

  const header = Buffer.alloc(13); // The last bytes stay 0: grayscale, no interlacing
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(width, 4);
  header[8] = 8; // Bit depth

  return Buffer.concat([
    Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Creates a PNG image of the QR code for a payment link, with the ₴ sign the standard requires.
 * @param link Result of `createPaymentLink`, or another NBU payment link.
 * @throws {PaymentError}
 */
export function createQrPng(link: string, options: PngOptions = {}): Buffer<ArrayBuffer> {
  checkOptions(options, ['errorCorrection', 'moduleSize']);

  const { errorCorrection, moduleSize = DEFAULT_MODULE_SIZE } = options;
  if (!Number.isInteger(moduleSize) || moduleSize < MIN_MODULE_SIZE || moduleSize > MAX_MODULE_SIZE) {
    throw new PaymentError(
      'INVALID',
      `moduleSize must be a whole number from ${MIN_MODULE_SIZE} to ${MAX_MODULE_SIZE}`,
      'moduleSize',
    );
  }

  return renderPng(createPaymentSymbol(link, errorCorrection), moduleSize);
}

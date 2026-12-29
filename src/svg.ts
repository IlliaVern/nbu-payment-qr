import { createBadge } from './badge.ts';
import { createPaymentSymbol, type ErrorCorrection, type QrSymbol } from './symbol.ts';
import { checkOptions } from './validate.ts';

export interface SvgOptions {
  /** `M` by default. `Q` is available only for format 003. */
  errorCorrection?: ErrorCorrection | undefined;
}

export function renderSvg({ matrix, version }: QrSymbol): string {
  const size = matrix.length;
  const modules = matrix
    .flatMap((cells, row) =>
      // One rectangle per run of dark modules keeps the file small
      Array.from(cells.map((dark) => (dark ? '1' : '0')).join('').matchAll(/1+/g), ({ index, 0: run }) => {
        return `M${index} ${row}h${run.length}v1h-${run.length}z`;
      }),
    )
    .join('');

  const { radius, sign } = createBadge(version);
  const outline = sign.map(([x, y]) => `${(x + size / 2).toFixed(3)},${(y + size / 2).toFixed(3)}`).join(' ');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">` +
    `<path fill="#fff" d="M0 0h${size}v${size}H0z"/>` +
    `<path shape-rendering="crispEdges" d="${modules}"/>` +
    `<circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="#fff"/>` +
    `<polygon points="${outline}"/>` +
    '</svg>'
  );
}

/**
 * Creates an SVG image of the QR code for a payment link, with the ₴ sign the standard requires.
 * It has no fixed size and scales to its container.
 * @param link Result of `createPaymentLink`, or another NBU payment link.
 * @throws {PaymentError}
 */
export function createQrSvg(link: string, options: SvgOptions = {}): string {
  checkOptions(options, ['errorCorrection']);
  return renderSvg(createPaymentSymbol(link, options.errorCorrection));
}

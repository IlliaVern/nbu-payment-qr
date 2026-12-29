import encodeQR from 'qr';
import { PaymentError } from './errors.ts';
import { parsePaymentLink } from './parse.ts';

/** `M` restores about 15% of a damaged code, `Q` about 25%. */
export type ErrorCorrection = 'M' | 'Q';

export interface QrSymbol {
  /** matrix[row][column], true for dark modules. Includes the quiet zone. */
  matrix: boolean[][];
  version: number;
}

const LEVELS = { M: 'medium', Q: 'quartile' } as const;
const MIN_VERSION = 10;
const MAX_VERSION = 17;
const QUIET_ZONE = 4;

export function createSymbol(text: string, errorCorrection: ErrorCorrection = 'M'): QrSymbol {
  const options = { ecc: LEVELS[errorCorrection], border: QUIET_ZONE };

  let matrix: boolean[][];
  try {
    matrix = encodeQR(text, 'raw', options);
  } catch (cause) {
    throw Object.assign(tooLong(), { cause });
  }

  let version = (matrix.length - QUIET_ZONE * 2 - 17) / 4;
  if (version > MAX_VERSION) throw tooLong();

  if (version < MIN_VERSION) {
    version = MIN_VERSION;
    matrix = encodeQR(text, 'raw', { ...options, version });
  }

  return { matrix, version };
}

function tooLong(): PaymentError {
  return new PaymentError('TOO_LONG', 'The payment link is too long for a QR code with this error correction level');
}

/** Rejects anything but payment links, because the code gets the ₴ sign. */
export function createPaymentSymbol(link: string, errorCorrection: ErrorCorrection = 'M'): QrSymbol {
  const { format } = parsePaymentLink(link);

  if (errorCorrection !== 'M' && errorCorrection !== 'Q') {
    throw new PaymentError('INVALID', 'Invalid errorCorrection. Use: M, Q', 'errorCorrection');
  }

  if (format === '002' && errorCorrection !== 'M') {
    throw new PaymentError('UNSUPPORTED', 'Format 002 allows only error correction M', 'errorCorrection');
  }

  return createSymbol(link, errorCorrection);
}

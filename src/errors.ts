/** `TOO_LONG` without a `field` means that all the details together exceed the limit. */
export type PaymentErrorCode =
  | 'REQUIRED'
  | 'INVALID'
  | 'CHECKSUM'
  | 'FORBIDDEN_CHARACTER'
  | 'TOO_LONG'
  | 'EXPIRED'
  | 'UNSUPPORTED'
  | 'INVALID_LINK';

export class PaymentError extends Error {
  override readonly name = 'PaymentError';
  readonly code: PaymentErrorCode;
  /** The property that caused the error, if there is a single one. */
  readonly field: string | undefined;

  constructor(code: PaymentErrorCode, message: string, field?: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}

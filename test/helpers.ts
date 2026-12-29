import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import decodeQR from 'qr/decode.js';
import { PaymentError, type PaymentErrorCode } from '../src/index.ts';

// Made-up details with valid checksums
export const DETAILS = {
  recipientName: 'ФОП Тест',
  iban: 'UA273000010000000000000000001',
  taxId: '1234567899',
  purpose: 'Оплата за послуги',
  amount: '150.50',
};

export function decode(link: string, encoding = 'utf-8'): string[] {
  const data = new TextDecoder(encoding).decode(Buffer.from(link.split('/').at(-1)!, 'base64url'));
  assert.ok(data.endsWith('\n'));

  return data.slice(0, -1).split('\n');
}

export function scanPng(file: Buffer): string {
  const { width, height, data } = PNG.sync.read(file);

  return decodeQR({ width, height, data }, { timeLimit: Infinity });
}

export function assertPaymentError(run: () => unknown, code: PaymentErrorCode, field?: string, label?: string): void {
  assert.throws(
    run,
    (error) => {
      assert.ok(error instanceof PaymentError, `${label}: ${error}`);
      assert.deepEqual([error.code, error.field], [code, field], label);
      return true;
    },
    label,
  );
}

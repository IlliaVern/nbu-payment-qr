/// <reference lib="esnext.temporal" preserve="true" />
// Spec: NBU Board Resolution No. 97 of 19.08.2025, annexes 1, 3 (format 002) and 4 (format 003)
// https://bank.gov.ua/admin_uploads/law/19082025_97.pdf

/** `any` leaves the choice to the bank. */
export type TransferType = 'regular' | 'instant' | 'any';
export type TextEncoding = 'utf-8' | 'windows-1251';
export type EditableField = 'recipientName' | 'iban' | 'amount' | 'taxId' | 'category' | 'purpose' | 'display';

export const PREFIXES = { '002': 'https://bank.gov.ua/qr/', '003': 'https://qr.bank.gov.ua/' } as const;
export const TIME_ZONE = 'Europe/Kyiv'; // The standard names no time zone

export const TRANSFER_CODES: Record<TransferType, string> = { regular: 'UCT', instant: 'ICT', any: 'XCT' };
export const ENCODING_CODES: Record<TextEncoding, string> = { 'utf-8': '1', 'windows-1251': '2' };

// Field numbers, used as bit numbers counting from 0: in the standard's example, FEFF unlocks
// only the amount (field 8)
export const EDITABLE_BITS: Record<EditableField, number> = {
  recipientName: 6,
  iban: 7,
  amount: 8,
  taxId: 9,
  category: 10,
  purpose: 12,
  display: 13,
};

export interface CommonDetails {
  /** Up to 140 characters. */
  recipientName: string;
  /** `UA` and 27 digits, without spaces. */
  iban: string;
  /** 10-digit tax ID (РНОКПП), 8-digit company code (ЄДРПОУ) or passport number, as a string. */
  taxId: string;
  /** Set to true if `taxId` is a 9-digit ID card number. */
  isIdCard?: boolean | undefined;
  /** The size limit of the whole link leaves room for about 115 Cyrillic or 230 Latin characters. */
  purpose: string;
  /** Hryvnias, e.g. `1500` or `"150.50"`. Use null to let the payer enter the amount. */
  amount: string | number | null;
}

export interface PaymentDetails002 extends CommonDetails {
  format?: '002' | undefined;
}

export interface PaymentDetails003 extends CommonDetails {
  format: '003';
  /** `regular` by default. */
  transfer?: TransferType | undefined;
  /** `utf-8` by default. `windows-1251` fits about twice as much Cyrillic text. */
  encoding?: TextEncoding | undefined;
  /** ISO 20022 category and purpose codes, `OTHR/OTHR` by default. */
  category?: string | undefined;
  /** Invoice ID, up to 35 Latin letters, digits and punctuation marks. */
  reference?: string | undefined;
  /** Text shown to the payer but not sent with the payment, up to 140 characters. */
  display?: string | undefined;
  /**
   * Fields the payer may change; all others are locked, so `[]` locks everything.
   * Without it, the bank app decides. Some apps ignore locks.
   */
  editable?: readonly EditableField[] | undefined;
  /** Must be in the future. Some bank apps ignore it. */
  expiresAt?: Date | Temporal.Instant | undefined;
  createdAt?: Date | Temporal.Instant | undefined;
}

/** Format 002 is the default because more bank apps support it. */
export type PaymentDetails = PaymentDetails002 | PaymentDetails003;

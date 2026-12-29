# Changelog

This project follows [Semantic Versioning](https://semver.org). Before 1.0.0, a minor version can contain breaking changes.

## 0.3.0 (2026-12-29)

- `createPaymentLink` accepts `encoding: 'windows-1251'` for format 002 too, which fits about twice as much Cyrillic text. The default is still UTF-8
- `parsePaymentLink` returns `encoding` for format 002 too. Before, a long link in Windows-1251 could not be created again from the result
- An unexpected failure of the QR library is thrown as it is, not reported as `TOO_LONG`
- `createPaymentLink` rejects an `expiresAt` that has passed once its milliseconds are dropped
- `createPaymentLink` rejects a `createdAt` that would read as later than `expiresAt` because the clocks go back in autumn
- The `FORBIDDEN_CHARACTER` message names the code point, such as `U+00A0`, and shows the character only if it is visible
- The `UNSUPPORTED` message for error correction Q in format 002 no longer says that the standard forbids it

## 0.2.0 (2026-12-29)

- Support Node.js 24
- **Breaking:** `parsePaymentLink` returns `expiresAt` and `createdAt` as `Date` instead of `Temporal.Instant`. On Node.js 26, convert one with `date.toTemporalInstant()`
- `parsePaymentLink` rejects a time with 60 seconds instead of reading it as 59
- `createPaymentLink` rejects `format: null` instead of using format 002

## 0.1.0 (2026-12-29)

- Create and read NBU payment links in formats 002 and 003
- Draw them as PNG or SVG QR codes with the hryvnia sign
- Check IBANs and tax IDs

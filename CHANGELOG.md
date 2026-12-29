# Changelog

This project follows [Semantic Versioning](https://semver.org). Before 1.0.0, a minor version can contain breaking changes.

## 0.2.0 (2026-12-29)

- Support Node.js 24
- **Breaking:** `parsePaymentLink` returns `expiresAt` and `createdAt` as `Date` instead of `Temporal.Instant`. On Node.js 26, convert one with `date.toTemporalInstant()`
- `parsePaymentLink` rejects a time with 60 seconds instead of reading it as 59
- `createPaymentLink` rejects `format: null` instead of using format 002

## 0.1.0 (2026-12-29)

- Create and read NBU payment links in formats 002 and 003
- Draw them as PNG or SVG QR codes with the hryvnia sign
- Check IBANs and tax IDs

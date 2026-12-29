# nbu-payment-qr

A Node.js library that creates and reads NBU (National Bank of Ukraine) payment links and draws them as QR codes. It is for backends: no browser code, no CLI, no network or file access.

## Commands

```bash
pnpm install
pnpm typecheck
pnpm test            # Runs the .ts files directly, no build needed
pnpm test:coverage   # Fails below 95%
pnpm build           # Writes dist/
pnpm check:package   # publint, checks what npm users get
```

## Structure

```
src/
├── index.ts     # Public API: only what is exported here is public
├── format.ts    # Types and codes that create.ts and parse.ts share
├── create.ts    # createPaymentLink
├── parse.ts     # parsePaymentLink
├── validate.ts  # IBAN, tax ID and amount
├── text.ts      # Allowed characters, Windows-1251
├── time.ts      # Dates in Kyiv time
├── symbol.ts    # QR symbol within the allowed versions
├── badge.ts     # Geometry of the hryvnia sign
├── png.ts, svg.ts
└── errors.ts    # PaymentError
test/            # node:test, one file per area
docs/            # Image for README.md
```

## Rules

- Node.js 24+, so no `Temporal` in the code, although callers may pass a `Temporal.Instant`. ES modules, TypeScript that Node can strip: no enums, namespaces or parameter properties. Import with the `.ts` extension
- Keep `qr` the only runtime dependency. It is pinned to an exact version because it is still 0.x; tests also use its decoder
- Every input error is a `PaymentError` with a code and a field. Codes and fields are public API: changing one is a breaking change
- Check types at run time too, because JavaScript callers and parsed JSON skip TypeScript. Never ignore or silently correct a value that changes the payment: throw
- Error messages must not contain names, IBANs or tax IDs, because callers log them
- Use only made-up payment details in code, tests and docs, except for the official NBU samples
- Comments explain why, not what. Blank lines separate the logical steps of a function
- For a user-visible change, update README.md and CHANGELOG.md
- Only the maintainer releases. Pushing a `vX.Y.Z` tag that matches package.json stages the version on npm (`publish.yml`), and it goes public after approval there. A published version number can never be reused

## The NBU standard

[NBU Resolution No. 97 of 19.08.2025](https://bank.gov.ua/admin_uploads/law/19082025_97.pdf), annexes 1 (general), 3 (format 002) and 4 (format 003). Rules that are easy to break:

- 13 fields in format 002 and 17 in 003, each ending with LF, the last one included. Reserved fields stay empty but keep their line
- Whole amounts have no decimals: `UAH3`, not `UAH3.00`
- Text is in UTF-8 (encoding `1`) or Windows-1251 (`2`) in both formats. UTF-8 is the default here. Windows-1251 in format 002 is tested only with monobank and Privat24 on iOS
- Text can have only characters that exist in Windows-1251, also when it is encoded in UTF-8
- Data is Base64URL, max 475 bytes, after `https://bank.gov.ua/qr/` (002) or `https://qr.bank.gov.ua/` (003)
- QR version 10-17. Error correction is M or Q in format 003. For format 002 the standard asks for the "optimal" level and rules out only L; using only M there is this library's choice
- Printed modules should be at least 0.5 mm, which is a recommendation (annex 1, clause 18)
- The hryvnia sign on a white circle is mandatory, and the size of the circle depends on the QR version

Format 003 only:

- Field 10 (category/purpose) is mandatory. `OTHR/OTHR` is the default because Privat24 reportedly rejects an empty one
- Field 14 is a hex lock mask where field N is bit N counting from 0. The rules are ambiguous, but their `FEFF` example unlocks only the amount (field 8)
- Fields 15 and 16 are `YYMMDDHHMMSS`. The rules name no time zone; this library uses Kyiv time
- Field 17 (signature) is reserved and stays empty, although the official examples contain the placeholder `RFU`

The IBANs in the format 002 examples have wrong check digits, so this library rejects them. So does monobank, tested with example 1.

Bank support varies. Our own results are in README.md. Notes from tests on real phones: [nbu-qr-code-swift](https://github.com/skules777/nbu-qr-code-swift/blob/HEAD/docs/NBU-COMPLIANCE.md).

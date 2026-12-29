# nbu-payment-qr

Payment links and QR codes in the National Bank of Ukraine (NBU) standard, for Node.js backends. The payer scans the code or opens the link, and their bank app fills in the payment details.

> Бібліотека для Node.js, яка створює та читає платіжні посилання і QR-коди за стандартом НБУ (формати 002 і 003). Платник сканує код, і банківський застосунок сам заповнює реквізити.

<img src="https://raw.githubusercontent.com/IlliaVern/nbu-payment-qr/main/docs/example.png" width="240" alt="QR code with the hryvnia sign in the centre">

- **Formats 002 and 003** of [NBU Resolution No. 97 of 19.08.2025](https://bank.gov.ua/admin_uploads/law/19082025_97.pdf)
- **PNG and SVG** with the ₴ sign the standard requires, without a browser or native modules
- **Strict checks** of IBAN and tax ID check digits, allowed characters and length limits
- **Reads links back** into payment details
- Written in TypeScript, with one dependency ([`qr`](https://github.com/paulmillr/qr))

The library only creates codes. It cannot tell you whether a payment has arrived: for that you need your bank's API or statements.

This is an independent project. It is not affiliated with or endorsed by the National Bank of Ukraine.

## Install

```bash
npm install nbu-payment-qr
```

It needs Node.js 24 or later and is an ES module. TypeScript projects need TypeScript 5.8 or later and `@types/node` 24 or later.

## Quick start

```js
import { writeFile } from 'node:fs/promises';
import { createPaymentLink, createQrPng } from 'nbu-payment-qr';

const link = createPaymentLink({
  recipientName: 'ФОП Прізвище Імʼя По батькові',
  iban: 'UA273000010000000000000000001',
  taxId: '1234567899',
  purpose: 'Оплата за рахунком №12',
  amount: '1500.00',
});

await writeFile('invoice-12.png', createQrPng(link));
```

Before you send codes to clients, scan one with a bank app and check the details.

### In an HTTP server

```js
import { createServer } from 'node:http';
import { createPaymentLink, createQrPng, PaymentError } from 'nbu-payment-qr';

createServer((request, response) => {
  try {
    const amount = URL.parse(request.url, 'http://localhost')?.searchParams.get('amount') ?? '';
    const link = createPaymentLink({
      recipientName: 'ФОП Прізвище Імʼя По батькові',
      iban: 'UA273000010000000000000000001',
      taxId: '1234567899',
      purpose: 'Оплата за послуги',
      amount,
    });
    response.setHeader('Content-Type', 'image/png').end(createQrPng(link));
  } catch (error) {
    if (!(error instanceof PaymentError)) {
      console.error(error);
      response.writeHead(500).end();
      return;
    }
    response.writeHead(400, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ code: error.code, field: error.field, message: error.message }));
  }
}).listen(3000);
```

## Recipes

These examples use `link` and `createQrPng` from the [quick start](#quick-start).

### JSON response

```js
const body = JSON.stringify({
  link,
  image: `data:image/png;base64,${createQrPng(link).toString('base64')}`,
});
```

A web page can show it with `<img src={image}>`. If the client is on their phone already, show `link` as a button too, because they can't scan their own screen.

### PDF invoice

With [PDFKit](https://pdfkit.org):

```js
import { createWriteStream } from 'node:fs';
import PDFDocument from 'pdfkit';

const doc = new PDFDocument();
doc.pipe(createWriteStream('invoice-12.pdf'));

doc.font('fonts/YourFont.ttf').text('Рахунок №12');
doc.image(createQrPng(link), { width: 150, link });

doc.end();
```

Use your own font file with Cyrillic letters, because the fonts built into PDF don't have them. `width` is in points: 150 is about 5 cm. Don't print the code much smaller: the NBU recommends at least 0.5 mm per module, which is 4.7 cm for the largest code.

### Email

With [Nodemailer](https://nodemailer.com):

```js
import nodemailer from 'nodemailer';

const transport = nodemailer.createTransport(process.env.SMTP_URL);

await transport.sendMail({
  from: 'billing@example.com',
  to: 'client@example.com',
  subject: 'Рахунок №12',
  html: `
    <p><a href="${link}">Оплатити в застосунку банку</a></p>
    <img src="cid:payment-qr" width="300" alt="QR-код для оплати">
  `,
  attachments: [{ filename: 'invoice-12.png', content: createQrPng(link), cid: 'payment-qr' }],
});
```

Attach the image like this instead of using a `data:` URL or an SVG, because many email apps don't show those.

## API

### `createPaymentLink(details): string`

| Property | Required | Description |
|---|---|---|
| `recipientName` | yes | Up to 140 characters |
| `iban` | yes | `UA` and 27 digits, without spaces |
| `taxId` | yes | A string: 10-digit tax ID, 8-digit company code or passport number |
| `purpose` | yes | About 115 Cyrillic (in UTF-8) or 230 Latin characters, see [Limits](#limits) |
| `amount` | yes | Hryvnias, such as `1500` or `"150.50"`. `null` lets the payer enter the amount, so check values that come from a database or JSON |
| `isIdCard` | no | `true` if `taxId` is a 9-digit ID card number |
| `format` | no | `'002'` (default) or `'003'` |
| `encoding` | no | `'utf-8'` (default) or `'windows-1251'`, which fits about twice as much Cyrillic. See [Bank support](#bank-support) |

Format 002 is the default because more bank apps support it. Format 003 has these extra options, all optional. Using one with format 002 is an error.

| Property | Description |
|---|---|
| `editable` | Fields the payer may change: `recipientName`, `iban`, `amount`, `taxId`, `category`, `purpose`, `display`. All others are locked, so `[]` locks everything. Without this option, the bank app decides |
| `expiresAt` | `Date` in the future. Milliseconds are dropped, because the link has only whole seconds |
| `createdAt` | `Date` when the invoice was created. Not later than `expiresAt` |
| `transfer` | `'regular'` (default), `'instant'` or `'any'` |
| `reference` | Invoice ID, up to 35 Latin letters, digits and punctuation marks |
| `display` | Text shown to the payer but not sent with the payment, up to 140 characters |
| `category` | ISO 20022 category and purpose codes, `'OTHR/OTHR'` by default |

```js
createPaymentLink({
  ...details,
  format: '003',
  editable: [],
  expiresAt: new Date('2030-01-31T18:00:00+02:00'),
  reference: 'INV-12',
});
```

Both dates can also be a `Temporal.Instant`, which Node.js has since version 26. Dates are written in Kyiv time without an offset. In the hour that repeats when clocks go back in autumn, a time can be read as one hour earlier. If that would put `createdAt` after `expiresAt`, `createPaymentLink` throws `INVALID`.

Bank apps may ignore locks and expiry dates. Always check the amount you actually received.

### `createQrPng(link, options?): Buffer`

Options: `moduleSize`, the pixels per QR module, from 4 to 40 (default 10, which gives images 650–930 px wide), and `errorCorrection`, `'M'` (default) or `'Q'` (format 003 only).

Drawing blocks the event loop: usually for under 15 ms, but for about 100 ms with a `moduleSize` of 40. Don't let clients of your API choose the size freely.

### `createQrSvg(link, options?): string`

Option: `errorCorrection`, as above. The SVG has no fixed size and scales to its container.

Both functions accept only NBU payment links, because the ₴ sign marks a payment code. They don't check the payment details in the link. For a link from elsewhere, draw `createPaymentLink(parsePaymentLink(link))`, which also rejects expired links.

### `parsePaymentLink(link): ParsedPayment`

Reads a link in either format and returns dates as `Date`. It accepts small deviations from the standard that other generators make, but not links that were cut short.

- It doesn't check the IBAN, tax ID, texts or expiry date. To check them, pass the result to `createPaymentLink`.
- Texts are returned unchanged, including any HTML, control characters and characters that change the text direction. Escape or clean them before you display or log them.
- A tax ID with 9 digits is returned with `isIdCard: true`, although it could also be a tax ID with a digit missing.
- Text in the reserved fields of format 002 is left out.
- Links with the prefix of one particular bank, which format 003 allows, are not supported.

### `validateIban(iban)` and `validateTaxId(taxId, { isIdCard? })`

Return nothing if the value is valid and throw a `PaymentError` if not. A valid check digit catches typos, but doesn't prove that the account exists. A tax ID of only zeros is rejected.

### `PaymentError`

Every problem with the input throws a `PaymentError` with a `code`, a `message` in English and, when one property is to blame, its name in `field`.

| Code | Meaning |
|---|---|
| `REQUIRED` | The value is missing or empty |
| `INVALID` | Wrong type or format |
| `CHECKSUM` | Typo in the IBAN or tax ID |
| `FORBIDDEN_CHARACTER` | A character the standard doesn't allow, such as an emoji or a line break |
| `TOO_LONG` | One value is too long, or all of them together if `field` is not set |
| `EXPIRED` | `expiresAt` is in the past |
| `UNSUPPORTED` | An unknown option, or one that this format doesn't have |
| `INVALID_LINK` | Not a readable NBU payment link |

## Bank support

Tested by scanning format 002 codes on an iPhone with iOS 27.3.1 in December 2026, with the latest versions of the apps:

| App | UTF-8 | Windows-1251 | Payer enters the amount |
|---|---|---|---|
| monobank | works | works | works |
| Privat24 | works | works | works |

Bank apps differ in which formats and options they support, and some ignore locks or expiry dates. Another project has published [notes from tests on real phones](https://github.com/skules777/nbu-qr-code-swift/blob/HEAD/docs/NBU-COMPLIANCE.md). Test your codes with the banks your clients use.

## Limits

The standard allows 420 characters in the purpose, but all the details together have to fit in 356 bytes (475 after encoding). A Cyrillic letter takes 2 bytes in UTF-8. With a recipient name of 28 characters, this leaves room for a purpose of about:

| Text | Characters |
|---|---|
| Cyrillic | 115 |
| Latin | 230 |
| Cyrillic with `encoding: 'windows-1251'` | 255 in format 002, 240 in format 003 |

With `errorCorrection: 'Q'`, the details have to fit in 255 bytes (340 after encoding). `createPaymentLink` doesn't know which level you will use, so a longer link is created without an error, and `createQrPng` or `createQrSvg` then throws `TOO_LONG`.

Texts can contain only characters that exist in Windows-1251. The library changes a text in three ways: it replaces the Ukrainian apostrophe `ʼ` with `’`, removes whitespace at the ends, and applies Unicode normalization (NFC). To get the texts exactly as the payer sees them, for example for the invoice, use `parsePaymentLink(link)`.

## Contributing

Report bugs and bank app problems in [GitHub issues](https://github.com/IlliaVern/nbu-payment-qr/issues). **Don't post real names, IBANs, tax IDs, payment links or QR codes**: a link or code contains all the payment details.

Report security problems privately through [GitHub's vulnerability reporting](https://github.com/IlliaVern/nbu-payment-qr/security/advisories/new), not in a public issue.

To work on the code, you need Node.js 24 or later and pnpm:

```bash
pnpm install
pnpm typecheck
pnpm test
```

[AGENTS.md](https://github.com/IlliaVern/nbu-payment-qr/blob/main/AGENTS.md) describes the structure, the project rules and the details of the NBU standard.

## License

[MIT](LICENSE)

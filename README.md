# Actual Itemizer

Local-first tool that splits multi-category retail orders into properly
categorized Actual Budget split transactions, using a local LLM (via a
LocalAI-compatible endpoint) for category suggestions and a human approval
step before anything is written to Actual.

## Components

- `frontend/` — Next.js app. API route handlers under `app/api/` talk to
  `@actual-app/api` (Node-only, no REST API exists) and call your local LLM
  for category suggestions; the review UI is served at
  `http://127.0.0.1:4000`.
- `extension/` — Manifest V3 browser extension. Extracts item/price data from
  a supported merchant's order page and POSTs it to the frontend.

Full design notes and rationale live in the project plan (see chat history /
`docs/`).

## Supported merchants

- **Amazon** — open an order-details page.
- **Target** — open an invoice page at
  `/orders/<order-id>/invoices/<invoice-id>`. Invoices are reviewed separately
  using the invoice date and an order-and-invoice identifier to match and
  deduplicate each charge. Item totals include discounts, shipping, and tax;
  tax is not added a second time. Check the proposed categories and amounts
  against the invoice and selected transaction before approving. Other
  invoice-level differences remain as an adjustment to review.
- **Target in-store purchases** — open the store order page at
  `/orders/stores/<order-id>`. Receipts list tax and discounts as single
  lines, so both are spread across items in proportion to their price (the
  most expensive item absorbs rounding). This is an approximation: it doesn't
  know which items were taxable or discounted. The receipt shows no year, so
  the most recent past occurrence of the date is used.

## Setup

### 1. Frontend (API + review UI)

```sh
cd frontend
npm install
cp .env.example .env   # fill in ACTUAL_* and LOCALAI_* values, pick a SHARED_SECRET
npm run dev
```

The app binds to `127.0.0.1:4000` only and requires every `/api/*` request to
carry `Authorization: Bearer <SHARED_SECRET>`.

#### Connecting to a remote/HTTPS Actual server

`ACTUAL_SERVER_URL` can point at a remote `https://` server with no extra
config, as long as it has a certificate trusted by Node (e.g. Let's Encrypt).
Two things are separate from that:

- **Self-signed certs**: set `NODE_EXTRA_CA_CERTS=/path/to/cert.pem` (or, only
  if you understand the risk, `NODE_TLS_REJECT_UNAUTHORIZED=0`) as an
  environment variable for the server process — this is a Node/TLS setting,
  not something this app configures.
- **End-to-end encryption**: if the budget file itself has E2E encryption
  enabled, set `ACTUAL_E2E_PASSWORD` in `.env`. This is the file's encryption
  password, not your server login password (`ACTUAL_PASSWORD`) — without it,
  `downloadBudget` will fail to decrypt the file even over a working HTTPS
  connection.

### 2. Browser extension

1. Open your browser's extensions page and enable "load unpacked", pointing at
   the `extension/` folder.
2. Open the extension's options page and set the server URL (e.g.
   `http://127.0.0.1:4000`) and the same `SHARED_SECRET` from `frontend/.env`.

### 3. Usage

1. Open the appropriate order page for a [supported merchant](#supported-merchants).
2. Click the extension icon → "Send order to Actual Itemizer". The extension
   loads the current extractor when sending, even if the order tab was open
   before the extension was reloaded.
3. Open `http://127.0.0.1:4000` in a browser, select the pending order, review
   the proposed category split, link it to the matching uncategorized
   transaction in Actual, edit anything that looks wrong, and approve.

Nothing is written to Actual until you click Approve.

## Notes on scope (v1)

- The extension/backend payload schema is retailer-agnostic so more merchants
  can be added later without backend changes.
- Multi-charge orders (one Amazon order billed across several card charges)
  are not auto-split yet — the review UI currently supports linking to a
  single transaction per order; approving against multiple linked
  transactions is a follow-up.
- DOM selectors may need adjusting if retailers change their pages. The older
  Target order-details selectors remain best-effort; invoice pages are
  recommended.

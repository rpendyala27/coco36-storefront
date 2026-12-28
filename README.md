# coco36-storefront — coco36.com

Vite 6 + React 19 + React Router 7 + Tailwind v4, deployed on Vercel. Every
page address goes through `api/render.ts`. It answers with the right status, the page's
`<head>` and a text version for search engines; after that the site is a single-page app.

## Trust boundary

- The code and `dist/` are **public** and hold public values only, such as the Supabase
  **anon** key and the Razorpay **key id**. `npm run build` runs `scripts/check-bundle-secrets.mjs`,
  which fails if a secret-looking value reaches `dist/`.
- The `/api` functions run on Vercel and read secrets, which never get a `VITE_` name.
- Reads (catalogue, the shopper's own orders, addresses, invoices) go straight
  to Supabase with the anon key; **row-level security** decides what each
  shopper may see.
- Anything that needs trust goes to the admin API (`VITE_API_URL`,
  admin.coco36.com) with the shopper's `Authorization: Bearer <access token>`:
  starting an online payment (`/api/checkout/start`), placing a cash order
  (`/api/orders/create`), returns, and the customer-profile sync. Prices,
  tax and stock are decided there, in one database transaction; nothing the
  browser sends about money is trusted.
- A cash order sends one idempotency key per attempt, so a double-click or a retry
  after a network error never places two orders. An online payment has no order
  until the payment arrives; the same cart again gets the same checkout while its
  stock hold lasts.

## Environment variables (names only)

See `.env.example`.

| Name | Purpose |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Supabase project + public anon key |
| `VITE_API_URL` | admin API base, `https://admin.coco36.com` |
| `VITE_RAZORPAY_KEY_ID` | Razorpay public key id |
| `VITE_GA_ID` | Google Analytics 4 measurement id. Unset uses `G-H2E318VXJX`. Empty omits GA |
| `VITE_GA_MEASUREMENT_ID` | Previous name for the measurement id. Used only when `VITE_GA_ID` is unset |
| `VITE_GA_DEV` | Set to `true` to load gtag.js from `npm run dev`. Off by default |
| `VITE_SENTRY_DSN` | public browser DSN only. Omit and the browser sends nothing |
| `SENTRY_DSN` | server DSN. Omit and `/api` sends nothing |
| `SENTRY_AUTH_TOKEN` | build-time source map upload. Never a `VITE_` name |
| `SENTRY_ORG`, `SENTRY_PROJECT` | `coco36` and `coco36-storefront` |
| `SENTRY_TEST_SECRET` | server-only. Unset, the test route is 404 |
| `SUPABASE_SERVICE_ROLE_KEY` | server-only. Back-in-stock sign-ups, `/api/account/*`, claim badges, dispatch days, and hidden products' redirects |
| `INDEXNOW_KEY` | server-only. IndexNow key file and pings. Unset, no pings |
| `INDEXNOW_SUBMIT_SECRET` | server-only, optional. Bearer that `/api/indexnow-submit` also accepts |
| `RESTOCK_EMAIL_ENABLED` | server-only. Back-in-stock mail goes out only when it is exactly `true` |
| `RESEND_API_KEY` | server-only. Sends the back-in-stock mail |
| `RESTOCK_EMAIL_FROM` | server-only, optional. Another From address for that mail |
| `NOTIFY_EXPORT_SECRET` | server-only. Bearer for `/api/notify-export` and `/api/restock-alerts` |
| `NOTIFY_ADMIN_EMAILS` | server-only, optional. Signed-in emails that may use those two routes |

`VERCEL_GIT_COMMIT_SHA` and `VERCEL_ENV` are set by Vercel. They become the
Sentry release and environment. Do not copy them into `VITE_` names.

The server-rendered head has only an inline consent-default stub. `gtag.js`
loads after the visitor chooses Allow analytics.

Vercel Web Analytics (`@vercel/analytics`) runs in production builds only. It
is cookieless and does not use an environment variable.

## Sentry check

After the env vars above are set on Production and Preview, confirm one
server event and one browser event. Neither URL works for anyone who does
not know `SENTRY_TEST_SECRET`. A wrong value, or an unset secret, is a 404
and the page does not change.

Server: `curl -D - -H "X-Sentry-Test: $SENTRY_TEST_SECRET" https://coco36.com/api/sentry-test`
The function throws, flushes Sentry, and the platform answers 500. The issue
title is `Sentry server test`.

Browser: open `https://coco36.com/?sentry_test=$SENTRY_TEST_SECRET`. The
query is removed before analytics or Sentry can read it. The page asks
`/api/sentry-test?probe=browser` with the same header. Only a 204 arms a
render error, which the top-level error boundary reports and replaces with
the existing “Something went wrong” fallback. The issue title is
`Sentry browser test`. Check a preview or production build; React's
development mode can report that render error twice.

## Run

```bash
npm ci
cp .env.example .env.local   # fill in values
npm run dev                  # http://localhost:3000
```

## Test

| Command | What |
|---|---|
| `npm test` | unit tests (Supabase and fetch mocked) |
| `npm run lint` | TypeScript |
| `npm run build` | production build + bundle secret check |

End-to-end tests for checkout, payments, returns and password reset live in
the admin repo (`coco36-next`, `npm run test:e2e`) and drive this storefront's
production build against a local Supabase stack.

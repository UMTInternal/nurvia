# Nurvia end-to-end tests (Playwright)

Real browsers drive the admin and vendor panels; the Flutter customer app is played over the HTTP API.
Everything runs against a throwaway in-memory MongoDB, never the real one.

## Run

```
cd e2e
npm install                      # first time
npx playwright install chromium  # first time
npx playwright test                              # everything
npx playwright test --project=admin              # tests/admin
npx playwright test --project=vendor             # tests/vendor
npx playwright test --project=flows              # tests/flows (API flows, no baseURL)
npx playwright test tests/smoke.spec.js          # smoke
npx playwright show-report
```

Playwright starts three servers itself and stops them afterwards (so free these ports first):

| Port | What |
| --- | --- |
| 4300 | API (`server.mjs`): MongoMemoryServer + demo seed + realistic seed. Health: `/health` |
| 5380 | admin panel (Vite, `VITE_API_PORT=4300`) |
| 5381 | vendor panel (Vite) |

The first start downloads MongoDB (about 780 MB) if it is not cached. Tests run with one worker because they
share one database, and the seed is rebuilt on every run. The server sets `OTP_FIXED_CODE=123456`, no OTP
resend cooldown, and `RATE_LIMIT_DISABLED=true` (a dev-only switch, ignored in production).

## Accounts (`fixtures/accounts.js`)

- Admin: `admin@nurvia.local` / `nurvia-dev-password`
- Staff: `ops@nurvia.local` / `nurvia-ops-pass` (orders.read, support.manage); `finance@nurvia.local` / `nurvia-finance-pass` (finance.manage, payments.read)
- Customers: phones `9800000001`-`9800000036` (1-30 Bengaluru, 31-36 Indore); OTP is always `123456`
- Vendors: `9700000001`-`9700000017`: 1-5 vets (5 is in Indore), 6-9 groomers (9 is in Indore), 10-11 boarding, 12 trainer, 13-15 approved shops (15 is in Indore), 16 shop with a seller application in review, 17 groomer awaiting approval
- Helpers: `apiLogin`, `apiPasswordLogin`, `authedContext`, `loginAdmin`, `loginVendor`

## Seed

`backend/scripts/seed-realistic.js` (on top of `demo-data.js`; `npm run seed:realistic` in `backend` loads both into an
empty database). It prints the count per collection at the end; the realistic seed adds: 81 users (36 customers,
17 vendor owners, 26 team members, 2 staff), 60 pets with 205 health records and 83 reminders, 17 vendors with 52
services and 26 staff, 80 bookings, 26 reviews, 36 products, 4 coupons, 40 shop orders, 4 returns, 10 product
reviews, 1 delivery partner with 2 assignments, 38 loyalty entries and 3 referrals, 5 support tickets, 4 reports,
5 adoption listings with 4 applications, 10 posts with 16 comments, 2 announcements and 14 NFC tags. The demo seed
adds the remaining rows (its users are `98450000xx`, vendors such as Happy Paws Veterinary Clinic).

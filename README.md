# VyaparFlow

[![Tests](https://github.com/shailesh2229/vyaparflow/actions/workflows/ci.yml/badge.svg)](https://github.com/shailesh2229/vyaparflow/actions/workflows/ci.yml)

**[Open the live demo](https://vyaparflow-plum.vercel.app)**. No sign-up: press **Try Live Demo** and pick a role.

Billing, stock, customer khata, purchases, expenses and reports for Indian shops. Each business's data is kept separate, and each person sees only what their role allows.

[![A sale being saved with part of it on the customer's khata](apps/web/public/walkthrough/poster.jpg)](apps/web/public/walkthrough/walkthrough.mp4)

## Run it

Needs Node 22 or newer. Nothing else: Postgres is installed by npm and runs from `.data/`.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The first start fills in two sample businesses. [Watch it in 40 seconds](apps/web/public/walkthrough/walkthrough.mp4), or press **Try Live Demo** and pick Owner, Manager, Accountant or Staff to go straight in, or create your own account. Emails the app would send appear at http://localhost:3000/dev/mail.

| Command | What it does |
| --- | --- |
| `npm run dev` | Database, API on 4000 and web app on 3000 |
| `npm run db:reset` | Deletes the local database and refills the samples (stop `dev` first) |
| `npm test` | Money rules, then the API against a real throwaway Postgres |
| `npm run test:e2e` | Builds a separate copy on ports 3187 and 4187 and drives it in Chromium, on a computer and a phone. First time: `npx playwright install chromium` |
| `npm run db:backup` | Saves everything to `.data/backups/` |
| `npm run db:restore -- <file>` | Replaces the database with a backup, after saving what was there |
| `npm run typecheck` | TypeScript across all packages |
| `npm run build` | Production build of the web app |
| `npm run check:languages` | Finds screen text without a Hindi or Gujarati translation |
| `npm run check:live -- <address>` | Checks a deployed copy: HTTPS, database, sign-in, cookies, demo |
| `npm run operator -- <email>` | Lets that person open `/admin`; add `--remove` to undo |

Settings are optional locally; see `.env.example`.

With Docker instead: `docker compose up --build`.

## How it is laid out

- `apps/web`: Next.js, Tailwind, TanStack Query. Animated pieces in `components/reactbits` come from [React Bits](https://reactbits.dev).
- `apps/api`: Express, Drizzle, Postgres, Socket.IO. One file per area in `src/modules`. Interactive API reference (Swagger) at http://localhost:3000/api/v1/docs.
- `packages/shared`: money arithmetic, roles, plan limits and validation, used by both sides.
- `e2e`: Playwright tests, including WCAG AA checks of every main page in light and dark.
- `scripts/walkthrough`: films the homepage video from the real app (macOS).
- `.github/workflows/ci.yml`: types, unit tests, API tests on Postgres, browser tests, and a check that the Docker images start.

Read further: [architecture](docs/ARCHITECTURE.md), [case study](docs/CASE_STUDY.md), [deployment](docs/DEPLOYMENT.md).

## Rules the code keeps

- Money is whole paise. Quantities go to three decimals. The browser and server share one bill calculation.
- Stock never changes without a row in the stock ledger, and never goes below zero, even with two counters selling at once.
- Finished bills are not edited. They are cancelled or returned, and both leave a record.
- Every query is limited to one business. Another business's records answer "not found".
- Cost and profit are removed on the server for staff, not hidden in the browser.
- Repeating a request, after a double tap or a dropped connection, does not bill twice.
- Sample accounts are open to anyone, so they are walled off: they can't see or join a real business, email anyone, change the shared logins or team, or take a backup. The sample operator sees the sample shops only.
- `apps/api/tests/roles.test.ts` holds the access policy written out by hand and tries every role on every route. Changing a permission means changing it there too.

## Languages, themes and the installed app

- English is the source text, and its own key. Hindi and Gujarati are in `apps/web/src/lib/lang`. They cover the signed-in app; the public pages, PDFs, emails and messages from the server are in English. Have a native speaker read them before customers do.
- The phone app is this web app, installed from the browser. It opens a "No connection" page when offline. It never stores a shop's records, and it can't make bills offline.

## Before real use

- Plan payments: add Razorpay **test** keys to `.env` to use their checkout. Without them a practice payment page stands in. Live keys are refused on purpose.
- Follow [the deployment guide](docs/DEPLOYMENT.md). It lists every setting and how to check each part once it is live.
- Public demo: everyone shares the same sample shops, and they are rebuilt each night. Real shops are never touched.
- Keep the project out of a folder that iCloud or OneDrive syncs. The local database lives in `.data/`, and syncing a running database can damage it.
- Copy the nightly backups to another machine. A backup beside the database is lost with it.
- Have the privacy and terms pages read by a lawyer, and the bill format checked against your GST rules by an accountant.

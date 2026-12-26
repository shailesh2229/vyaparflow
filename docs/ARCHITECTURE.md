# Architecture

One web app, one API, one Postgres database. The rules that protect money and stock live in the API and the database, never only in the browser.

```mermaid
flowchart TD
  B["Browser or installed phone app<br/>Next.js, React, Tailwind"]
  W["Web server<br/>Next.js"]
  A["API<br/>Express, zod, Drizzle"]
  J["Worker, inside the API process<br/>mail, alerts, backups, demo cleanup"]
  P[("Postgres")]
  M["Mail provider"]
  R["Razorpay, test keys only"]
  B -- "HTTPS, session cookie" --> W
  W -- "/api/v1 passed on" --> A
  B -. "Socket.IO: what changed" .- A
  A -- "SQL in transactions" --> P
  J --> P
  J --> M
  A --> R
```

## Where things are

| Path | What it holds |
| --- | --- |
| `apps/web/src/app/app` | The signed-in screens |
| `apps/web/src/app/(site)` | Contact, privacy, terms, architecture and case study pages |
| `apps/api/src/modules` | One file per area: sales, products, stock, purchases, reports and so on |
| `apps/api/src/db/schema.ts` | Every table, constraint and index |
| `apps/api/src/jobs.ts` | The queue and the hourly sweep |
| `packages/shared` | Money arithmetic, roles, plan limits and input schemas, used by both sides |

## How a sale is saved

```mermaid
sequenceDiagram
  participant S as Counter screen
  participant A as API
  participant D as Postgres
  S->>A: Bill, with a key made for this bill
  A->>D: Begin, look up the key
  alt Key already used
    A-->>S: The first bill again
  else New key
    A->>D: Lock the products, always in the same order
    A->>A: Work out the bill in whole paise
    A->>D: Bill, payment, khata, stock ledger, audit log
    A->>D: Commit
    A-->>S: The saved bill
    A--)S: Live update to other open screens
  end
```

If anything fails before the commit, nothing is kept.

## The rules and where they are enforced

| Rule | Enforced by |
| --- | --- |
| One shop never sees another's records | The shop id in every query, and foreign keys on shop id plus record id |
| Stock never goes below zero | A row lock in the sale, and a check constraint |
| A repeated request doesn't bill twice | The request key, unique per shop |
| Staff can't see cost or profit | Fields removed on the server before the reply |
| Permissions match the policy | `apps/api/tests/roles.test.ts` tries every role on every route |
| Finished bills don't change | No edit route: only cancel and return, which leave records |

## Background work

Jobs sit in a Postgres table, written in the same transaction as the change that caused them, so mail goes out only if the change was saved. A job that fails is retried with longer waits, five times at most.

Each part of the sweep fails on its own, so a mail problem can't stop the backup. On a public demo the sweep also rebuilds the sample shops at night: new ones first, then the old ones are removed. A shop with even one real member is never touched.

## API reference

`/api/v1/docs` on any running copy. It is built from the same schemas that check each request.

# Deployment

VyaparFlow has not been deployed yet. This is the order to do it in, and how to tell that each part works.

## What it needs

- A host that keeps the API running all the time. It holds live connections, sends queued mail and runs the nightly work, so a host that only runs code per request can serve the web app but not the API.
- Postgres 17, or the one in `compose.yaml`.
- HTTPS. In production the session cookie is only sent over HTTPS, so signing in fails without it.
- Two public addresses: one for the web app, and one for the API's live updates (or one address with `/socket.io` sent to the API).

## Settings

| Setting | Needed | What it does |
| --- | --- | --- |
| `NODE_ENV=production` | Yes | Secure cookies, no mail viewer |
| `DATABASE_URL` | Yes | The production database |
| `WEB_ORIGIN` | Yes | The web app's exact address, such as `https://shop.yourdomain.com`. Requests from other sites are refused, and links in emails use it |
| `BILLING_WEBHOOK_SECRET` | Yes | At least 16 random characters. `openssl rand -hex 32` makes one |
| `RESEND_API_KEY`, `MAIL_FROM` | Yes | Password recovery, email confirmation and staff invitations. Without them no mail is sent |
| `BACKUP_DIR` | Yes, unless the database host takes backups | A folder that survives a restart |
| `ERROR_WEBHOOK_URL` | Recommended | A Slack or Discord incoming webhook for errors |
| `DEMO_MODE=true` | For a public demo | One-tap sample sign-in. Off in production otherwise |
| `DEMO_RESET` | No | `daily` or `off`. A public demo is rebuilt every night unless this is `off` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | No | Test keys only. Live keys are refused |

These are fixed when the **web app is built**, so changing one needs a new build:

| Setting | What it does |
| --- | --- |
| `API_URL` | Where the web server reaches the API |
| `NEXT_PUBLIC_SOCKET_URL` | Where browsers open live updates |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Shown on the contact, privacy and terms pages. Until it is set, those pages say there is no address yet |
| `NEXT_PUBLIC_GITHUB_URL`, `NEXT_PUBLIC_PORTFOLIO_URL` | Footer links. Left out until set |

## Steps

1. Create the database, then create the tables: `npm run migrate -w @vyapar/api`.
2. Start the API: `npm start -w @vyapar/api`.
3. Build the web app with the build settings above, then start it: `npm run build`, then `npm start -w @vyapar/web`.
4. Put HTTPS in front of both.
5. Run the check: `npm run check:live -- https://shop.yourdomain.com`.

With Docker, `compose.yaml` does steps 1 to 3. Set `NODE_ENV=production`, `WEB_ORIGIN`, `POSTGRES_PASSWORD` and `BILLING_WEBHOOK_SECRET` first, and put HTTPS in front. The images have not been tried yet, because Docker wasn't available where this was built.

## Check each part

| Part | How to check |
| --- | --- |
| HTTPS, database, headers, demo | `npm run check:live -- <address>` |
| Accounts | Create one, sign out, sign in |
| Password recovery | Use "Forgot password" with your own address. The mail should arrive, the link should work once, and other devices should be signed out |
| Backups | A file appears in `BACKUP_DIR` within an hour of the first start. Copy them to another machine, and restore one into a spare database before you rely on them |
| Errors | Stop the database for a moment. A message should reach the webhook channel |
| Payments | Without Razorpay keys the plan page is labelled as practice and takes no money |
| Demo cleanup | Add a product in the demo. It should be gone the next morning |

## Uploaded files

There are none. Product lists are read from a CSV file and saved as rows, and PDFs are made when asked for. Apart from backups, nothing on the API's disk needs to survive a restart.

## Behind a proxy

The API trusts forwarded addresses from private networks only. If your proxy reaches it from a public address, every visitor looks the same to the sign-in limits. Change `trust proxy` in `apps/api/src/app.ts` to your proxy's address.

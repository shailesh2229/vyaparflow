# Case study

The published version is the `/case-study` page. This one adds where to look in the code.

## The problem

A small shop sells on credit, buys from a few suppliers and hands the counter to someone else for part of the day. The bill, the stock, the khata and the day's profit describe the same sale, but usually live in four places. The aim was one entry at the counter that keeps all four right.

## Two counters, one packet left

Checking stock and then reducing it leaves a gap in which a second counter can do the same. Each sale locks the product rows it needs, always in the same order, then checks, writes and commits. The database also refuses a stock below zero.

Code: `apps/api/src/modules/invoices.ts` and `stock.ts`. Tests: `apps/api/tests/sales.test.ts`, and `e2e/safety.spec.ts` with two real screens.

## The answer that never arrived

On a weak connection a bill can be saved while the reply is lost. The shopkeeper presses again and there are two bills. A key sent with each request makes the second press return the first bill. A changed bill gets a new key.

Tests: `e2e/safety.spec.ts` drops the reply after the server has saved the bill.

## Average cost and honest profit

Prices from suppliers move. Profit uses the weighted average cost on the day of sale and stores it with the bill, so a later delivery never rewrites an earlier month. A return gives back its exact share of price, tax and cost.

## Opening the demo faster

The API answered in milliseconds, yet the sample shop felt slow on a phone, because each question waited for the one before it.

| | Before | After |
| --- | --- | --- |
| Requests that wait for one another, from the tap to the figures | 5 | 3 |
| Figures on screen, simulated mid-range phone on 4G | 1.76 s | 1.27 s |
| Figures on screen, on a laptop | 0.48 s | 0.31 s |

The sign-in now returns the shop's id, so who you are, which shop and its figures are asked for together. Database connections also stay open between visitors, and the outline of the dashboard shows while it loads.

Both were read from a production build on the same machine. The phone has 150 ms added to every trip and a processor slowed four times. A real server adds its own distance, so measure again there.

## What was left out

- **Bills with no connection.** Two offline counters can both sell the last packet, and there is no honest way to settle that later.
- **Filing GST returns.** The app does the arithmetic and says so.
- **Live card payments.** Plan payments accept Razorpay test keys only.

## What has not been verified

- A deployment on a real server. The Docker images are built and started by GitHub Actions on every push, with sample data only.
- A real Razorpay test payment, which needs keys.
- The Hindi and Gujarati wording, by a native speaker.
- The privacy and terms pages, by a lawyer.

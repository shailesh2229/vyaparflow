import { eq } from "drizzle-orm";
import { db, pool, t } from "./client.ts";

/** Lets one person who already has an account open /admin. Run it on the server; there is deliberately no page for it. */
const [email, flag] = process.argv.slice(2), on = flag !== "--remove";
if (!email) { console.error("Usage: npm run operator -- you@example.com [--remove]"); process.exit(1); }
const [u] = await db.select().from(t.users).where(eq(t.users.email, email.trim().toLowerCase()));
if (!u) { console.error(`Nobody has an account with ${email}. Create it on the website first.`); process.exitCode = 1; }
else if (u.isDemo) { console.error("Sample accounts are open to anyone, so they can't run the platform."); process.exitCode = 1; }
else {
  await db.update(t.users).set({ isPlatformAdmin: on }).where(eq(t.users.id, u.id));
  console.log(on ? `${u.email} can now open /admin.` : `${u.email} can no longer open /admin.`);
}
await pool.end();

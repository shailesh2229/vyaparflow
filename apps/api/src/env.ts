import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const file = fileURLToPath(new URL("../../../.env", import.meta.url));
if (process.env.NODE_ENV !== "test" && existsSync(file)) process.loadEnvFile(file);

const parsed = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().default("postgres://vyapar:vyapar@localhost:5433/vyapar"),
  API_PORT: z.coerce.number().default(4000),
  WEB_ORIGIN: z.string().default("http://localhost:3000"),
  DEMO_MODE: z.enum(["true", "false"]).optional(),
  /** Whether the sample shops are replaced each night. On by default for a public demo, off for local work so nothing you typed disappears. */
  DEMO_RESET: z.enum(["daily", "off"]).optional(),
  /** Where to announce errors: a Slack, Discord or similar incoming webhook. */
  ERROR_WEBHOOK_URL: z.url().optional(),
  /** For a host that sleeps when nobody visits: its scheduler calls /tasks/nightly with this. */
  CRON_SECRET: z.string().min(16).optional(),
  BILLING_WEBHOOK_SECRET: z.string().min(16).optional(),
  RAZORPAY_KEY_ID: z.string().startsWith("rzp_test_", "Only Razorpay test keys are accepted (they start with rzp_test_)").optional(),
  RAZORPAY_KEY_SECRET: z.string().min(8).optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(8).optional(),
  RAZORPAY_API_URL: z.string().default("https://api.razorpay.com"),
  BACKUP_DIR: z.string().default(fileURLToPath(new URL("../../../.data/backups", import.meta.url))),
  /** Set to "off" where something else, such as a managed database, already takes backups. */
  AUTO_BACKUP: z.enum(["on", "off"]).default("on"),
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default("VyaparFlow <onboarding@resend.dev>"),
}).parse(process.env);

const production = parsed.NODE_ENV === "production";
if (production && !parsed.BILLING_WEBHOOK_SECRET && !parsed.RAZORPAY_WEBHOOK_SECRET) throw new Error("BILLING_WEBHOOK_SECRET is required in production");

const demo = parsed.DEMO_MODE ? parsed.DEMO_MODE === "true" : !production;
export const env = {
  ...parsed, production,
  /** One-tap demo sign-in. On for local work, opt-in for a public demo. */
  demo, demoReset: demo && (parsed.DEMO_RESET ? parsed.DEMO_RESET === "daily" : production),
  /** Local-only helpers: the mail viewer and the simulated payment page. */
  devTools: !production,
  webhookSecret: parsed.RAZORPAY_WEBHOOK_SECRET ?? parsed.BILLING_WEBHOOK_SECRET ?? "local-development-webhook-secret",
};

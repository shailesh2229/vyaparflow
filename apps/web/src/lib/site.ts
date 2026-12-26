/** Settings for the public pages. Anything missing or made up counts as not set, and the pages then leave it out instead of showing something that doesn't work. */
const web = (v?: string) => (v && /^https:\/\/[^\s"<>]+\.[^\s"<>]+$/.test(v) ? v : null);
const mail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "";
export const SUPPORT_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s.]+$/.test(mail) && !/\.(example|test|invalid|localhost)$|@example\./.test(mail) ? mail : null;
export const GITHUB_URL = web(process.env.NEXT_PUBLIC_GITHUB_URL), PORTFOLIO_URL = web(process.env.NEXT_PUBLIC_PORTFOLIO_URL);
export const LEGAL_UPDATED = "26 December 2026";

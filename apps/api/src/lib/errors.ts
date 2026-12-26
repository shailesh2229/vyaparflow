export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public fields?: Record<string, string>) { super(message); }
}
export const notFound = (what = "That") => new AppError(404, "not_found", `${what} was not found.`);
export const conflict = (message: string, code = "conflict", fields?: Record<string, string>) => new AppError(409, code, message, fields);
export const invalid = (message: string, fields?: Record<string, string>) => new AppError(422, "invalid", message, fields);
export const forbidden = (message = "Your role doesn't allow this.") => new AppError(403, "forbidden", message);
/** Sample accounts are open to anyone on a public demo, so nothing they do may reach a real person or a real business. */
export function notInDemo(user: { isDemo: boolean }, message: string) { if (user.isDemo) throw new AppError(403, "demo", message); }

/** Name of the violated constraint, looking through Drizzle's wrapper. */
export function violated(e: unknown): string | null {
  for (let x = e as any; x; x = x.cause) if (x.constraint) return String(x.constraint);
  return null;
}

/** Neighbouring entries that say the same thing become one, with a count. The newest is kept, and nothing is dropped from the log itself. */
export function groupRepeats<T>(list: T[], same: (x: T) => string): (T & { times: number })[] {
  const out: (T & { times: number })[] = [];
  for (const x of list) { const last = out.at(-1); if (last && same(last) === same(x)) last.times++; else out.push({ ...x, times: 1 }); }
  return out;
}

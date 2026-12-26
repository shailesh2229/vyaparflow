/**
 * Expected daily values for the next `horizon` days. `history` is one number per day, oldest first, ending yesterday.
 *
 * Two ideas a shopkeeper would recognise: recent weeks count for more (weight halves every 14 days),
 * and a Sunday is compared with other Sundays. Weekday patterns are pulled towards average when there are few weeks to go on.
 */
export function forecastDaily(history: number[], horizon: number): number[] {
  const n = history.length;
  if (!n) return Array<number>(horizon).fill(0);
  let sum = 0, weight = 0;
  history.forEach((v, i) => { const w = 0.5 ** ((n - 1 - i) / 14); sum += v * w; weight += w; });
  const level = sum / weight, recent = history.slice(-56), mean = recent.reduce((a, b) => a + b, 0) / recent.length;
  /** Days back from the coming day, in whole weeks, give the same weekday. */
  const factor = (ahead: number) => {
    if (recent.length < 14 || mean <= 0) return 1;
    const same = recent.filter((_, i) => (recent.length - i + ahead) % 7 === 0);
    return (same.reduce((a, b) => a + b, 0) + 2 * mean) / ((same.length + 2) * mean);
  };
  return Array.from({ length: horizon }, (_, d) => Math.round(level * factor(d) * 1000) / 1000);
}

import { appendFileSync } from 'node:fs';

/** The performance budgets run only when asked: they load the machine, and they report instead of failing (ADR-040). */
export const PERFORMANCE_ON = process.env.INNBOARD_PERF === '1';

export function budgetLine(what: string, tookMs: number, budgetMs: number): string {
  const verdict = tookMs < budgetMs ? 'OK' : 'OVER';
  return `${what} ${seconds(tookMs)}, budget ${seconds(budgetMs)}: ${verdict}`;
}
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

/** Prints the line, and adds it to `INNBOARD_PERF_REPORT` when set: the quiet scripts keep stdout in a log. */
export function reportBudget(what: string, tookMs: number, budgetMs: number): void {
  const line = budgetLine(what, tookMs, budgetMs);
  // eslint-disable-next-line no-console -- the report is the output
  console.info(line);
  if (process.env.INNBOARD_PERF_REPORT)
    appendFileSync(process.env.INNBOARD_PERF_REPORT, `${line}\n`);
}

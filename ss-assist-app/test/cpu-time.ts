import { cpuUsage } from "node:process";

/**
 * Starts a measure of processor time, and gives a function that returns the milliseconds that this test process used since
 * then. A test with a time limit uses it in place of the clock: a busy machine makes the clock run on while the test waits
 * for its turn, and processor time stays almost the same. The limits protect against slow code, not against a busy machine.
 */
export function cpuTimer(): () => number {
  const start = cpuUsage();
  return () => {
    const { user, system } = cpuUsage(start);
    return (user + system) / 1000;
  };
}

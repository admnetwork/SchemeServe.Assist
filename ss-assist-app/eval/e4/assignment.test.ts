import { describe, expect, it } from "vitest";
import { bestAssignment } from "./assignment";

const worth = (weights: (number | null)[][], columns: (number | null)[]) => columns.reduce<number>((sum, column, row) => sum + (column === null ? 0 : weights[row]![column]!), 0);

// The best total of each possible assignment.
function bestTotal(weights: (number | null)[][], row = 0, used: number[] = []): number {
  if (row === weights.length) return 0;
  const with_ = weights[row]!.flatMap((weight, column) => (weight === null || used.includes(column) ? [] : [weight + bestTotal(weights, row + 1, [...used, column])]));
  return Math.max(bestTotal(weights, row + 1, used), ...with_);
}

describe("bestAssignment", () => {
  it("takes the best total, not the best first pair", () => {
    expect(bestAssignment([[10, 9], [9, null]])).toEqual([1, 0]);
  });

  it("leaves a row with no possible column, and takes no column two times", () => {
    expect(bestAssignment([[null, null], [1, null], [2, null]])).toEqual([null, null, 0]);
    expect(bestAssignment([[], []])).toEqual([null, null]);
    expect(bestAssignment([])).toEqual([]);
  });

  it("agrees with a try of each assignment", () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let round = 0; round < 200; round += 1) {
      const rows = 1 + Math.floor(random() * 4);
      const columns = 1 + Math.floor(random() * 4);
      const weights = Array.from({ length: rows }, () => Array.from({ length: columns }, () => (random() < 0.3 ? null : 1 + Math.floor(random() * 9))));
      const result = bestAssignment(weights);
      const taken = result.filter((column) => column !== null);
      expect(new Set(taken).size).toBe(taken.length);
      expect(worth(weights, result)).toBe(bestTotal(weights));
    }
  });
});

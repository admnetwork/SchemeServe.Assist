import { describe, expect, it } from "vitest";
import { seededRandom, type Scenario } from "./scenario";
import { makeScenario } from "../../../test/synthetic";

describe("seededRandom", () => {
  it("repeats its numbers for the same seed, and gives other numbers for another seed", () => {
    const take = (seed: string) => {
      const next = seededRandom(seed);
      return Array.from({ length: 20 }, () => next());
    };
    expect(take("one")).toEqual(take("one"));
    expect(take("one")).not.toEqual(take("two"));
    for (const value of take("one")) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});

describe("Scenario", () => {
  it("is plain JSON data", () => {
    const scenario: Scenario = makeScenario({ outcome: { kind: "rule", ruleId: 7 }, fixed: { A: "1" }, rows: { T: 2 } });
    expect(JSON.parse(JSON.stringify(scenario))).toEqual(scenario);
  });
});

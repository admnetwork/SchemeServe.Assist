import type { Scenario } from "../src/domain/synthetic/scenario";

// A scenario of made-up data. A test states only the fields that it needs.
export function makeScenario(fields: Partial<Scenario> = {}): Scenario {
  return {
    name: "Clean: a small shop",
    purpose: "A quote that no rule refers.",
    schemeId: 101,
    environment: "dev",
    questionSetId: 5,
    quoteType: "FirstPremium",
    outcome: { kind: "clean" },
    instructions: "",
    seed: "seed-1",
    today: "2026-12-24",
    ...fields,
  };
}

import type { Proposal, Step } from "../src/domain/proposal";

// Test builders. Each returns a valid object. An override replaces a whole top-level field.

export function makeStep(overrides: Partial<Step> = {}): Step {
  return {
    n: 1,
    operation: "update",
    target: "rule 101",
    destination: { environment: "dev", base: "https://api.dev.schemeserve.com", accountId: "1" },
    before: { priority: 1 },
    after: { priority: 2 },
    checks: [],
    included: true,
    ...overrides,
  };
}

export function makeProposal(overrides: Partial<Proposal> = {}): Proposal {
  return {
    id: "p1",
    title: "Echo",
    environment: "dev",
    accountId: "1",
    context: {
      sources: [
        {
          id: "s1",
          name: "Signed-in user",
          environment: "dev",
          path: "/users/self",
          readAt: "2026-11-25T10:00:00Z",
          size: { fields: 4 },
        },
      ],
      notRead: [],
    },
    action: {
      method: { kind: "model", model: "@cf/zai-org/glm-5.3", task: "echo", durationMs: 120 },
      coverage: [],
      evidence: [{ state: "mapped", quote: "Hello" }],
      questions: [],
      issues: [],
    },
    change: { steps: [] },
    result: null,
    ...overrides,
  };
}

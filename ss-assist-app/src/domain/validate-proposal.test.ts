import { describe, expect, it } from "vitest";
import { makeProposal, makeStep } from "../../test/make-proposal";
import type { Issue, Proposal, Step } from "./proposal";
import { validateProposal } from "./validate-proposal";

function withSteps(steps: Proposal["change"]["steps"], overrides: Partial<Proposal> = {}): Proposal {
  return makeProposal({ change: { steps }, ...overrides });
}

function ids(issues: Issue[]): string[] {
  return issues.map((issue) => issue.id);
}

describe("validateProposal", () => {
  it("returns no issue for a valid proposal without steps", () => {
    expect(validateProposal(makeProposal())).toEqual([]);
  });

  it("returns no issue for a valid proposal with steps", () => {
    const p = withSteps([
      makeStep({ n: 1, operation: "create", before: null }),
      makeStep({ n: 2, operation: "update" }),
      makeStep({ n: 3, operation: "delete", after: null }),
    ]);
    expect(validateProposal(p)).toEqual([]);
  });

  it("returns only blocking issues", () => {
    const p = withSteps([makeStep({ destination: { environment: "beta", base: "https://api.beta.schemeserve.com", accountId: "1" } })]);
    const issues = validateProposal(p);
    expect(issues.length).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(issue.blocking).toBe(true);
      expect(issue.title).not.toBe("");
      expect(issue.reason).not.toBe("");
    }
  });

  describe("destination", () => {
    it("reports a step whose destination environment differs from the proposal", () => {
      const p = withSteps([
        makeStep({ n: 1 }),
        makeStep({ n: 2, destination: { environment: "beta", base: "https://api.beta.schemeserve.com", accountId: "1" } }),
      ]);
      expect(ids(validateProposal(p))).toEqual(["validate:destination:2"]);
    });

    it("reports a step whose destination base is not the base of the proposal environment", () => {
      const p = withSteps([makeStep({ destination: { environment: "dev", base: "https://api.beta.schemeserve.com", accountId: "1" } })]);
      expect(ids(validateProposal(p))).toEqual(["validate:destination:1"]);
    });
  });

  describe("live", () => {
    it("reports a proposal on live that has steps", () => {
      const live = { environment: "live", base: "https://api.schemeserve.com", accountId: "1" } as const;
      const p = withSteps([makeStep({ destination: live })], { environment: "live" });
      expect(ids(validateProposal(p))).toEqual(["validate:live-steps"]);
    });

    it("accepts a proposal on live without steps", () => {
      expect(validateProposal(makeProposal({ environment: "live" }))).toEqual([]);
    });
  });

  describe("before", () => {
    it.each(["update", "delete"] as const)("reports a %s step without before", (operation) => {
      const p = withSteps([makeStep({ operation, before: null })]);
      expect(ids(validateProposal(p))).toEqual(["validate:before:1"]);
    });

    it.each(["update", "delete"] as const)("reports a %s step with an empty before", (operation) => {
      const p = withSteps([makeStep({ operation, before: {} })]);
      expect(ids(validateProposal(p))).toEqual(["validate:before:1"]);
    });

    it("reports an update step without the before key", () => {
      const { before: _omit, ...rest } = makeStep();
      const p = withSteps([rest as Step]);
      expect(ids(validateProposal(p))).toEqual(["validate:before:1"]);
    });

    it("accepts a create step without before", () => {
      const p = withSteps([makeStep({ operation: "create", before: null })]);
      expect(validateProposal(p)).toEqual([]);
    });
  });

  describe("account", () => {
    it("reports a step whose destination account differs from the proposal", () => {
      const p = withSteps([makeStep({ destination: { environment: "dev", base: "https://api.dev.schemeserve.com", accountId: "2" } })]);
      expect(ids(validateProposal(p))).toEqual(["validate:account:1"]);
    });
  });

  describe("values outside the contract", () => {
    it("reports an unknown environment and does not throw", () => {
      const p = makeProposal({ environment: "qa" as Proposal["environment"] });
      expect(ids(validateProposal(p))).toEqual(["validate:environment"]);
    });

    it("reports an unknown environment on a proposal with steps and does not throw", () => {
      const env = "qa" as Proposal["environment"];
      const p = withSteps([makeStep({ destination: { environment: env, base: "https://api.qa.schemeserve.com", accountId: "1" } })], { environment: env });
      expect(() => validateProposal(p)).not.toThrow();
      expect(ids(validateProposal(p))).toContain("validate:environment");
      expect(ids(validateProposal(p))).toContain("validate:destination:1");
    });

    it("reports an unknown operation", () => {
      const p = withSteps([makeStep({ operation: "replace" as Step["operation"], before: null })]);
      expect(ids(validateProposal(p))).toEqual(["validate:operation:1"]);
    });
  });

  describe("shape", () => {
    const malformed: [string, unknown][] = [
      ["null", null],
      ["an empty object", {}],
      ["a proposal without change", { ...makeProposal(), change: undefined }],
      ["a proposal whose steps is not an array", { ...makeProposal(), change: { steps: {} } }],
      ["a proposal without action", { ...makeProposal(), action: undefined }],
      ["a proposal without context", { ...makeProposal(), context: undefined }],
      ["a step without destination", makeProposal({ change: { steps: [{ ...makeStep(), destination: undefined } as unknown as Step] } })],
      ["a null step", makeProposal({ change: { steps: [null as unknown as Step] } })],
    ];

    it.each(malformed)("reports %s and does not throw", (_name, value) => {
      expect(ids(validateProposal(value as Proposal))).toEqual(["validate:shape"]);
    });
  });

  describe("action issues", () => {
    it("keeps a validator issue when an action issue has the same id", () => {
      const live = { environment: "live", base: "https://api.schemeserve.com", accountId: "1" } as const;
      const p = withSteps([makeStep({ destination: live })], { environment: "live" });
      const own = { id: "validate:live-steps", title: "Own issue", reason: "From the action", blocking: true };
      p.action.issues = [own];
      const issues = validateProposal(p);
      expect(issues).toContainEqual(own);
      expect(issues.filter((issue) => issue.id === "validate:live-steps")).toHaveLength(2);
    });

    it("returns each blocking issue from the action", () => {
      const p = makeProposal();
      const block = { id: "i1", title: "Missing rate", reason: "No rate for band 3", blocking: true };
      p.action.issues = [block, { id: "i2", title: "Note", reason: "A note only", blocking: false }];
      expect(validateProposal(p)).toEqual([block]);
    });
  });

  describe("unique ids", () => {
    it("reports a repeated step number", () => {
      const p = withSteps([makeStep({ n: 1 }), makeStep({ n: 1 })]);
      expect(ids(validateProposal(p))).toEqual(["validate:duplicate-step:1"]);
    });

    it("reports a repeated source id", () => {
      const p = makeProposal();
      const source = p.context.sources[0];
      p.context.sources = [source, { ...source }];
      expect(ids(validateProposal(p))).toEqual(["validate:duplicate-id:s1"]);
    });

    it("reports an id that a question and an issue share", () => {
      const p = makeProposal();
      p.action.questions = [{ id: "x", question: "Which insurer?", answers: ["A", "B"], answer: null }];
      p.action.issues = [{ id: "x", title: "Missing rate", reason: "No rate for band 3", blocking: false }];
      expect(ids(validateProposal(p))).toEqual(["validate:duplicate-id:x"]);
    });

    it("reports a repeated issue id once", () => {
      const p = makeProposal();
      const issue = { id: "i1", title: "Missing rate", reason: "No rate for band 3", blocking: false };
      p.action.issues = [issue, { ...issue }, { ...issue }];
      expect(ids(validateProposal(p))).toEqual(["validate:duplicate-id:i1"]);
    });
  });

  it("returns issues with unique ids when several checks fail", () => {
    const p = withSteps(
      [
        makeStep({ n: 1, before: null }),
        makeStep({ n: 1, before: null }),
      ],
      { environment: "live" },
    );
    const found = ids(validateProposal(p));
    expect(new Set(found).size).toBe(found.length);
    expect(found).toContain("validate:live-steps");
    expect(found).toContain("validate:destination:1");
    expect(found).toContain("validate:before:1");
    expect(found).toContain("validate:duplicate-step:1");
  });
});

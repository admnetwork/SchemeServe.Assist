import { describe, expect, it } from "vitest";
import { makeProposal, makeStep } from "../../test/make-proposal";
import type { CheckResult } from "./checks/types";
import type { Issue, Proposal, Step } from "./proposal";
import { DUPLICATE_ISSUE_ID, validateProposal } from "./validate-proposal";

function withSteps(steps: Proposal["change"]["steps"], overrides: Partial<Proposal> = {}): Proposal {
  return makeProposal({ change: { steps }, ...overrides });
}

// Builders for malformed input. Each replaces fields with values outside the contract.
function withAction(fields: Record<string, unknown>): unknown {
  const p = makeProposal();
  return { ...p, action: { ...p.action, ...fields } };
}

function withContext(fields: Record<string, unknown>): unknown {
  const p = makeProposal();
  return { ...p, context: { ...p.context, ...fields } };
}

function withSource(fields: Record<string, unknown>): unknown {
  const p = makeProposal();
  return { ...p, context: { ...p.context, sources: [{ ...p.context.sources[0], ...fields }] } };
}

// The overrides can make any state, so the builder casts the merged object.
function checkResult(overrides: Partial<CheckResult> = {}): CheckResult {
  return { id: "main-risk-group", level: "fail", title: "A risk group named Main exists", source: "Core.cs:1", state: "passed", findings: [], ...overrides } as CheckResult;
}

function ids(issues: Issue[]): string[] {
  return issues.map((issue) => issue.id);
}

describe("validateProposal", () => {
  it("returns no issue for a valid proposal without steps", () => {
    expect(validateProposal(makeProposal(), { readOnly: false })).toEqual([]);
  });

  it("returns no issue for a source with records of ids and names (slice 7 Task 19)", () => {
    expect(validateProposal(withSource({ records: [{ id: 12, name: "Synthetic lookup" }, { id: 13, name: "" }] }) as Proposal, { readOnly: false })).toEqual([]);
  });

  it("returns no issue for a valid proposal with steps", () => {
    const p = withSteps([
      makeStep({ n: 1, operation: "create", before: null }),
      makeStep({ n: 2, operation: "update" }),
      makeStep({ n: 3, operation: "delete", after: null }),
    ]);
    expect(validateProposal(p, { readOnly: false })).toEqual([]);
  });

  it("returns only blocking issues", () => {
    const p = withSteps([makeStep({ destination: { environment: "beta", base: "https://api.beta.schemeserve.com", accountId: "1" } })]);
    const issues = validateProposal(p, { readOnly: false });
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
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:destination:2"]);
    });

    it("reports a step whose destination base is not the base of the proposal environment", () => {
      const p = withSteps([makeStep({ destination: { environment: "dev", base: "https://api.beta.schemeserve.com", accountId: "1" } })]);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:destination:1"]);
    });
  });

  describe("live", () => {
    // Slice 13 Tasks 2 and 4: the session decides, and each caller gives it.
    it("reads readOnly of the session, not the environment", () => {
      const live = { environment: "live", base: "https://api.schemeserve.com", accountId: "1" } as const;
      const p = withSteps([makeStep({ destination: live })], { environment: "live" });
      expect(validateProposal(p, { readOnly: false })).toEqual([]);
      expect(ids(validateProposal(p, { readOnly: true }))).toEqual(["validate:live-steps"]);
      expect(ids(validateProposal(withSteps([makeStep()]), { readOnly: true }))).toEqual(["validate:live-steps"]);
      expect(validateProposal(withSteps([makeStep()]), { readOnly: true })[0]).toMatchObject({ title: "This session is read-only", reason: "A proposal in a read-only session must have no steps." });
    });

    it("accepts a proposal on live without steps", () => {
      expect(validateProposal(makeProposal({ environment: "live" }), { readOnly: false })).toEqual([]);
    });
  });

  describe("before", () => {
    it.each(["update", "delete"] as const)("reports a %s step without before", (operation) => {
      const p = withSteps([makeStep({ operation, before: null })]);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:before:1"]);
    });

    it.each(["update", "delete"] as const)("reports a %s step with an empty before", (operation) => {
      const p = withSteps([makeStep({ operation, before: {} })]);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:before:1"]);
    });

    it("reports an update step without the before key", () => {
      const { before: _omit, ...rest } = makeStep();
      const p = withSteps([rest as Step]);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:before:1"]);
    });

    it("accepts a create step without before", () => {
      const p = withSteps([makeStep({ operation: "create", before: null })]);
      expect(validateProposal(p, { readOnly: false })).toEqual([]);
    });
  });

  describe("account", () => {
    it("reports a step whose destination account differs from the proposal", () => {
      const p = withSteps([makeStep({ destination: { environment: "dev", base: "https://api.dev.schemeserve.com", accountId: "2" } })]);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:account:1"]);
    });
  });

  describe("values outside the contract", () => {
    it("reports an unknown environment and does not throw", () => {
      const p = makeProposal({ environment: "qa" as Proposal["environment"] });
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:environment"]);
    });

    it("reports an unknown environment on a proposal with steps and does not throw", () => {
      const env = "qa" as Proposal["environment"];
      const p = withSteps([makeStep({ destination: { environment: env, base: "https://api.qa.schemeserve.com", accountId: "1" } })], { environment: env });
      expect(() => validateProposal(p, { readOnly: false })).not.toThrow();
      expect(ids(validateProposal(p, { readOnly: false }))).toContain("validate:environment");
      expect(ids(validateProposal(p, { readOnly: false }))).toContain("validate:destination:1");
    });

    it("reports an unknown operation", () => {
      const p = withSteps([makeStep({ operation: "replace" as Step["operation"], before: null })]);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:operation:1"]);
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
      ["a proposal whose title is not a string", { ...makeProposal(), title: 7 }],
      ["a proposal whose environment is not a string", { ...makeProposal(), environment: { name: "dev" } }],
      ["a proposal without method", withAction({ method: undefined })],
      ["a method with an unknown kind", withAction({ method: { kind: "guess" } })],
      ["a model method without a model id", withAction({ method: { kind: "model", task: "echo", durationMs: 1 } })],
      ["a model method whose task is not a string", withAction({ method: { kind: "model", model: "m", task: 1, durationMs: 1 } })],
      ["a model method whose duration is not finite", withAction({ method: { kind: "model", model: "m", task: "echo", durationMs: Number.NaN } })],
      ["a model method whose duration is a string", withAction({ method: { kind: "model", model: "m", task: "echo", durationMs: "1" } })],
      ["a proposal without evidence", withAction({ evidence: undefined })],
      ["an evidence item that is not an object", withAction({ evidence: ["Hello"] })],
      ["an evidence quote that is an object", withAction({ evidence: [{ state: "mapped", quote: { text: "Hello" } }] })],
      ["an evidence state that is not a string", withAction({ evidence: [{ state: 1, quote: "Hello" }] })],
      ["an evidence note that is not a string", withAction({ evidence: [{ state: "mapped", quote: "Hello", note: [] }] })],
      ["an evidence target that is not a string", withAction({ evidence: [{ state: "mapped", quote: "Hello", target: 3 }] })],
      ["an evidence fact id that is not a string", withAction({ evidence: [{ state: "mapped", quote: "Hello", factId: 1 }] })],
      ["an evidence destination of an unknown kind", withAction({ evidence: [{ state: "mapped", quote: "Hello", destination: { kind: "page", name: "P1" } }] })],
      ["a model reply without a quote", withAction({ evidence: [{ kind: "model-reply" }] })],
      ["an evidence item of an unknown kind", withAction({ evidence: [{ kind: "guess", quote: "Hello" }] })],
      ["a proposal without notRead", withContext({ notRead: undefined })],
      ["a notRead item that is not a string", withContext({ notRead: [{ text: "Rules" }] })],
      ["a source name that is not a string", withSource({ name: null })],
      ["a source path that is not a string", withSource({ path: ["/users/self"] })],
      ["a source environment that is not a string", withSource({ environment: 1 })],
      ["a source time read that is not a string", withSource({ readAt: 0 })],
      ["a source id that is not a string", withSource({ id: 1 })],
      ["a source size that is not an object", withSource({ size: 4 })],
      ["a source size count that is not a number", withSource({ size: { fields: "4" } })],
      ["a source field name that is not a string", withSource({ fields: [1] })],
      ["source records that are not a list", withSource({ records: { id: 1, name: "L" } })],
      ["a source record id that is not a whole number from 1", withSource({ records: [{ id: 0, name: "L" }] })],
      ["a source record name that is not a string", withSource({ records: [{ id: 1, name: 2 }] })],
      ["an issue title that is not a string", withAction({ issues: [{ id: "i1", title: 1, reason: "r", blocking: true }] })],
      ["an issue reason that is not a string", withAction({ issues: [{ id: "i1", title: "t", reason: {}, blocking: true }] })],
      ["an issue id that is not a string", withAction({ issues: [{ id: 1, title: "t", reason: "r", blocking: true }] })],
      ["an issue blocking flag that is not a boolean", withAction({ issues: [{ id: "i1", title: "t", reason: "r", blocking: "yes" }] })],
      ["a question text that is not a string", withAction({ questions: [{ id: "q1", question: 1, answers: [], answer: null }] })],
      ["a step target that is not a string", makeProposal({ change: { steps: [{ ...makeStep(), target: { id: 101 } } as unknown as Step] } })],
      ["a step operation that is not a string", makeProposal({ change: { steps: [{ ...makeStep(), operation: 1 } as unknown as Step] } })],
      ["a step number that is not a number", makeProposal({ change: { steps: [{ ...makeStep(), n: "1" } as unknown as Step] } })],
      ["a result that is an empty object", { ...makeProposal(), result: {} }],
      ["a result without readBack", { ...makeProposal(), result: { steps: [], sideEffects: [] } }],
      ["a result without sideEffects", { ...makeProposal(), result: { steps: [], readBack: [] } }],
      ["a result step whose state is not a string", { ...makeProposal(), result: { steps: [{ n: 1, state: 2 }], readBack: [], sideEffects: [] } }],
      ["a result step whose new id is not a string", { ...makeProposal(), result: { steps: [{ n: 1, state: "done", newId: 5 }], readBack: [], sideEffects: [] } }],
      ["a checks list that is not an array", withAction({ checks: {} })],
      ["a check result without a source", withAction({ checks: [{ ...checkResult(), source: undefined }] })],
      ["a check result with an unknown state", withAction({ checks: [{ ...checkResult(), state: "guess" }] })],
      ["a check result with an unknown level", withAction({ checks: [{ ...checkResult(), level: "info" }] })],
      ["a check finding whose message is not a string", withAction({ checks: [{ ...checkResult(), findings: [{ target: "t", message: 1 }] }] })],
      ["a check reason that is not a string", withAction({ checks: [{ ...checkResult(), reason: 1 }] })],
      ["a check result that was not evaluated and has no reason", withAction({ checks: [{ ...checkResult(), state: "not evaluated" }] })],
    ];

    it.each(malformed)("reports %s and does not throw", (_name, value) => {
      expect(ids(validateProposal(value as Proposal, { readOnly: false }))).toEqual(["validate:shape"]);
    });

    it("accepts a result with the three lists", () => {
      const p = makeProposal({ result: { steps: [{ n: 1, state: "done", newId: "R1" }], readBack: [], sideEffects: [] } });
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual([]);
    });

    it("accepts a model reply with no state", () => {
      const p = makeProposal();
      const q = makeProposal({ action: { ...p.action, evidence: [{ kind: "model-reply", quote: "You said hello." }] } });
      expect(ids(validateProposal(q, { readOnly: false }))).toEqual([]);
    });

    it("accepts a mapping item with an explicit kind", () => {
      const p = makeProposal();
      const q = makeProposal({ action: { ...p.action, evidence: [{ kind: "mapping", state: "mapped", quote: "Hello" }] } });
      expect(ids(validateProposal(q, { readOnly: false }))).toEqual([]);
    });

    it("accepts a mapping item with a fact id and a destination", () => {
      const p = makeProposal();
      const evidence = [{ state: "mapped" as const, quote: "Hello", factId: "f1", destination: { kind: "cell" as const, table: "MP", column: "Type", row: 0 } }];
      expect(ids(validateProposal(makeProposal({ action: { ...p.action, evidence } }), { readOnly: false }))).toEqual([]);
    });

    it("accepts a code method and optional evidence fields", () => {
      const p = makeProposal();
      const q = makeProposal({
        action: { ...p.action, method: { kind: "code" }, evidence: [{ state: "mapped", quote: "Hello", note: "n", locator: "page 1" }] },
      });
      expect(ids(validateProposal(q, { readOnly: false }))).toEqual([]);
    });
  });

  describe("action issues", () => {
    it("keeps a validator issue when an action issue has the same id", () => {
      const live = { environment: "live", base: "https://api.schemeserve.com", accountId: "1" } as const;
      const p = withSteps([makeStep({ destination: live })], { environment: "live" });
      const own = { id: "validate:live-steps", title: "Own issue", reason: "From the action", blocking: true };
      p.action.issues = [own];
      const issues = validateProposal(p, { readOnly: true });
      expect(issues).toContainEqual(own);
      expect(issues.filter((issue) => issue.id === "validate:live-steps")).toHaveLength(2);
    });

    it("returns each blocking issue from the action", () => {
      const p = makeProposal();
      const block = { id: "i1", title: "Missing rate", reason: "No rate for band 3", blocking: true };
      p.action.issues = [block, { id: "i2", title: "Note", reason: "A note only", blocking: false }];
      expect(validateProposal(p, { readOnly: false })).toEqual([block]);
    });
  });

  describe("unique ids", () => {
    it("reports a repeated step number", () => {
      const p = withSteps([makeStep({ n: 1 }), makeStep({ n: 1 })]);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:duplicate-step:1"]);
    });

    it("reports a repeated source id", () => {
      const p = makeProposal();
      const source = p.context.sources[0];
      p.context.sources = [source, { ...source }];
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:duplicate-id:s1"]);
    });

    it("reports an id that a question and an issue share", () => {
      const p = makeProposal();
      p.action.questions = [{ id: "x", question: "Which insurer?", answers: ["A", "B"], answer: null }];
      p.action.issues = [{ id: "x", title: "Missing rate", reason: "No rate for band 3", blocking: false }];
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:duplicate-id:x"]);
    });

    it("reports a repeated issue id once", () => {
      const p = makeProposal();
      const issue = { id: "i1", title: "Missing rate", reason: "No rate for band 3", blocking: false };
      p.action.issues = [issue, { ...issue }, { ...issue }];
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual(["validate:duplicate-id:i1"]);
    });
  });

  describe("check results", () => {
    it("accepts a slice 0 proposal without checks", () => {
      const p = makeProposal();
      expect("checks" in p.action).toBe(false);
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual([]);
    });

    it("accepts check results with a source", () => {
      const p = makeProposal();
      p.action = { ...p.action, checks: [checkResult(), checkResult({ id: "b", state: "not evaluated", reason: "Not read." })] };
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual([]);
    });

    it("adds a blocking issue for a failed fail check when the action has no issue for it", () => {
      const p = makeProposal();
      p.action = { ...p.action, checks: [checkResult({ state: "failed", findings: [{ target: "riskGroups", message: "m" }] })] };
      const issues = validateProposal(p, { readOnly: false });
      expect(issues.map((issue) => [issue.id, issue.blocking])).toEqual([["check:main-risk-group", true]]);
    });

    it("gives the issue for a failed fail check a plain title and reason", () => {
      const p = makeProposal();
      p.action = { ...p.action, checks: [checkResult({ state: "failed", findings: [] })] };
      const [issue] = validateProposal(p, { readOnly: false });
      expect([issue.title, issue.reason]).toEqual([`A check found a problem: ${checkResult().title}`, "This problem blocks sign-off. See the check above."]);
    });

    it("accepts check notes as a list of strings, and refuses another type", () => {
      const p = makeProposal();
      p.action = { ...p.action, checkNotes: ["Two checks apply to the saved version only."] };
      expect(ids(validateProposal(p, { readOnly: false }))).toEqual([]);
      const bad = makeProposal();
      bad.action = { ...bad.action, checkNotes: [1] as unknown as string[] };
      expect(ids(validateProposal(bad, { readOnly: false }))).toEqual(["validate:shape"]);
    });

    it("adds a blocking issue for a failed fail check when the action issue for it does not block", () => {
      const p = makeProposal();
      p.action = {
        ...p.action,
        checks: [checkResult({ state: "failed", findings: [] })],
        issues: [{ id: "check:main-risk-group", title: "t", reason: "r", blocking: false }],
      };
      expect(validateProposal(p, { readOnly: false }).map((issue) => [issue.id, issue.blocking])).toEqual([["check:main-risk-group", true]]);
    });

    it("returns one blocking issue for a failed fail check when the action has a blocking issue for it", () => {
      const p = makeProposal();
      const own = { id: "check:main-risk-group", title: "Check failed", reason: "From the action.", blocking: true };
      p.action = { ...p.action, checks: [checkResult({ state: "failed", findings: [] })], issues: [own] };
      expect(validateProposal(p, { readOnly: false })).toEqual([own]);
    });

    it("adds no issue for a failed warn check or a fail check that was not evaluated", () => {
      const p = makeProposal();
      p.action = {
        ...p.action,
        checks: [
          checkResult({ id: "w", level: "warn", state: "failed", findings: [] }),
          checkResult({ id: "n", state: "not evaluated", reason: "Not read." }),
        ],
      };
      expect(validateProposal(p, { readOnly: false })).toEqual([]);
    });

    it.each([
      ["an empty source", ""],
      ["a source of spaces only", "   "],
    ])("refuses a check result with %s", (_name, source) => {
      const p = makeProposal();
      p.action = { ...p.action, checks: [checkResult({ source })] };
      const issues = validateProposal(p, { readOnly: false });
      expect(ids(issues)).toEqual(["validate:check-source:main-risk-group"]);
      expect(issues[0].blocking).toBe(true);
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
    const found = ids(validateProposal(p, { readOnly: true }));
    expect(new Set(found).size).toBe(found.length);
    expect(found).toContain("validate:live-steps");
    expect(found).toContain("validate:destination:1");
    expect(found).toContain("validate:before:1");
    expect(found).toContain("validate:duplicate-step:1");
  });
});

// The scheme-edit steps. Spec: docs/specs/done/slice-2-scheme-edit.md, "Contracts".
describe("validateProposal, scheme-edit steps", () => {
  function save(overrides: Partial<Step> = {}): Step {
    return makeStep({
      n: 1,
      operation: "question-set.save",
      target: "scheme 55, saved question set",
      before: { "Page1 / ShopName / required": true },
      after: { "Page1 / ShopName / required": false },
      ...overrides,
    });
  }

  function publish(overrides: Partial<Step> = {}): Step {
    return makeStep({
      n: 2,
      operation: "question-set.publish",
      target: "scheme 55, published question set",
      before: null,
      after: { riskGroups: ["Main"] },
      dependsOn: [1],
      ...overrides,
    });
  }

  function duplicateIssue(): Issue {
    return { id: DUPLICATE_ISSUE_ID, title: "The question ShopName exists", reason: "Assist makes no change.", blocking: false };
  }

  it("accepts a save step and a publish step that depends on it", () => {
    expect(validateProposal(withSteps([save(), publish()]), { readOnly: false })).toEqual([]);
  });

  it("accepts a save step with after values only, as for an added question", () => {
    expect(validateProposal(withSteps([save({ before: {}, after: { "Page1 / HasWebsite": { formName: "HasWebsite" } } })]), { readOnly: false })).toEqual([]);
  });

  it("accepts a save step with before values only, as for a removed question", () => {
    expect(validateProposal(withSteps([save({ before: { "Page1 / ShopName": { formName: "ShopName" } }, after: null })]), { readOnly: false })).toEqual([]);
  });

  it.each([
    ["null before and after", { before: null, after: null }],
    ["empty before and after", { before: {}, after: {} }],
  ])("refuses a save step with %s", (_name, values) => {
    const issues = validateProposal(withSteps([save(values)]), { readOnly: false });
    expect(ids(issues)).toEqual(["validate:save-values:1"]);
    expect(issues[0].blocking).toBe(true);
  });

  it.each<[string, Step[]]>([
    ["no dependsOn", [save(), publish({ dependsOn: undefined })]],
    ["an empty dependsOn", [save(), publish({ dependsOn: [] })]],
    ["a dependsOn on a step that does not exist", [save(), publish({ dependsOn: [3] })]],
    ["a dependsOn on a step that is not a save", [makeStep({ n: 1 }), publish()]],
    ["no save step in the proposal", [publish({ n: 1, dependsOn: [1] })]],
  ])("refuses a publish step with %s", (_name, steps) => {
    const issues = validateProposal(withSteps(steps), { readOnly: false });
    const publishStep = steps.find((step) => step.operation === "question-set.publish");
    expect(ids(issues)).toEqual([`validate:publish-depends:${publishStep?.n}`]);
    expect(issues[0].blocking).toBe(true);
  });

  it("accepts a proposal with a duplicate change and no steps", () => {
    const p = makeProposal();
    p.action = { ...p.action, issues: [duplicateIssue()] };
    expect(validateProposal(p, { readOnly: false })).toEqual([]);
  });

  it("refuses a proposal with a duplicate change and a step", () => {
    const p = withSteps([save(), publish()]);
    p.action = { ...p.action, issues: [duplicateIssue()] };
    const issues = validateProposal(p, { readOnly: false });
    expect(ids(issues)).toEqual(["validate:duplicate-steps"]);
    expect(issues[0].blocking).toBe(true);
  });

  it("gives the shape issue, and does not throw, for a dependsOn that is not a list of numbers", () => {
    const steps = [save(), { ...publish(), dependsOn: "1" } as unknown as Step];
    expect(ids(validateProposal(withSteps(steps), { readOnly: false }))).toEqual(["validate:shape"]);
  });

  it("names every operation when it refuses an unknown operation", () => {
    const p = withSteps([makeStep({ operation: "replace" as Step["operation"], before: null })]);
    expect(validateProposal(p, { readOnly: false })[0].reason).toBe(
      "The operation replace is not create, update, delete, question-set.save, question-set.publish, scheme.add-insurer, case.set-status, quote.create, quote.adjust, quote.renew, case.attach-file, rules.update, ratings.replace, endorsements.update, email-templates.update, or notes.move.",
    );
  });
});

describe("validateProposal, case.set-status steps", () => {
  const step = (overrides: Partial<Step> = {}): Step =>
    makeStep({ operation: "case.set-status", target: "case 910001, case record 900101", before: { status: "Quotation" }, after: { status: "User Saved" }, ...overrides });

  it("accepts a step with the record's status before and a target label after", () => {
    expect(validateProposal(withSteps([step()]), { readOnly: false })).toEqual([]);
  });

  it("blocks a step with no before values", () => {
    expect(ids(validateProposal(withSteps([step({ before: null })]), { readOnly: false }))).toEqual(["validate:before:1"]);
  });

  it.each([null, {}, { status: "Imminent" }, { status: "on cover" }, { status: 3 }, { status: "Draft", extra: 1 }])(
    "blocks a step whose after is not one target label: %j",
    (after) => {
      expect(ids(validateProposal(withSteps([step({ after: after as Step["after"] })]), { readOnly: false }))).toEqual(["validate:status-after:1"]);
    },
  );

  it.each([{ status: 3 }, { status: null }, { state: "Quotation" }, { status: "Quotation", extra: 1 }])(
    "blocks a step whose before is not one status text: %j",
    (before) => {
      expect(ids(validateProposal(withSteps([step({ before: before as Step["before"] })]), { readOnly: false }))).toEqual(["validate:status-before:1"]);
    },
  );

  it("accepts a before status that Assist cannot set, because it comes from the record", () => {
    expect(validateProposal(withSteps([step({ before: { status: "Imminent" } })]), { readOnly: false })).toEqual([]);
  });
});

// Slice 5 Task 15: the attach step puts a file on the record that a quote step makes, so it depends on one.
describe("validateProposal, case.attach-file steps", () => {
  const quote = (overrides: Partial<Step> = {}): Step => makeStep({ n: 1, operation: "quote.create", target: "scheme 55", before: null, after: { answerCount: 1 }, ...overrides });
  const attach = (overrides: Partial<Step> = {}): Step =>
    makeStep({ n: 2, operation: "case.attach-file", target: "the new case record", before: null, after: { fileName: "a.txt", bytes: 1, visibleToAgentsAndClients: true }, dependsOn: [1], ...overrides });

  it("accepts an attach step that depends on a quote step", () => {
    expect(validateProposal(withSteps([quote(), attach()]), { readOnly: false })).toEqual([]);
  });

  it.each<[string, Step[]]>([
    ["no dependsOn", [quote(), attach({ dependsOn: undefined })]],
    ["a dependsOn on a step that is not a quote", [makeStep({ n: 1 }), attach()]],
    ["no quote step in the proposal", [attach({ n: 1, dependsOn: [1] })]],
  ])("refuses an attach step with %s", (_name, steps) => {
    const issues = validateProposal(withSteps(steps), { readOnly: false });
    const attachStep = steps.find((step) => step.operation === "case.attach-file");
    expect(ids(issues)).toEqual([`validate:attach-depends:${attachStep?.n}`]);
    expect(issues[0].blocking).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { fakeStorage } from "../../../test/fake-fetch";
import { contentHash } from "./content-hash";
import { parseRatingRead, type RatingBody, type RatingChange } from "./rating-names";
import type { TextRecordEdit } from "./text-tokens";
import {
  canLeaveNotes,
  continueKind,
  leaveNotes,
  notesWait,
  forgetWritePlan,
  loadWritePlan,
  MAX_STORED_LENGTH,
  parsedSetHash,
  parseStoredWritePlan,
  rawSetHash,
  saveWritePlan,
  storedWritePlan,
  withStepResult,
  writeFinished,
  writePlanStorageKey,
  type StoredStepState,
  type StoredWritePlan,
} from "./write-plan-store";
import { applyTokenEdits, buildWritePlan, storedWriteRecord } from "./write-steps";

// The stored write plan of a system id change, slice 15 Task 12. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 12. The stored plan holds names, ids, content hashes, and the changed names and test values. It holds no whole
// field text and no rating body. Every value is synthetic.

const SCHEME = 55;
const USER = 42;
// A long text of a synthetic endorsement body, and a synthetic credential in a rating parameter. The stored plan must
// not hold either one.
const CLAUSE = "<p>Synthetic clause text that the stored plan must not hold. The shop [Shop] must stay locked.</p>";
const CLAUSE_AFTER = CLAUSE.replace("[Shop]", "[Trading]");
const CREDENTIAL = "synthetic-credential-0001";

function rating(ratingId: number, parameter: string): RatingBody {
  const read = parseRatingRead({
    ratingId,
    schemeId: SCHEME,
    insurerId: 3,
    riskGroupId: 0,
    isMainRiskGroup: true,
    recordType: "FirstPremium",
    tables: [
      {
        runIndex: 0,
        rows: [
          {
            conditions: [{ name: "Answer", parameter, value: "Yes", columnIndex: 0 }],
            actions: [{ name: "CallService", parameter: `Key:${CREDENTIAL}`, value: "2", columnIndex: 1 }],
          },
        ],
      },
    ],
    masterAccountId: 7,
  });
  if (!read) throw new Error("The rating does not parse.");
  return read.body;
}

const CHANGE: RatingChange = { table: 0, row: 0, item: "condition", index: 0, field: "parameter", slot: { kind: "part", part: 0 }, before: "Shop", after: "Trading" };

const TEXT_EDITS: TextRecordEdit[] = [
  { place: "endorsements", recordId: 41, fields: [{ field: "body", before: CLAUSE, after: CLAUSE_AFTER, tokens: [{ at: CLAUSE.indexOf("[Shop]"), before: "[Shop]", after: "[Trading]" }] }] },
  { place: "email-templates", recordId: 61, fields: [{ field: "subject", before: "Quote for [Shop] cover", after: "Quote for [Trading] cover", tokens: [{ at: 10, before: "[Shop]", after: "[Trading]" }] }] },
];

function writePlan() {
  return buildWritePlan({
    schemeId: SCHEME,
    renames: [{ from: "Shop", to: "Trading" }],
    ruleEdits: [{ ruleId: 9002, conditionId: 71, before: "Shop", after: "Trading" }],
    ratingEdits: [{ ratingId: 800, before: rating(800, "Shop|Yes"), after: rating(800, "Trading|Yes"), changes: [CHANGE] }],
    textEdits: TEXT_EDITS,
    publish: "in-write",
  });
}

function stored(): StoredWritePlan {
  return storedWritePlan(writePlan(), "dev", USER, () => true);
}

describe("storedWritePlan", () => {
  it("holds no whole field text and no rating body", () => {
    const text = JSON.stringify(stored());
    expect(text).not.toContain("Synthetic clause text");
    expect(text).not.toContain(CREDENTIAL);
    expect(text).not.toContain("Quote for");
    expect(text).not.toContain("tables");
    expect(text).not.toContain('"before":"<p>');
  });

  it("holds a hash of each text field before and after, and the token edits", () => {
    const record = stored().steps.find((step) => step.operation === "endorsements.update")?.records[0];
    expect(record).toEqual({
      kind: "endorsement",
      endorsementLibId: 41,
      fields: [{ field: "body", beforeHash: contentHash(CLAUSE), afterHash: contentHash(CLAUSE_AFTER), tokens: [{ at: CLAUSE.indexOf("[Shop]"), before: "[Shop]", after: "[Trading]" }] }],
    });
  });

  it("keeps the rule test values, the rating ids, hashes, and changes, and the renames", () => {
    const plan = stored();
    expect(plan.format).toEqual({ name: "assist-write-plan", version: 1 });
    expect(plan.environment).toBe("dev");
    expect(plan.userId).toBe(USER);
    expect(plan.schemeId).toBe(SCHEME);
    expect(plan.renames).toEqual([{ from: "Shop", to: "Trading" }]);
    expect(plan.steps.map((step) => [step.n, step.operation, step.state, step.included])).toEqual([
      [1, "question-set.save", "pending", true],
      [2, "question-set.publish", "pending", true],
      [3, "rules.update", "pending", true],
      [4, "ratings.replace", "pending", true],
      [5, "endorsements.update", "pending", true],
      [6, "email-templates.update", "pending", true],
    ]);
    expect(plan.steps[2].records).toEqual([{ kind: "rule", ruleId: 9002, conditions: [{ conditionId: 71, before: "Shop", after: "Trading" }] }]);
    expect(plan.steps[3].records[0]).toMatchObject({ kind: "rating", ratingId: 800, changes: [CHANGE] });
  });

  it("marks a step that the person left out", () => {
    const plan = storedWritePlan(writePlan(), "dev", USER, (n) => n !== 2);
    expect(plan.steps.map((step) => step.included)).toEqual([true, false, true, true, true, true]);
  });
});

describe("applyTokenEdits and storedWriteRecord", () => {
  it("applies the token edits at their positions, and refuses a text that does not have the token at a position", () => {
    const tokens = [{ at: CLAUSE.indexOf("[Shop]"), before: "[Shop]", after: "[Trading]" }];
    expect(applyTokenEdits(CLAUSE, tokens)).toBe(CLAUSE_AFTER);
    expect(applyTokenEdits(`x${CLAUSE}`, tokens)).toBeUndefined();
  });

  it("gives a stored record that is the same when it gets a stored record", () => {
    const record = writePlan().steps.find((step) => step.operation === "endorsements.update")?.records[0];
    if (!record) throw new Error("No record.");
    const once = storedWriteRecord(record);
    expect(storedWriteRecord(once)).toEqual(once);
  });
});

describe("the store", () => {
  it("saves the plan under the key of the environment, the user, and the scheme, and loads it again", () => {
    const storage = fakeStorage();
    expect(writePlanStorageKey("dev", USER, SCHEME)).toBe("assist.write-plan.dev.42.55");
    expect(saveWritePlan(storage, stored())).toBe(true);
    expect(storage.writes).toEqual(["assist.write-plan.dev.42.55"]);
    expect(loadWritePlan(storage, "dev", USER, SCHEME)).toEqual(stored());
    expect(loadWritePlan(storage, "labs", USER, SCHEME)).toBeUndefined();
    expect(loadWritePlan(storage, "dev", USER, 56)).toBeUndefined();
  });

  it("gives no plan of another user", () => {
    const storage = fakeStorage();
    saveWritePlan(storage, stored());
    expect(loadWritePlan(storage, "dev", 43, SCHEME)).toBeUndefined();
    // A value of user 42 under the key of user 43 is not a plan of user 43.
    storage.setItem(writePlanStorageKey("dev", 43, SCHEME), JSON.stringify(stored()));
    expect(loadWritePlan(storage, "dev", 43, SCHEME)).toBeUndefined();
  });

  it("refuses a stored value with a field that the format does not define", () => {
    const value = JSON.parse(JSON.stringify(stored())) as { steps: { records: Record<string, unknown>[] }[] };
    value.steps[4].records[0].body = CLAUSE;
    expect(parseStoredWritePlan(JSON.stringify(value))).toBeUndefined();
    expect(parseStoredWritePlan(JSON.stringify({ ...stored(), answers: {} }))).toBeUndefined();
    expect(parseStoredWritePlan("not json")).toBeUndefined();
  });

  it("gives false and does not throw when the storage refuses the plan or the plan is too large", () => {
    const storage = fakeStorage();
    storage.setItem = () => {
      throw new DOMException("Synthetic quota", "QuotaExceededError");
    };
    expect(saveWritePlan(storage, stored())).toBe(false);
    expect(saveWritePlan(null, stored())).toBe(false);
    const large = fakeStorage();
    const plan = stored();
    plan.renames = [{ from: "Shop", to: "T".repeat(MAX_STORED_LENGTH) }];
    expect(saveWritePlan(large, plan)).toBe(false);
    expect(large.writes).toEqual([]);
  });

  it("forgets the plan", () => {
    const storage = fakeStorage();
    saveWritePlan(storage, stored());
    forgetWritePlan(storage, "dev", USER, SCHEME);
    expect(loadWritePlan(storage, "dev", USER, SCHEME)).toBeUndefined();
  });
});

describe("the state of the steps", () => {
  it("records the state and the record results of a step", () => {
    const plan = withStepResult(stored(), 3, "done", [{ id: 9002, write: "written" }]);
    expect(plan.steps[2]).toMatchObject({ state: "done", results: [{ id: 9002, write: "written" }] });
    expect(parseStoredWritePlan(JSON.stringify(plan))).toEqual(plan);
  });

  it("is finished only when each step that the person included is done", () => {
    let plan = storedWritePlan(writePlan(), "dev", USER, (n) => n !== 2);
    for (const n of [1, 3, 4, 5]) plan = withStepResult(plan, n, "done");
    expect(writeFinished(plan)).toBe(false);
    plan = withStepResult(plan, 6, "done");
    expect(writeFinished(plan)).toBe(true);
  });

  it("keeps an earlier result of a record when a later run finds the new names", () => {
    let plan = withStepResult(stored(), 3, "outcome unknown", [{ id: 9002, write: "unknown" }]);
    plan = withStepResult(plan, 3, "done", [{ id: 9002, write: "new names" }]);
    expect(plan.steps[2].results).toEqual([{ id: 9002, write: "unknown" }]);
    plan = withStepResult(withStepResult(stored(), 4, "failed", [{ id: 800, write: "not written" }]), 4, "done", [{ id: 800, write: "new names" }]);
    expect(plan.steps[3].results).toEqual([{ id: 800, write: "new names" }]);
  });

  it("can continue when the set save is done, and checks a save that may have landed", () => {
    expect(continueKind(stored())).toBe("before-save");
    expect(continueKind(withStepResult(stored(), 1, "running"))).toBe("before-save");
    const intended = { ...stored(), intendedHash: "h" };
    expect(continueKind(withStepResult(intended, 1, "running"))).toBe("check-save");
    expect(continueKind(withStepResult(intended, 1, "outcome unknown"))).toBe("check-save");
    expect(continueKind({ ...withStepResult(intended, 1, "outcome unknown"), saveUnclear: true })).toBe("before-save");
    expect(continueKind(withStepResult(intended, 1, "failed"))).toBe("before-save");
    const saved = withStepResult(stored(), 1, "done");
    expect(continueKind(saved)).toBe("continue");
    expect(continueKind(withStepResult(withStepResult(saved, 2, "done"), 3, "failed"))).toBe("continue");
  });
});

describe("the hashes of the question set", () => {
  it("hashes the raw set with no template id and no key order, and sees a change of any field", () => {
    expect(rawSetHash({ schemeId: 55, a: 1, questionSetId: 9 })).toBe(rawSetHash({ a: 1, schemeId: 55 }));
    expect(rawSetHash({ schemeId: 55, a: 1 })).not.toBe(rawSetHash({ schemeId: 55, a: 2 }));
    expect(rawSetHash({ schemeId: 55, extra: null })).not.toBe(rawSetHash({ schemeId: 55 }));
  });

  it("hashes a parsed set with no template id", () => {
    const set = { schemeId: 55, masterAccountId: 7, questionPages: [], pageTriggers: [], riskGroups: [] };
    expect(parsedSetHash({ ...set, questionSetId: 9 })).toBe(parsedSetHash(set));
  });
});

// Slice 15 Task 13 moves Publish in the write. The stored format does not change: each stored step keeps its number, its
// operation, and its dependsOn. So a plan stored before Task 13, with Publish as step 2 and the rules step that depends
// on step 1 only, still parses, and a plan with Publish as the last step parses too.
describe("the stored format and the place of Publish", () => {
  const step = (n: number, operation: string, dependsOn: number[], state: string, records: unknown[]) => ({
    n,
    operation,
    api: "synthetic",
    readBack: "synthetic",
    records,
    dependsOn,
    included: true,
    state,
  });
  const SAVE = [{ kind: "question-set", schemeId: SCHEME, version: "saved" }];
  const PUBLISH = [{ kind: "question-set", schemeId: SCHEME, version: "published" }];
  const RULE = [{ kind: "rule", ruleId: 12, conditions: [{ conditionId: 120, before: "Shop", after: "Trading" }] }];
  const plan = (steps: unknown[]) =>
    JSON.stringify({ format: { name: "assist-write-plan", version: 1 }, environment: "dev", userId: USER, schemeId: SCHEME, renames: [{ from: "Shop", to: "Trading" }], steps, savedHash: "h" });

  it("parses a plan stored before Task 13, with Publish as step 2 and a rules step that depends on step 1 only", () => {
    const parsed = parseStoredWritePlan(plan([step(1, "question-set.save", [], "done", SAVE), step(2, "question-set.publish", [1], "done", PUBLISH), step(3, "rules.update", [1], "failed", RULE)]));
    expect(parsed?.steps.map((item) => [item.n, item.operation, item.dependsOn])).toEqual([
      [1, "question-set.save", []],
      [2, "question-set.publish", [1]],
      [3, "rules.update", [1]],
    ]);
    expect(parsed && continueKind(parsed)).toBe("continue");
  });

  it("parses a plan of a hidden scheme, with Publish as the last step", () => {
    const parsed = parseStoredWritePlan(plan([step(1, "question-set.save", [], "done", SAVE), step(2, "rules.update", [1], "failed", RULE), step(3, "question-set.publish", [1, 2], "not run", PUBLISH)]));
    expect(parsed?.steps.map((item) => item.operation)).toEqual(["question-set.save", "rules.update", "question-set.publish"]);
    expect(parsed && continueKind(parsed)).toBe("continue");
  });
});

// Slice 13 Task 29.
describe("the stored step of the notes", () => {
  const move = { kind: "note", n: 1, from: "question:Shop", to: "question:Trading", hash: "h-1" } as const;
  const plan = () => storedWritePlan(buildWritePlan({ schemeId: SCHEME, renames: [], ruleEdits: [], noteMoves: [move] }), "dev", USER, () => true);

  it("comes back from the storage", () => {
    const storage = fakeStorage();
    expect(saveWritePlan(storage, plan())).toBe(true);
    expect(loadWritePlan(storage, "dev", USER, SCHEME)?.steps[1]).toMatchObject({ operation: "notes.move", records: [move] });
  });

  it("is refused with the text of a note in it", () => {
    const stored = plan();
    Object.assign(stored.steps[1].records[0], { text: "Why." });
    expect(parseStoredWritePlan(JSON.stringify(stored))).toBeUndefined();
    expect(saveWritePlan(fakeStorage(), stored)).toBe(false);
  });
});

describe("the notes step (slice 13 Task 29)", () => {
  const planOf = (...states: StoredStepState[]): StoredWritePlan => {
    const plan = buildWritePlan({ schemeId: SCHEME, renames: [{ from: "Shop", to: "Trading" }], ruleEdits: [], ratingEdits: [], textEdits: [], noteMoves: [{ kind: "note", n: 1, from: "question:Shop", to: "question:Trading", hash: "h" }], publish: "separate" });
    return states.reduce((now, state, index) => withStepResult(now, index + 1, state), storedWritePlan(plan, "dev", USER, () => true));
  };

  it.each<[StoredStepState[], boolean, boolean]>([
    [["done", "failed"], true, true],
    [["done", "not run"], true, true],
    [["done", "outcome unknown"], true, false],
    [["done", "running"], true, false],
    [["done", "pending"], true, false],
    [["outcome unknown", "not run"], true, false],
    [["done", "done", "failed"], false, false],
  ])("with the states %j, waits: %s, and the person can leave it: %s", (states, waits, canLeave) => {
    const plan = planOf(...states);
    expect([notesWait(plan), canLeaveNotes(plan)]).toEqual([waits, canLeave]);
  });

  it.each(["unknown", "differs"] as const)("does not offer it while the result of a note is %s", (write) => {
    const plan = withStepResult(planOf("done"), 2, "outcome unknown", [{ id: 1, write }]);
    expect(canLeaveNotes(withStepResult(plan, 2, "not run"))).toBe(false);
    expect(canLeaveNotes(withStepResult(plan, 2, "not run", [{ id: 1, write: "not written" }]))).toBe(true);
  });

  it("marks the step as left out and not as done, also after a reload", () => {
    const left = leaveNotes(planOf("done", "failed"));
    expect(left.steps[1]).toMatchObject({ operation: "notes.move", included: false, state: "failed" });
    expect([notesWait(left), writeFinished(left), continueKind(left)]).toEqual([false, false, "continue"]);
    const storage = fakeStorage();
    saveWritePlan(storage, left);
    expect(loadWritePlan(storage, "dev", USER, SCHEME)).toEqual(left);
  });
});

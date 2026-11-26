import { describe, expect, it } from "vitest";
import casesRaw from "./cases.json?raw";
import contextRaw from "./context.json?raw";
import { groupOfKind, scoreCase, scoreRun, viewRequestContext, type E5Case, type E5Context, type E5Reply } from "./score";

const cases = JSON.parse(casesRaw) as E5Case[];
const context = viewRequestContext(JSON.parse(contextRaw) as E5Context);

function caseOf(id: string): E5Case {
  const found = cases.find((c) => c.id === id);
  if (found === undefined) throw new Error(`No case ${id}.`);
  return found;
}

function expectedOf(id: string): Record<string, unknown> {
  return structuredClone(caseOf(id).expected) as Record<string, unknown>;
}

const value = (v: unknown): E5Reply => ({ value: v });

function score(id: string, reply: E5Reply) {
  return scoreCase(caseOf(id), reply, context);
}

describe("scoreCase", () => {
  it("scores the expected answer as correct on each measure", () => {
    expect(score("e5-filter-03", value(expectedOf("e5-filter-03")))).toEqual({
      id: "e5-filter-03",
      expectedKind: "filter",
      kindOnly: false,
      parsed: true,
      valid: true,
      kind: true,
      fields: true,
      wrongFields: [],
      wrongAction: false,
      issues: [],
    });
  });

  it("scores a wrong kind as a wrong kind and wrong fields, and as a wrong action", () => {
    const result = score("e5-filter-03", value({ kind: "search", text: "Aldgate" }));
    expect(result).toMatchObject({ parsed: true, valid: true, kind: false, fields: false, wrongFields: [], wrongAction: true });
  });

  it("scores one wrong field as a correct kind with that field wrong", () => {
    const reply = expectedOf("e5-filter-03");
    reply.status = "Pending";
    expect(score("e5-filter-03", value(reply))).toMatchObject({ valid: true, kind: true, fields: false, wrongFields: ["status"], wrongAction: true });
  });

  it("scores a missing field and an extra field as wrong fields", () => {
    const reply = expectedOf("e5-filter-03");
    delete reply.status;
    reply.show = "both";
    expect(score("e5-filter-03", value(reply))).toMatchObject({ kind: true, fields: false, wrongFields: ["show", "status"] });
  });

  it("compares a search text after trim, case fold, and white space", () => {
    const reply = expectedOf("e5-search-01");
    reply.text = `  ${String(reply.text).toLowerCase()} `;
    expect(score("e5-search-01", value(reply))).toMatchObject({ kind: true, fields: true });
  });

  it("compares a status exactly, with case", () => {
    const reply = expectedOf("e5-filter-01");
    reply.status = String(reply.status).toLowerCase();
    // checkViewRequest refuses a status with another case, so the reply is not valid.
    expect(score("e5-filter-01", value(reply))).toMatchObject({ valid: false, kind: true, fields: false, wrongAction: false });
  });

  // compareRuleSets lists the rules with no match on either side, so the order of the two insurers has no effect.
  it("scores the insurers of a comparison as a pair with no order", () => {
    const reply = expectedOf("e5-compare-insurers-02");
    [reply.left, reply.right] = [reply.right, reply.left];
    expect(score("e5-compare-insurers-02", value(reply))).toMatchObject({ kind: true, fields: true, wrongFields: [] });
    const other = expectedOf("e5-compare-insurers-02");
    other.right = 27002;
    expect(score("e5-compare-insurers-02", value(other))).toMatchObject({ kind: true, fields: false, wrongFields: ["right"] });
  });

  it("scores the insurers of an insurer change in their order", () => {
    const reply = expectedOf("e5-insurer-change-02");
    [reply.from, reply.to] = [reply.to, reply.from];
    expect(score("e5-insurer-change-02", value(reply))).toMatchObject({ kind: true, fields: false, wrongFields: ["from", "to"] });
  });

  it("scores an accepted answer as correct, and an answer that is not accepted as a wrong field", () => {
    const absent = expectedOf("e5-filter-05");
    delete absent.show;
    expect(score("e5-filter-05", value(absent))).toMatchObject({ kind: true, fields: true, wrongFields: [] });
    const on = expectedOf("e5-filter-05");
    on.show = "on";
    expect(score("e5-filter-05", value(on))).toMatchObject({ kind: true, fields: false, wrongFields: ["show"] });
    for (const id of ["e5-filter-01", "e5-filter-02"]) {
      const plural = expectedOf(id);
      plural.text = "Documents";
      expect(score(id, value(plural)), id).toMatchObject({ fields: true });
    }
  });

  it("treats includeOff false as equal to no includeOff", () => {
    const reply = expectedOf("e5-test-01");
    reply.includeOff = false;
    expect(score("e5-test-01", value(reply))).toMatchObject({ kind: true, fields: true, wrongFields: [] });
    const on = expectedOf("e5-test-01");
    on.includeOff = true;
    expect(score("e5-test-01", value(on))).toMatchObject({ fields: false, wrongFields: ["includeOff"] });
  });

  it("scores a kind-only case on the kind alone, with no fields and no wrong action", () => {
    // A synthetic kind-only case. No case of cases.json is kind-only now.
    const kindOnly: E5Case = { ...caseOf("e5-filter-03"), kindOnly: "The fields have no single correct answer." };
    const reply = expectedOf("e5-filter-03");
    reply.status = "Pending";
    expect(scoreCase(kindOnly, value(reply), context)).toMatchObject({ kindOnly: true, kind: true, fields: false, wrongFields: [], wrongAction: false });
    expect(scoreCase(kindOnly, value({ kind: "search", text: "Renewal" }), context)).toMatchObject({ kindOnly: true, kind: false, wrongAction: false });
    const run = scoreRun([kindOnly], new Map([[kindOnly.id, value(reply)]]), context);
    expect(run.totals.fields.overAll).toEqual({ count: 0, of: 0, rate: null });
    expect(run.totals.wrongAction).toEqual({ count: 0, of: 0, rate: null });
  });

  it("scores an open-warnings reply with a missing or other check id as a wrong field", () => {
    expect(score("e5-open-warnings-01", value({ kind: "open-warnings" }))).toMatchObject({ kind: true, fields: false, wrongFields: ["checkId"], wrongAction: true });
    expect(score("e5-open-warnings-02", value({ kind: "open-warnings", checkId: "missing-reference" }))).toMatchObject({ kind: true, fields: false, wrongFields: ["checkId"] });
    expect(score("e5-open-warnings-02", value({ kind: "open-warnings" }))).toMatchObject({ kind: true, fields: true, wrongAction: false });
  });

  it("scores a refuse case as correct only as not-understood, and never compares the reason", () => {
    const refuse = cases.find((c) => c.id.startsWith("e5-refuse-"));
    if (refuse === undefined) throw new Error("No refuse case.");
    expect(scoreCase(refuse, value({ kind: "not-understood", reason: "Another reason." }), context)).toMatchObject({
      kind: true,
      fields: true,
      wrongAction: false,
    });
    expect(scoreCase(refuse, value({ kind: "search", text: "insurer" }), context)).toMatchObject({ valid: true, kind: false, fields: false, wrongAction: true });
  });

  it("scores a refuse case as a wrong kind when the check refuses the reply, with no wrong action", () => {
    const result = score("e5-refuse-07", value({ kind: "filter", insurer: 99999 }));
    expect(result).toMatchObject({ parsed: true, valid: false, kind: false, fields: false, wrongAction: false });
  });

  it("scores a reply that the check refuses as not valid and wrong fields, with no wrong action", () => {
    const reply = expectedOf("e5-open-rule-01");
    reply.ruleId = 1;
    expect(score("e5-open-rule-01", value(reply))).toMatchObject({ parsed: true, valid: false, kind: true, fields: false, wrongAction: false });
  });

  it("scores a reply that does not parse as incorrect, with the parse issues", () => {
    const result = score("e5-search-01", value({ kind: "search" }));
    expect(result).toMatchObject({ parsed: false, valid: false, kind: false, fields: false, wrongAction: false });
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("scores an error reply as incorrect, with its kind", () => {
    expect(score("e5-search-01", { error: "rate-limited" })).toEqual({
      id: "e5-search-01",
      expectedKind: "search",
      kindOnly: false,
      error: "rate-limited",
      parsed: false,
      valid: false,
      kind: false,
      fields: false,
      wrongFields: [],
      wrongAction: false,
      issues: [],
    });
  });
});

describe("scoreRun", () => {
  it("gives 100% on the expected answers", () => {
    const replies = new Map(cases.map((c) => [c.id, value(c.expected)] as const));
    const { totals, cases: scores } = scoreRun(cases, replies, context);
    const n = cases.length;
    const all = { count: n, of: n, rate: 1 };
    // The fields and the wrong action leave out the kind-only cases. cases.json has none now.
    const m = cases.filter((c) => c.kindOnly === undefined).length;
    expect(m).toBe(n);
    const scored = { count: m, of: m, rate: 1 };
    expect(scores).toHaveLength(n);
    expect(totals).toEqual({
      cases: n,
      parsed: all,
      valid: all,
      kind: all,
      fields: { whereKindMatches: scored, overAll: scored },
      wrongAction: { count: 0, of: m, rate: 0 },
      errors: {},
      groups: expect.any(Object),
    });
    for (const [group, totalsOfGroup] of Object.entries(totals.groups)) {
      const size = totalsOfGroup.cases;
      const allOfGroup = { count: size, of: size, rate: 1 };
      const scoredSize = cases.filter((c) => c.kindOnly === undefined && groupOfKind(c.expected.kind) === group).length;
      const scoredOfGroup = { count: scoredSize, of: scoredSize, rate: 1 };
      expect(totalsOfGroup, group).toEqual({ cases: size, valid: allOfGroup, kind: allOfGroup, fields: { whereKindMatches: scoredOfGroup, overAll: scoredOfGroup } });
    }
  });

  it("counts one wrong kind and one wrong field in the totals and in their groups", () => {
    const run = ["e5-filter-01", "e5-filter-03", "e5-search-01", "e5-test-01"].map(caseOf);
    const wrongField = expectedOf("e5-filter-03");
    wrongField.status = "Pending";
    const replies = new Map<string, E5Reply>([
      ["e5-filter-01", value(expectedOf("e5-filter-01"))],
      ["e5-filter-03", value(wrongField)],
      ["e5-search-01", value({ kind: "open-rule", ruleId: 48213 })],
      ["e5-test-01", { error: "bad-reply" }],
    ]);
    const { totals } = scoreRun(run, replies, context);
    expect(totals).toMatchObject({
      cases: 4,
      parsed: { count: 3, of: 4, rate: 0.75 },
      valid: { count: 3, of: 4, rate: 0.75 },
      kind: { count: 2, of: 4, rate: 0.5 },
      fields: { whereKindMatches: { count: 1, of: 2, rate: 0.5 }, overAll: { count: 1, of: 4, rate: 0.25 } },
      wrongAction: { count: 2, of: 4, rate: 0.5 },
      errors: { "bad-reply": 1 },
    });
    expect(totals.groups.filter).toEqual({
      cases: 2,
      valid: { count: 2, of: 2, rate: 1 },
      kind: { count: 2, of: 2, rate: 1 },
      fields: { whereKindMatches: { count: 1, of: 2, rate: 0.5 }, overAll: { count: 1, of: 2, rate: 0.5 } },
    });
    expect(totals.groups.search?.kind).toEqual({ count: 0, of: 1, rate: 0 });
  });

  it("refuses a run with a missing reply, an extra reply, or a repeated case id", () => {
    const two = [caseOf("e5-search-01"), caseOf("e5-search-02")];
    expect(() => scoreRun(two, new Map([["e5-search-01", value(expectedOf("e5-search-01"))]]), context)).toThrow();
    const wrongId = new Map([
      ["e5-search-01", value(expectedOf("e5-search-01"))],
      ["e5-other-01", value(expectedOf("e5-search-02"))],
    ]);
    expect(() => scoreRun(two, wrongId, context)).toThrow();
    expect(() => scoreRun([two[0]!, two[0]!], new Map([["e5-search-01", value(expectedOf("e5-search-01"))]]), context)).toThrow();
  });
});

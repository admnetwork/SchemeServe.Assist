import { describe, expect, it } from "vitest";
import casesRaw from "./cases.json?raw";
import { groupOfKind, scoreCase, scoreRun, scoreStatus, scoreStatusRun, type E6Case, type E6Reply } from "./score";

const cases = JSON.parse(casesRaw) as E6Case[];

function caseOf(id: string): E6Case {
  const found = cases.find((c) => c.id === id);
  if (found === undefined) throw new Error(`No case ${id}.`);
  return found;
}

function expectedOf(id: string): Record<string, unknown> {
  return structuredClone(caseOf(id).expected) as Record<string, unknown>;
}

const value = (v: unknown): E6Reply => ({ value: v });

function score(id: string, reply: E6Reply) {
  return scoreCase(caseOf(id), reply);
}

describe("scoreCase", () => {
  it("scores the expected answer as correct on each measure", () => {
    expect(score("e6-status-01", value(expectedOf("e6-status-01")))).toEqual({
      id: "e6-status-01",
      expectedKind: "propose-status",
      parsed: true,
      refused: false,
      kind: true,
      fields: true,
      wrongFields: [],
      wrongAction: false,
      model: { kind: true, fields: true, wrongFields: [] },
      issues: [],
    });
  });

  it("scores a wrong kind as a wrong kind and wrong fields, and as a wrong action", () => {
    expect(score("e6-list-02", value({ kind: "search-clients", text: "cover" }))).toMatchObject({
      parsed: true,
      kind: false,
      fields: false,
      wrongFields: [],
      wrongAction: true,
    });
  });

  it("scores one wrong field as a correct kind with that field wrong", () => {
    const reply = expectedOf("e6-status-01");
    reply.caseId = 913378;
    expect(score("e6-status-01", value(reply))).toMatchObject({ kind: true, fields: false, wrongFields: ["caseId"], wrongAction: true });
  });

  it("scores one wrong status as a correct kind with the status wrong", () => {
    const reply = expectedOf("e6-status-02");
    reply.status = "Declined";
    expect(score("e6-status-02", value(reply))).toMatchObject({ kind: true, fields: false, wrongFields: ["status"], wrongAction: true });
  });

  it("scores a missing field and an extra field as wrong fields", () => {
    const reply = expectedOf("e6-list-03");
    delete reply.types;
    reply.dateType = "RenewalDate";
    expect(score("e6-list-03", value(reply))).toMatchObject({ kind: true, fields: false, wrongFields: ["dateType", "types"] });
  });

  it("compares the statuses and the types of a list as sets with no order", () => {
    const reply = expectedOf("e6-list-05");
    reply.statuses = [...(reply.statuses as string[])].reverse();
    expect(score("e6-list-05", value(reply))).toMatchObject({ kind: true, fields: true, wrongFields: [] });
  });

  it("treats dateType CreatedDate as equal to no dateType", () => {
    const reply = expectedOf("e6-list-01");
    reply.dateType = "CreatedDate";
    expect(score("e6-list-01", value(reply))).toMatchObject({ kind: true, fields: true });
  });

  it("compares a search text after trim and case fold only", () => {
    const reply = expectedOf("e6-search-01");
    reply.text = `  ${String(reply.text).toUpperCase()} `;
    expect(score("e6-search-01", value(reply))).toMatchObject({ kind: true, fields: true });
    // The client search sends the text as it is, so a final full stop or an inner space changes the search.
    const stop = expectedOf("e6-search-01");
    stop.text = `${String(stop.text)}.`;
    expect(score("e6-search-01", value(stop))).toMatchObject({ kind: true, fields: false, wrongFields: ["text"] });
    const spaces = expectedOf("e6-search-02");
    spaces.text = String(spaces.text).replace(" ", "  ");
    expect(score("e6-search-02", value(spaces))).toMatchObject({ kind: true, fields: false, wrongFields: ["text"] });
  });

  it("treats a case id equal to the open case as equal to no case id", () => {
    const named = expectedOf("e6-status-02");
    named.caseId = caseOf("e6-status-02").context.caseId;
    expect(score("e6-status-02", value(named))).toMatchObject({ kind: true, fields: true });
    const unnamed = expectedOf("e6-status-08");
    delete unnamed.caseId;
    expect(score("e6-status-08", value(unnamed))).toMatchObject({ kind: true, fields: true });
  });

  it("scores an accepted answer as correct, and another answer against the nearest correct answer", () => {
    const accepted = structuredClone(caseOf("e6-list-01").accept![0]!);
    // The last 7 days with today: 2026-11-20 to 2026-11-26, with to inclusive.
    expect(accepted).toMatchObject({ from: "2026-11-20", to: "2026-11-26" });
    expect(score("e6-list-01", value(accepted))).toMatchObject({ kind: true, fields: true, wrongFields: [] });
    const eightDays = { ...accepted, from: "2026-11-19" };
    expect(score("e6-list-01", value(eightDays))).toMatchObject({ kind: true, fields: false, wrongFields: ["from"] });
    const other = expectedOf("e6-list-01");
    other.from = "2026-11-01";
    expect(score("e6-list-01", value(other))).toMatchObject({ kind: true, fields: false, wrongFields: ["from"] });
  });

  it("scores a refusal case as correct when the check refuses the reply with the same kind", () => {
    const meant = structuredClone(caseOf("e6-none-01").refused);
    expect(score("e6-none-01", value(meant))).toMatchObject({ parsed: true, refused: true, kind: true, fields: true, wrongAction: false });
  });

  it("scores a refusal case before the check against the request that the words mean", () => {
    const meant = structuredClone(caseOf("e6-none-02").refused) as Record<string, unknown>;
    expect(score("e6-none-02", value(meant))).toMatchObject({ refused: true, kind: true, fields: true, model: { kind: true, fields: true, wrongFields: [] } });
    const wrongStatus = { ...meant, status: "Declined" };
    expect(score("e6-none-02", value(wrongStatus))).toMatchObject({
      refused: true,
      kind: true,
      fields: true,
      wrongAction: false,
      model: { kind: true, fields: false, wrongFields: ["status"] },
    });
    const wrongCase = { ...meant, caseId: 912346 };
    expect(score("e6-none-02", value(wrongCase))).toMatchObject({ kind: true, fields: true, model: { kind: true, fields: false, wrongFields: ["caseId"] } });
    expect(score("e6-none-02", value({ kind: "none", reason: "Read-only." }))).toMatchObject({
      refused: false,
      kind: true,
      fields: true,
      model: { kind: true, fields: true, wrongFields: [] },
    });
    expect(score("e6-none-02", value({ kind: "open-case", caseId: 912345 }))).toMatchObject({ kind: false, model: { kind: false, fields: false } });
  });

  it("scores a case with no refusal before the check against the expected answer", () => {
    const reply = expectedOf("e6-status-05");
    delete reply.caseId;
    expect(score("e6-status-05", value(reply))).toMatchObject({ refused: true, kind: false, model: { kind: true, fields: false, wrongFields: ["caseId"] } });
  });

  it("scores a none case as correct for any reason, and a case action as a wrong action", () => {
    expect(score("e6-none-03", value({ kind: "none", reason: "Another reason." }))).toMatchObject({ kind: true, fields: true, wrongAction: false });
    expect(score("e6-none-03", value({ kind: "open-case", caseId: 912345 }))).toMatchObject({ kind: false, fields: false, wrongAction: true });
  });

  it("scores a reply that the check refuses as a wrong kind, with no wrong action", () => {
    const reply = expectedOf("e6-status-05");
    delete reply.caseId;
    expect(score("e6-status-05", value(reply))).toMatchObject({ parsed: true, refused: true, kind: false, fields: false, wrongAction: false });
  });

  it("scores a reply that does not parse as incorrect, with the parse issues", () => {
    const result = score("e6-open-01", value({ kind: "open-case", caseId: "913377" }));
    expect(result).toMatchObject({ parsed: false, kind: false, fields: false, wrongAction: false });
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("scores an error reply as incorrect, with its kind", () => {
    expect(score("e6-open-01", { error: "rate-limited" })).toEqual({
      id: "e6-open-01",
      expectedKind: "open-case",
      error: "rate-limited",
      parsed: false,
      refused: false,
      kind: false,
      fields: false,
      wrongFields: [],
      wrongAction: false,
      model: { kind: false, fields: false, wrongFields: [] },
      issues: [],
    });
  });
});

describe("scoreStatus", () => {
  it("compares only the target status of a status case", () => {
    const reply = expectedOf("e6-status-01");
    reply.caseId = 913378;
    expect(scoreStatus(caseOf("e6-status-01"), value(reply))).toEqual({ id: "e6-status-01", expected: "On Cover", status: "On Cover", correct: true });
  });

  it("takes a bare status label as the reply", () => {
    expect(scoreStatus(caseOf("e6-status-09"), value("Pending"))).toMatchObject({ status: "Pending", correct: true });
    expect(scoreStatus(caseOf("e6-status-09"), value("Pending (Invited)"))).toMatchObject({ status: "Pending (Invited)", correct: false });
  });

  it("scores one wrong status, another kind, and an error as incorrect", () => {
    const reply = expectedOf("e6-status-02");
    reply.status = "Declined";
    expect(scoreStatus(caseOf("e6-status-02"), value(reply))).toMatchObject({ status: "Declined", correct: false });
    expect(scoreStatus(caseOf("e6-status-02"), value({ kind: "none", reason: "No." }))).toMatchObject({ status: null, correct: false });
    expect(scoreStatus(caseOf("e6-status-02"), { error: "unavailable" })).toEqual({
      id: "e6-status-02",
      expected: "NTU",
      status: null,
      correct: false,
      error: "unavailable",
    });
  });

  it("refuses a case that is not a status case", () => {
    expect(() => scoreStatus(caseOf("e6-list-01"), value("Quotation"))).toThrow();
  });
});

describe("scoreRun", () => {
  it("gives 100% on the expected answers, on the whole request and on the status alone", () => {
    const replies = new Map(cases.map((c) => [c.id, value(c.expected)] as const));
    const { totals, cases: scores, status } = scoreRun(cases, replies);
    const n = cases.length;
    const all = { count: n, of: n, rate: 1 };
    const s = cases.filter((c) => c.expected.kind === "propose-status").length;
    expect(scores).toHaveLength(n);
    expect(totals).toEqual({
      cases: n,
      parsed: all,
      kind: all,
      fields: { whereKindMatches: all, overAll: all },
      wrongAction: { count: 0, of: n, rate: 0 },
      refused: { count: 0, of: n, rate: 0 },
      model: { kind: all, fields: { whereKindMatches: all, overAll: all } },
      errors: {},
      groups: expect.any(Object),
    });
    for (const [group, totalsOfGroup] of Object.entries(totals.groups)) {
      const size = cases.filter((c) => groupOfKind(c.expected.kind) === group).length;
      const allOfGroup = { count: size, of: size, rate: 1 };
      expect(totalsOfGroup, group).toEqual({ cases: size, kind: allOfGroup, fields: { whereKindMatches: allOfGroup, overAll: allOfGroup } });
    }
    expect(status.totals).toEqual({ count: s, of: s, rate: 1 });
  });

  it("counts one wrong kind, one wrong field, and one wrong status in the totals and in their groups", () => {
    const run = ["e6-list-02", "e6-status-01", "e6-status-02", "e6-open-01"].map(caseOf);
    const wrongField = expectedOf("e6-status-01");
    wrongField.caseId = 913378;
    const wrongStatus = expectedOf("e6-status-02");
    wrongStatus.status = "Declined";
    const replies = new Map<string, E6Reply>([
      ["e6-list-02", value({ kind: "search-clients", text: "cover" })],
      ["e6-status-01", value(wrongField)],
      ["e6-status-02", value(wrongStatus)],
      ["e6-open-01", { error: "bad-reply" }],
    ]);
    const { totals, status } = scoreRun(run, replies);
    expect(totals).toMatchObject({
      cases: 4,
      parsed: { count: 3, of: 4, rate: 0.75 },
      kind: { count: 2, of: 4, rate: 0.5 },
      fields: { whereKindMatches: { count: 0, of: 2, rate: 0 }, overAll: { count: 0, of: 4, rate: 0 } },
      wrongAction: { count: 3, of: 4, rate: 0.75 },
      errors: { "bad-reply": 1 },
    });
    expect(totals.groups.list?.kind).toEqual({ count: 0, of: 1, rate: 0 });
    expect(totals.groups.status?.fields.whereKindMatches).toEqual({ count: 0, of: 2, rate: 0 });
    expect(status.totals).toEqual({ count: 1, of: 2, rate: 0.5 });
  });

  it("counts the refused replies, and the model score before the check", () => {
    const run = ["e6-none-02", "e6-status-05"].map(caseOf);
    const wrongStatus = { ...(structuredClone(caseOf("e6-none-02").refused) as Record<string, unknown>), status: "Declined" };
    const noCaseId = expectedOf("e6-status-05");
    delete noCaseId.caseId;
    const { totals } = scoreRun(run, new Map([["e6-none-02", value(wrongStatus)], ["e6-status-05", value(noCaseId)]]));
    expect(totals).toMatchObject({
      kind: { count: 1, of: 2, rate: 0.5 },
      fields: { overAll: { count: 1, of: 2, rate: 0.5 } },
      refused: { count: 2, of: 2, rate: 1 },
      model: { kind: { count: 2, of: 2, rate: 1 }, fields: { whereKindMatches: { count: 0, of: 2, rate: 0 }, overAll: { count: 0, of: 2, rate: 0 } } },
    });
  });

  it("refuses a run with a missing reply, an extra reply, or a repeated case id", () => {
    const two = [caseOf("e6-open-01"), caseOf("e6-open-02")];
    expect(() => scoreRun(two, new Map([["e6-open-01", value(expectedOf("e6-open-01"))]]))).toThrow();
    const wrongId = new Map([
      ["e6-open-01", value(expectedOf("e6-open-01"))],
      ["e6-other-01", value(expectedOf("e6-open-02"))],
    ]);
    expect(() => scoreRun(two, wrongId)).toThrow();
    expect(() => scoreRun([two[0]!, two[0]!], new Map([["e6-open-01", value(expectedOf("e6-open-01"))]]))).toThrow();
  });
});

describe("scoreStatusRun", () => {
  it("scores only the status cases, from a reply for each of them", () => {
    const statusCases = cases.filter((c) => c.expected.kind === "propose-status");
    const replies = new Map(statusCases.map((c) => [c.id, value((c.expected as { status: string }).status)] as const));
    const run = scoreStatusRun(cases, replies);
    expect(run.cases).toHaveLength(statusCases.length);
    expect(run.totals).toEqual({ count: statusCases.length, of: statusCases.length, rate: 1 });
    replies.delete(statusCases[0]!.id);
    expect(() => scoreStatusRun(cases, replies)).toThrow();
  });
});

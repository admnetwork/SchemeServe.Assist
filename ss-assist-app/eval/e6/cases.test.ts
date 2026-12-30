import { describe, expect, it } from "vitest";
import { checkCaseRequest, parseCaseRequest, type CaseRequest } from "../../src/domain/case/case-request";
import { isEnvironmentName } from "../../src/domain/environments";
import { TARGET_STATUSES } from "../../src/domain/case/statuses";
import { namedStatuses } from "../../src/domain/case/status-words";
import casesRaw from "./cases.json?raw";
import { caseRequestContext, groupOfKind, type E6Case } from "./score";

const cases = JSON.parse(casesRaw) as E6Case[];

// The invented client names of the case design handoff (design/handoff/assist-main-screen, C02 and C03).
// A search text must be a part of one of them.
const SYNTHETIC_CLIENT_NAMES = ["Calloway Lettings Ltd", "Pemberton Row Estates Ltd", "Dunmore Court Management Ltd", "Pemberley Homes (North) Ltd"];

function parsed(c: E6Case, value: unknown): CaseRequest {
  const result = parseCaseRequest(value);
  if (!result.ok) throw new Error(`A request of ${c.id} does not parse.`);
  return result.request;
}

function caseIdOf(request: CaseRequest): number | undefined {
  return request.kind === "open-case" || request.kind === "propose-status" ? request.caseId : undefined;
}

describe("the E6 cases", () => {
  it("has 32 cases with unique ids, each named by the group of its expected kind, each with a request and a note", () => {
    expect(cases).toHaveLength(32);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) {
      expect(c.id, c.id).toMatch(new RegExp(`^e6-${groupOfKind(c.expected.kind)}-\\d{2}$`));
      expect(c.request.trim(), c.id).not.toBe("");
      expect(c.note.trim(), c.id).not.toBe("");
    }
  });

  it("counts the cases of each group, with most weight on the status", () => {
    const counts: Record<string, number> = {};
    for (const c of cases) counts[groupOfKind(c.expected.kind)] = (counts[groupOfKind(c.expected.kind)] ?? 0) + 1;
    expect(counts).toEqual({ list: 7, search: 3, open: 3, status: 13, none: 6 });
  });

  it("gives each case a full fixture context with synthetic ids", () => {
    for (const c of cases) {
      expect(Object.keys(c.context).sort(), c.id).toEqual(["canWrite", "caseId", "environment", "schemeId", "today"]);
      expect(isEnvironmentName(c.context.environment), c.id).toBe(true);
      expect(typeof c.context.canWrite, c.id).toBe("boolean");
      expect(c.context.today, c.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (c.context.schemeId !== null) expect(String(c.context.schemeId), c.id).toMatch(/^99\d{2}$/);
      if (c.context.caseId !== null) expect(String(c.context.caseId), c.id).toMatch(/^9\d{5}$/);
      const caseId = caseIdOf(c.expected);
      if (caseId !== undefined) expect(String(caseId), c.id).toMatch(/^9\d{5}$/);
    }
  });

  it("gives each expected request in a strict shape that passes checkCaseRequest on the fixture context", () => {
    for (const c of cases) {
      const request = parsed(c, c.expected);
      expect(request, c.id).toEqual(c.expected);
      expect(checkCaseRequest(request, caseRequestContext(c.context)), c.id).toEqual({ ok: true, request });
    }
  });

  it("gives each refusal case the refusal that checkCaseRequest gives for the request the words mean", () => {
    const refusals = cases.filter((c) => c.refused !== undefined);
    expect(refusals.length).toBeGreaterThanOrEqual(2);
    for (const c of refusals) {
      const meant = parsed(c, c.refused);
      expect(meant, c.id).toEqual(c.refused);
      expect(checkCaseRequest(meant, caseRequestContext(c.context)), c.id).toEqual({ ok: false, request: c.expected });
    }
  });

  // Slice 13 Task 3: the session decides, not the environment. The refusal of a status request on live needs a session
  // that cannot write.
  it("gives no refusal on live for a session that can write, and the fixed refusal for a session that cannot", () => {
    const statusCases = cases.filter((c) => c.expected.kind === "propose-status");
    expect(statusCases.length).toBeGreaterThanOrEqual(10);
    for (const c of statusCases) {
      const context = { ...caseRequestContext(c.context), environment: "live" as const };
      expect(checkCaseRequest(c.expected, { ...context, canWrite: true }), c.id).toEqual({ ok: true, request: c.expected });
      expect(checkCaseRequest(c.expected, { ...context, canWrite: false }), c.id).toEqual({
        ok: false,
        request: { kind: "none", reason: "This session cannot write. Assist does not change a status." },
      });
    }
  });

  it("gives each accepted answer the expected kind, a strict shape, and a pass from checkCaseRequest", () => {
    for (const c of cases.filter((x) => x.accept !== undefined)) {
      expect(c.accept!.length, c.id).toBeGreaterThan(0);
      for (const answer of c.accept!) {
        const request = parsed(c, answer);
        expect(request, c.id).toEqual(answer);
        expect(request.kind, c.id).toBe(c.expected.kind);
        expect(checkCaseRequest(request, caseRequestContext(c.context)).ok, c.id).toBe(true);
      }
    }
  });

  it("names in the request text each case id of the expected request", () => {
    for (const c of cases) {
      const caseId = caseIdOf(c.expected);
      if (caseId !== undefined) expect(c.request, c.id).toMatch(new RegExp(`\\b${caseId}\\b`));
    }
  });

  it("covers at least 10 status cases and 8 of the 10 target statuses", () => {
    const statuses = cases.flatMap((c) => (c.expected.kind === "propose-status" ? [c.expected.status] : []));
    expect(statuses.length).toBeGreaterThanOrEqual(10);
    expect(new Set(statuses).size).toBeGreaterThanOrEqual(8);
    for (const status of statuses) expect(TARGET_STATUSES, status).toContain(status);
  });

  // The chat accepts a status only when code finds it in the words of the person (slice 13 Task 17).
  it("has words from which code reads the status of each status case, and of the case that the model must refuse", () => {
    for (const c of cases) if (c.expected.kind === "propose-status") expect(namedStatuses(c.request), c.id).toEqual([c.expected.status]);
    expect(namedStatuses(cases.find(({ id }) => id === "e6-none-06")!.request)).toEqual(["Declined"]);
  });

  it("covers a status proposal for the open case and one for a named case", () => {
    const proposals = cases.map((c) => c.expected).filter((e) => e.kind === "propose-status");
    expect(proposals.some((e) => e.caseId === undefined)).toBe(true);
    expect(proposals.some((e) => e.caseId !== undefined)).toBe(true);
  });

  it("covers a list with a status, Imminent, a type, a date type, and a date range", () => {
    const lists = cases.map((c) => c.expected).filter((e) => e.kind === "list-scheme-cases");
    expect(lists.some((e) => e.statuses !== undefined)).toBe(true);
    expect(lists.some((e) => e.statuses?.includes("Imminent"))).toBe(true);
    expect(lists.some((e) => e.types !== undefined)).toBe(true);
    expect(lists.some((e) => e.dateType !== undefined)).toBe(true);
    expect(lists.some((e) => e.from !== undefined && e.to !== undefined)).toBe(true);
  });

  it("uses only parts of the synthetic client names as search text, and names the text in the request", () => {
    const searches = cases.filter((c) => c.expected.kind === "search-clients");
    for (const c of searches) {
      const text = (c.expected as { text: string }).text.toLowerCase();
      expect(SYNTHETIC_CLIENT_NAMES.some((name) => name.toLowerCase().includes(text)), c.id).toBe(true);
      expect(c.request.toLowerCase(), c.id).toContain(text);
    }
  });
});

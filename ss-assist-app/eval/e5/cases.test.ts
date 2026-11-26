import { describe, expect, it } from "vitest";
import { checkViewRequest, parseViewRequest, type FilterRequest, type ViewRequest } from "../../src/domain/rules/view-request";
import casesRaw from "./cases.json?raw";
import contextRaw from "./context.json?raw";
import { groupOfKind, viewRequestContext, WORKER_CONTEXT_KEYS, type E5Case, type E5Context } from "./score";

const cases = JSON.parse(casesRaw) as E5Case[];
const fixture = JSON.parse(contextRaw) as E5Context;
const context = viewRequestContext(fixture);

function parsed(c: E5Case): ViewRequest {
  const result = parseViewRequest(c.expected);
  if (!result.ok) throw new Error(`The expected request of ${c.id} does not parse.`);
  return result.request;
}

// The ids that the Worker context does not hold. The request text must give each one.
function idsFromText(request: ViewRequest): number[] {
  switch (request.kind) {
    case "open-rule":
      return [request.ruleId];
    case "compare-schemes":
      return [request.otherSchemeId];
    case "test":
      return [request.caseRecordId, ...(request.includeRuleId === undefined ? [] : [request.includeRuleId])];
    default:
      return [];
  }
}

describe("the E5 fixture context", () => {
  it("keeps the Worker fields apart from the browser check fields", () => {
    expect(Object.keys(fixture).sort()).toEqual(["browser", "worker"]);
    expect(Object.keys(fixture.worker).sort()).toEqual([...WORKER_CONTEXT_KEYS].sort());
    expect(Object.keys(fixture.browser).sort()).toEqual(["otherSchemeIds", "ruleIds"]);
  });

  it("gives each insurer an id and a name, with 0 as any insurer", () => {
    for (const insurer of fixture.worker.insurers) expect(Object.keys(insurer).sort()).toEqual(["id", "name"]);
    expect(fixture.worker.insurers.map((i) => i.id)).toContain(0);
    expect(context.insurerIds).toEqual(fixture.worker.insurers.map((i) => i.id));
  });
});

describe("the E5 cases", () => {
  it("has 48 cases with unique ids, each named by the group of its expected kind", () => {
    expect(cases).toHaveLength(48);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) {
      const kind = (c.expected as { kind: ViewRequest["kind"] }).kind;
      expect(c.id, c.id).toMatch(new RegExp(`^e5-${groupOfKind(kind)}-\\d{2}$`));
      expect(c.request.trim(), c.id).not.toBe("");
    }
  });

  it("counts the cases of each group", () => {
    const counts: Record<string, number> = {};
    for (const c of cases) {
      const group = c.id.replace(/^e5-|-\d+$/g, "");
      counts[group] = (counts[group] ?? 0) + 1;
    }
    expect(counts).toEqual({
      search: 5,
      filter: 9,
      "open-rule": 4,
      test: 6,
      "compare-insurers": 4,
      "compare-schemes": 4,
      "insurer-change": 4,
      "open-warnings": 4,
      refuse: 8,
    });
  });

  it("covers open-warnings with no check id and with a check id, and gives seed row 12 the same-rule-two-types check", () => {
    const openWarnings = cases.filter((c) => c.expected.kind === "open-warnings");
    expect(openWarnings.some((c) => !("checkId" in c.expected))).toBe(true);
    expect(openWarnings.some((c) => "checkId" in c.expected)).toBe(true);
    expect(cases.find((c) => c.seed === 12)?.expected).toEqual({ kind: "open-warnings", checkId: "same-rule-two-types" });
  });

  it("covers a filter on any insurer, a filter that clears a selector, and a second run-off", () => {
    const filters = cases.map((c) => c.expected).filter((e): e is FilterRequest => e.kind === "filter");
    expect(filters.some((e) => e.insurer === 0)).toBe(true);
    expect(filters.some((e) => Object.values(e).includes(null))).toBe(true);
    expect(cases.filter((c) => c.expected.kind === "insurer-change" && c.expected.mode === "run-off")).toHaveLength(2);
  });

  it("gives each accepted answer the expected kind, a strict shape, and a pass from checkViewRequest", () => {
    const withAccept = cases.filter((c) => c.accept !== undefined);
    expect(withAccept.map((c) => c.id).sort()).toEqual(["e5-filter-01", "e5-filter-02", "e5-filter-05"]);
    for (const c of withAccept) {
      expect(c.accept!.length, c.id).toBeGreaterThan(0);
      for (const answer of c.accept!) {
        const result = parseViewRequest(answer);
        if (!result.ok) throw new Error(`An accepted answer of ${c.id} does not parse.`);
        expect(result.request, c.id).toEqual(answer);
        expect(result.request.kind, c.id).toBe(c.expected.kind);
        expect(checkViewRequest(result.request, context).ok, c.id).toBe(true);
      }
    }
  });

  it("marks no case as kind-only, because each expected answer has one meaning", () => {
    expect(cases.filter((c) => c.kindOnly !== undefined).map((c) => c.id)).toEqual([]);
  });

  it("gives each expected request in a strict shape that passes checkViewRequest on the fixture context", () => {
    for (const c of cases) {
      const request = parsed(c);
      expect(request, c.id).toEqual(c.expected);
      expect(checkViewRequest(request, context), c.id).toEqual({ ok: true, request });
    }
  });

  it("names in the request text each id that the Worker context does not hold", () => {
    for (const c of cases) {
      for (const id of idsFromText(parsed(c))) expect(c.request, c.id).toMatch(new RegExp(`\\b${id}\\b`));
    }
  });

  it("names a form name of the fixture for each search by form name", () => {
    const formNames = new Set(fixture.worker.formNames);
    const byFormName = cases.filter((c) => c.expected.kind === "search" && /^MP_|^[A-Z][a-z]+[A-Z]/.test(String((c.expected as { text: string }).text)));
    expect(byFormName.length).toBeGreaterThan(0);
    for (const c of byFormName) expect(formNames.has((c.expected as { text: string }).text), c.id).toBe(true);
  });
});

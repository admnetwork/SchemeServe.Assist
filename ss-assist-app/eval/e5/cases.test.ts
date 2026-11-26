import { describe, expect, it } from "vitest";
import { checkViewRequest, parseViewRequest, type ViewRequest } from "../../src/domain/rules/view-request";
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
  it("has 34 cases with unique ids, each named by the group of its expected kind", () => {
    expect(cases).toHaveLength(34);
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
    expect(counts).toEqual({ search: 5, filter: 8, "open-rule": 1, test: 6, "compare-insurers": 2, "compare-schemes": 2, "insurer-change": 3, refuse: 7 });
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

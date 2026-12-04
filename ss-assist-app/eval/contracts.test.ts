import { describe, expect, it } from "vitest";
import { curatedContext, previousProposal } from "../src/domain/change/context";
import { parseOneChange, type OneChange } from "../src/domain/change/one-change";
import type { E1Case } from "./e1/score";
import e1CasesJson from "./e1/cases.json";
import type { DataLookup } from "../src/domain/change/lookups";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import { RULES_REQUEST_CONTEXT_KEYS, readRulesRequestContext } from "../src/domain/rules/request-context";
import { MAX_BODY_BYTES } from "../src/worker/routes/act";
import { accepts, variantOf } from "../test/view-request-schema-check";
import e1AccountInsurersJson from "./e1/account-insurers.json";
import e1InsurersJson from "./e1/insurers.json";
import e1LookupsJson from "./e1/lookups.json";
import e1SetJson from "./e1/question-set.json";
import e5CasesJson from "./e5/cases.json";
import e5ContextJson from "./e5/context.json";
import { WORKER_CONTEXT_KEYS, type E5Case } from "./e5/score";

// Tests that check the app code against the E1 and E5 fixtures. They live in eval/, because the copy to the
// Workers repo leaves out eval/ (scripts/copy-files.sh). A test in src/ must not import a file from eval/.

// Each source file of src/ and test/, as text, by path from this folder.
const sources = import.meta.glob<string>(["../src/**/*.{ts,tsx,mts,mjs}", "../test/**/*.{ts,tsx,mts,mjs}"], {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("the copy to the Workers repo", () => {
  it("reads the source files", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100);
  });

  it("has no file in src/ or test/ that imports from eval/", () => {
    const importsEval = /(?:from|import)\s*\(?\s*["'](?:\.\.\/)+eval\//;
    const offenders = Object.entries(sources)
      .filter(([, text]) => importsEval.test(text))
      .map(([path]) => path);
    expect(offenders).toEqual([]);
  });
});

describe("E1 fixture and the act route", () => {
  // The context size of the E1 set, in bytes of the act body, measured on 2026-11-26. Each page has its post-quote mark.
  // Since plan Task 15, the context also holds the risk group names with their insurer names, and the E1 insurer names.
  // Since plan Task 25, it also holds the E1 account insurer names. Since slice 2a Task 2, the one TableControl holds
  // its 3 columns. No other question has the columns key (13,039 bytes before). Since slice 2a Task 5, the set also
  // has the MultiPage question OtherPremises with 4 columns (13,861 bytes before).
  const E1_BODY_BYTES = 15_270;

  it("records the size of the act body for the E1 set, which is far below the limit", () => {
    const parsed = parseQuestionSet(e1SetJson);
    if (!parsed.ok) throw new Error("The E1 question set does not parse.");
    const request = "Add a question for the vehicle make.";
    const context = curatedContext(parsed.set, e1LookupsJson as DataLookup[], request, { status: "loaded", list: e1InsurersJson }, { status: "loaded", list: e1AccountInsurersJson });
    const bytes = new TextEncoder().encode(JSON.stringify({ task: "scheme-edit", request, context })).length;
    expect(bytes).toBe(E1_BODY_BYTES);
    expect(bytes).toBeLessThan(MAX_BODY_BYTES / 100);
  });
});

describe("E1 cases with a record of the previous proposal and the act route", () => {
  // The size of the act body of each case with the record of the previous proposal (slice 2a Task 9). The record adds
  // the previous request, the changed names, and the coverage list. Measured on 2026-12-04.
  const BODY_BYTES: Readonly<Record<string, number>> = { "e1-followup-01": 16_612, "e1-not-followup-01": 15_349 };

  it("records the size of each act body with the record of the previous proposal, which is far below the limit", () => {
    const parsed = parseQuestionSet(e1SetJson);
    if (!parsed.ok) throw new Error("The E1 question set does not parse.");
    const withPrevious = (e1CasesJson as E1Case[]).filter((c) => c.previous !== undefined);
    expect(withPrevious.map((c) => c.id)).toEqual(Object.keys(BODY_BYTES));
    for (const c of withPrevious) {
      const changes = c.previous!.changes.map((item): OneChange => {
        const change = parseOneChange(item);
        if (!change.ok) throw new Error("A previous change does not parse.");
        return change.change;
      });
      const previous = previousProposal(parsed.set, c.previous!.request, changes);
      const request = c.request;
      const context = curatedContext(parsed.set, e1LookupsJson as DataLookup[], request, { status: "loaded", list: e1InsurersJson }, { status: "loaded", list: e1AccountInsurersJson });
      const bytes = new TextEncoder().encode(JSON.stringify({ task: "scheme-edit", request, context, previous })).length;
      expect(bytes, c.id).toBe(BODY_BYTES[c.id]);
      expect(bytes, c.id).toBeLessThan(MAX_BODY_BYTES / 100);
    }
  });
});

describe("E5 fixture and the rules request", () => {
  it("holds exactly the Worker context fields of the spec, the same as the E5 fixture", () => {
    expect([...RULES_REQUEST_CONTEXT_KEYS]).toEqual([...WORKER_CONTEXT_KEYS]);
    expect(Object.keys(e5ContextJson.worker).sort()).toEqual([...RULES_REQUEST_CONTEXT_KEYS].sort());
  });

  it("accepts the worker part of the E5 fixture", () => {
    expect(readRulesRequestContext(e5ContextJson.worker)).toEqual({ ok: true, context: e5ContextJson.worker });
  });

  it("accepts each expected and accepted answer of the E5 cases in VIEW_REQUEST_SCHEMA", () => {
    for (const c of e5CasesJson as E5Case[]) {
      for (const answer of [c.expected, ...(c.accept ?? [])]) {
        const variant = variantOf(answer);
        expect(variant, c.id).toBeDefined();
        expect(accepts(variant!, answer), c.id).toBe(true);
      }
    }
  });
});

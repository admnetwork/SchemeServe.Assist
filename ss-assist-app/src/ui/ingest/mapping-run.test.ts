import { describe, expect, it } from "vitest";
import { MODEL_WINDOW_TOKENS as WORKER_WINDOW } from "../../worker/routes/act";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Fact, Mapping } from "../../domain/ingest/facts";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { clefBody, MODEL_WINDOW_TOKENS } from "./mapping-run";

describe("the model window of the browser slicer", () => {
  it("is the window that the act route checks", () => {
    expect(MODEL_WINDOW_TOKENS).toBe(WORKER_WINDOW);
  });
});

// T9e (Nic, 2026-11-27): Clef gets the quote of a misfit's fact as evidence, beside the value. Code takes the quote from
// the fact, never from model text. All names and values are synthetic.
describe("clefBody", () => {
  const SUBMISSION = "Synthetic submission.\nDay one uplift on buildings and contents | 30% & 15%\nRent received each year | £9,000";
  const UPLIFT = "Day one uplift on buildings and contents | 30% & 15%";
  const RENT = "Rent received each year | £9,000";
  const set = () =>
    setOf([
      page("Page1", [
        q("Bld_Uplift", "DropDown", { text: "Buildings day one uplift", options: ["15", "20", "35"].map((value) => ({ key: value, value })) }),
        q("Cnt_Uplift", "DropDown", { text: "Contents day one uplift", options: ["15", "20", "35"].map((value) => ({ key: value, value })) }),
        q("Rent_YN", "Radio", { text: "Loss of rent cover?", options: yesNo() }),
        q("Rent_SI", "Money", { text: "Rent" }),
      ], [show("Rent_SI", rule("Rent_YN", "EQUAL", "String", "Yes"))]),
    ]);
  const MODEL_TEXT = "Unique model text 7301";
  const facts: Fact[] = [
    { id: "f1", topic: "submission", label: MODEL_TEXT, value: "30% & 15%", source: "submission", quote: UPLIFT },
    { id: "f2", topic: "submission", label: MODEL_TEXT, value: "£9,000", source: "submission", quote: RENT },
  ];
  const mapping: Mapping = {
    facts,
    dispositions: [
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Bld_Uplift" }, value: `30% ${MODEL_TEXT}`, conversion: `Part "30%" of the fact. ${MODEL_TEXT}` },
      { factId: "f1", state: "mapped", destination: { kind: "question", name: "Cnt_Uplift" }, value: "15", conversion: `Part "15%" of the fact. ${MODEL_TEXT}` },
      { factId: "f2", state: "mapped", destination: { kind: "question", name: "Rent_SI" }, value: "9000", conversion: MODEL_TEXT },
    ],
  };
  const bodies = () => {
    const checked = checkMapping(mapping, SUBMISSION, set(), "FirstPremium", { now: new Date("2026-11-27T10:00:00Z") });
    const decisions = resolveDecisions(checked, set(), "FirstPremium", {});
    const byId = new Map(checked.facts.map((fact) => [fact.id, fact]));
    return decisions.flatMap((decision) => {
      const body = clefBody(decision, byId);
      return body === null ? [] : [body];
    });
  };

  it("gives a misfit the value, the quote of its fact as evidence, the question text, and the options", () => {
    expect(bodies().filter((body) => body.kind === "misfit")).toEqual([
      { task: "choose-option", kind: "misfit", question: "Buildings day one uplift", value: "30%", evidence: UPLIFT, options: ["15", "20", "35"] },
    ]);
  });

  it("gives a gate the quotes of its facts as evidence, as before", () => {
    expect(bodies().filter((body) => body.kind === "gate")).toEqual([
      { task: "choose-option", kind: "gate", question: "Loss of rent cover?", evidence: RENT, options: ["Yes", "No"] },
    ]);
  });

  it("puts no model text in any body", () => {
    const all = bodies();
    expect(all).toHaveLength(2);
    expect(JSON.stringify(all)).not.toContain(MODEL_TEXT);
  });

  it("gives no body for a misfit whose facts are not in the map, so no evidence goes from another source", () => {
    const checked = checkMapping(mapping, SUBMISSION, set(), "FirstPremium", { now: new Date("2026-11-27T10:00:00Z") });
    const misfit = resolveDecisions(checked, set(), "FirstPremium", {}).find((decision) => decision.kind === "misfit")!;
    expect(clefBody(misfit, new Map())).toBeNull();
  });
});

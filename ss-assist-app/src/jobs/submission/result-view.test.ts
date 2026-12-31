import { describe, expect, it } from "vitest";
import type { Proposal, StepResult } from "../../domain/proposal";
import type { QuoteRunDetail } from "./quote-step";
import { answerNotes, noteOfAnswer } from "./answer-notes";
import { lastAnswered } from "./facts-review";
import { periodLine, periodOf } from "./quote-words";
import { resultView } from "./result-view";

// The words and the look of the result (Q3 and Q8 of slice 19). Each value is synthetic.
type Input = Parameters<typeof resultView>[0];

const record = { schemeId: 1, clientId: 2, caseId: 910001, caseRecordId: 920001, recordType: "First Premium", recordStatus: "Quotation", totalPremium: 1234.5, currency: "GBP", referred: false };
const made = (over: object = {}, kind: "done" | "held" = "done", differences: unknown[] | null = []) => ({ result: { kind, record: { ...record, ...over }, differences }, compared: 3 }) as unknown as QuoteRunDetail;

function view(steps: Partial<StepResult>[], detail: QuoteRunDetail | undefined, over: Partial<Input> = {}) {
  const proposal = { environment: "dev", change: { steps: [{ n: 1, operation: "quote.create", after: {} }, { n: 2, operation: "case.attach-file" }] } } as unknown as Proposal;
  const results = steps.map((step, index) => ({ n: index + 1, message: "", ...step }));
  return resultView({ proposal, progress: { kind: "finished", run: { result: { steps: results, readBack: [] } } }, detail, purpose: "new-business", attachIncluded: true, ...over } as unknown as Input);
}

const done = { state: "done" as const };

describe("the banner of the result", () => {
  it("has the look of a success only when each part is done and read again", () => {
    expect(view([done, done], made())!.banner).toEqual({ tone: "all-done", text: "2 of 2 changes done on dev. The new case is 910001." });
    const others = [
      view([done, { state: "failed" }], made()),
      view([done, { state: "outcome unknown" }], made()),
      view([done, done], made({}, "done", null)),
      view([done, done], { ...made(), client: { ok: false } }),
    ];
    expect(others.map((other) => other!.banner.tone)).toEqual(Array(4).fill("warning"));
    // A difference is not a success. The banner names it, and it is not green as in S08.
    const known = [view([done, done], made({}, "done", [{ questionName: "Q", sent: "1", stored: "2" }])), view([done, done], { ...made(), client: { ok: true, differences: ["name"] } })];
    for (const one of known) expect(one!.banner).toEqual({ tone: "warning", text: expect.stringContaining("The record does not hold each value that Assist sent.") });
    // The person left the file out, so its step is not a problem.
    expect(view([done, { state: "not run" }], made(), { attachIncluded: false })!.banner).toEqual({ tone: "all-done", text: "1 of 1 change done on dev. The new case is 910001." });
  });

  it("never says done for a held, a failed, an unknown, or a not run quote", () => {
    const views = [
      view([{ state: "held" }, done], made({ referred: true }, "held")),
      view([{ state: "held" }, done], made({ recordStatus: "Declined" }, "held")),
      view([{ state: "failed" }, { state: "not run" }], { result: { kind: "failed", reason: "Reason.", errors: [] }, compared: 0 }),
      view([{ state: "outcome unknown" }, { state: "not run" }], { result: { kind: "unknown", reason: "Reason." }, compared: 0 }),
      view([{ state: "not run", message: "Reason." }], undefined),
      // No detail: nothing here proves the state of the step.
      view([done, done], undefined),
    ];
    expect(views.map((one) => one!.banner.tone)).toEqual(["warning", "warning", "stop", "unknown-outcome", "stop", "unknown-outcome"]);
    for (const { banner } of views.map((one) => one!)) expect(banner.text).not.toMatch(/\bdone\b/);
    expect(views[1]!.banner.text).toMatch(/^Held\. SchemeServe made the quote and declined it\./);
    expect(views[1]!.record!.mark).toBe("Declined");
  });

  it("gives the premium with its separators, and nothing before the run ends", () => {
    expect(view([done, done], made())!.record!.premium).toBe("Total premium 1,234.50 GBP");
    expect(view([done], made(), { progress: undefined })).toBeNull();
  });
});

describe("the policy period", () => {
  it("compares days, and counts the first and the last day as inside", () => {
    const period = periodOf("2026-10-01T00:00:00", "2027-09-30T23:59:59");
    expect(["2026-09-30", "2026-10-01", "2027-09-30", "2027-10-01"].map((date) => periodLine(period, date).isOutside)).toEqual([true, false, false, true]);
  });

  it("says that the period is not known, and does not call a date outside it", () => {
    for (const period of [periodOf(null, "2027-09-30"), periodOf("2026-10-01", undefined), periodOf("not a date", "2027-09-30"), periodOf("2027-10-01", "2026-10-01")]) {
      expect(periodLine(period, "2026-12-01")).toEqual({ text: "The latest record does not give a policy period, so Assist cannot check the effective date.", isOutside: false });
    }
  });
});

describe("the quote beside an answer", () => {
  const fact = { excerpt: "14 flats", formName: "FlatCount", changedByYou: false };
  const notes = (over: object = {}) => answerNotes({ review: { pages: [{ facts: [{ ...fact, ...over }] }] } } as unknown as Parameters<typeof answerNotes>[0]);

  it("shows for a value of the submission, and not for a default, or for a fact that the person changed", () => {
    expect(noteOfAnswer(notes(), "flatcount", "fact").quotes).toEqual(["14 flats"]);
    expect(noteOfAnswer(notes(), "FlatCount", "default").quotes).toEqual([]);
    expect(noteOfAnswer(notes({ changedByYou: true }), "FlatCount", "person").quotes).toEqual([]);
  });

  it("does not show beside a value that the person chose in a decision, and shows beside a value that Clef chose", () => {
    const closedBy = (source: "person" | "clef") =>
      answerNotes({ reviewRows: [{ decision: { closed: { source, answers: [{ name: "Limit", value: "5000000" }] } }, view: { quotes: [{ text: "Limit: 3m" }] } }] } as unknown as Parameters<typeof answerNotes>[0]);
    expect(noteOfAnswer(closedBy("person"), "Limit", "person").quotes).toEqual([]);
    expect(noteOfAnswer(closedBy("clef"), "Limit", "clef").quotes).toEqual(["Limit: 3m"]);
  });
});

describe("the last answered decision", () => {
  const row = (key: string, source: string) => ({ decision: { key, closed: { source, answers: [] } }, view: { name: key } }) as unknown as Parameters<typeof lastAnswered>[0][number];
  const open = new Map([["a", false], ["b", false]]);
  const done = new Map([["a", true], ["b", true]]);

  it("is an answer of the person, and never a decision that code closed", () => {
    expect(lastAnswered([row("a", "derived")], open, done, null)).toBeUndefined();
    expect(lastAnswered([row("a", "derived")], open, done, "a")).toBeUndefined();
    // Code can close another decision with the answer of the person.
    expect(lastAnswered([row("a", "derived"), row("b", "person")], open, done, null)).toBe("b");
  });
});

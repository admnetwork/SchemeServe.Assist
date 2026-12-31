import { describe, expect, it } from "vitest";
import { decisionOf, decisionTargets, isOutdatedShown, mapOfferShown, refusedLinks, submissionStages, submissionTitle } from "./submission-status";

// Slice 19 Task 11, review: the rules of the page of a submission, for each UI.

type Input = Parameters<typeof submissionTitle>[0];
type Quote = NonNullable<Parameters<typeof submissionStages>[1]>;

const base = { review: null, reviewRows: [], notNeeded: new Map(), check: { kind: "valid" }, purpose: "new-business", requestIssues: [], leftOut: new Set(), cleanReview: null, outdated: false };
const ingest = (kind: string, change: object = {}, openRows = 0, sources = 1) =>
  ({ ...base, state: { kind }, sources: Array(sources).fill({}), rows: Array(openRows).fill({ open: true, message: null }), ...change }) as unknown as Input;
const drafted = { change: { steps: [{}, { operation: "case.attach-file" }] } };
const quote = (change: object = {}) => ({ writable: true, proposal: null, attachIncluded: true, outdated: false, progress: undefined, issues: [], ...change }) as unknown as Quote;
const finished = (state: string) => ({ proposal: drafted, confirmed: true, progress: { kind: "finished", run: { result: { steps: [{ n: 1, state }] } } } });
const words = (input: Input, write?: Quote) =>
  submissionStages(input, write)
    .slice(1)
    .map(({ status, done, state }) => `${status} (${done ? "done" : (state ?? "-")})`);

describe("the stages of a submission", () => {
  it("follows the state of the submission", () => {
    expect(words(ingest("empty"), quote())).toEqual(["waiting for a submission (-)", "nothing to apply (-)"]);
    expect(submissionStages(ingest("loading"), quote()).map(({ done, current }) => [done, current])).toEqual([[true, true], [false, false], [false, false]]);
    expect(words(ingest("mapping", { state: { kind: "mapping", progress: { step: "units", done: 2, total: 3, units: [] } } }), quote())).toEqual(["2 of 3 units done (busy)", "opens when Valid (-)"]);
    expect(words(ingest("failed"), quote())).toEqual(["stopped (stopped)", "opens when Valid (-)"]);
  });

  // N5 of slice 19.
  it("shows what blocks the quote, and never a tick while the check is Invalid", () => {
    expect(words(ingest("ready", {}, 2), quote())).toEqual(["2 decisions open (blocked)", "blocked (blocked)"]);
    const invalid = { check: { kind: "invalid", questions: [{}, {}] } };
    expect(words(ingest("ready", invalid), quote())).toEqual(["2 invalid questions (blocked)", "blocked (blocked)"]);
    expect(words(ingest("ready", { check: { kind: "checking" } }), quote())).toEqual(["checking (busy)", "opens when Valid (-)"]);
    expect(words(ingest("ready"), quote({ proposal: drafted }))).toEqual(["Valid, 2 changes drafted (done)", "waiting for Confirm (-)"]);
    expect(words(ingest("ready"), quote({ proposal: drafted, issues: [{ blocking: true }] }))[1]).toBe("blocked (blocked)");
  });

  it("counts the attach step only while it is included, as the Confirm box does", () => {
    expect(words(ingest("ready"), quote({ proposal: drafted, attachIncluded: false }))[0]).toBe("Valid, 1 change drafted (done)");
  });

  it("names other open work in Act, with no tick", () => {
    const open = (change: object) => words(ingest("ready", change), quote({ proposal: drafted }));
    const issues = { requestIssues: [{ key: "a" }, { key: "b" }], leftOut: new Set(["a"]) };
    const madeUp = { cleanReview: { count: 0, open: 0, madeUp: [{}, {}] } };
    expect(open(issues)).toEqual(["1 issue of the request open (blocked)", "blocked (blocked)"]);
    expect(open(madeUp)).toEqual(["2 made-up values open (blocked)", "blocked (blocked)"]);
    expect(open({ ...issues, ...madeUp })[0]).toBe("1 issue of the request open, 2 made-up values open (blocked)");
    expect(open({ outdated: true })).toEqual(["scheme changed, read it again (blocked)", "blocked (blocked)"]);
    expect(open({ requestIssues: [{ key: "a" }], leftOut: new Set(["a"]) })[0]).toBe("Valid, 2 changes drafted (done)");
  });

  it("shows a held or a failed quote as stopped", () => {
    expect(["done", "held", "failed"].map((state) => words(ingest("ready"), quote(finished(state)))[1])).toEqual(["done (done)", "held (stopped)", "failed (stopped)"]);
  });

  it("does not say done when the quote is done and the file or the read-back is not", () => {
    const ended = (quoteStep: object, fileStep: object, attachIncluded = true) => {
      const steps = [{ n: 1, state: "done", ...quoteStep }, { n: 2, ...fileStep }];
      return words(ingest("ready"), quote({ proposal: drafted, confirmed: true, attachIncluded, progress: { kind: "finished", run: { result: { steps } } } }))[1];
    };
    expect(ended({}, { state: "done", check: "matches" })).toBe("done (done)");
    expect(ended({}, { state: "failed" })).toBe("quote done, file failed (stopped)");
    expect(ended({}, { state: "outcome unknown" })).toBe("quote done, file outcome unknown (stopped)");
    expect(ended({}, { state: "not run" }, false)).toBe("done (done)");
    expect(ended({}, { state: "done", check: "differs" })).toBe("done, with differences (stopped)");
    expect(ended({ check: "differs" }, { state: "done", check: "matches" })).toBe("done, with differences (stopped)");
  });

  // P27 of slice 19.
  it("counts the open facts of each group, without the facts that the person marked", () => {
    const fact = (id: string) => ({ id, issueKey: "k" });
    const review = { counts: { needYou: 0 }, withIssue: [fact("a"), fact("b")], notMapped: [fact("c")], unplaced: [] };
    const [, act] = submissionStages(ingest("ready", { review, notNeeded: new Map([["a", "k"]]) }), quote({ proposal: drafted }));
    expect([act!.status, act!.done, act!.facts?.map(({ group, text }) => `${group}: ${text}`)]).toEqual(["Valid", false, ["issues: 1 fact with an issue", "notMapped: 1 fact with no question"]]);
  });

  // N4 of slice 19.
  it("names the kind of the proposal and its state in the title", () => {
    expect(submissionTitle(ingest("ready", { purpose: "adjustment" }, 1), quote())).toBe("Adjustment from a submission: no proposal yet");
    expect(submissionTitle(ingest("ready"), quote({ proposal: drafted }))).toBe("New business from a submission: proposal ready");
    expect(submissionTitle(ingest("ready"), quote({ proposal: drafted, issues: [{ blocking: true }] }))).toBe("New business from a submission: proposal blocked");
    expect(submissionTitle(ingest("ready"), quote(finished("held")))).toBe("New business from a submission: held");
    expect(submissionTitle(ingest("ready"), quote({ writable: false }))).toBe("New business from a submission: no proposal on live");
  });
});

it("links a question to its own decision, not to a fact with the same label", () => {
  const answers = { number: 1, name: "Turnover", kind: "answers", parts: [], picks: [{ name: "UK_Turnover", done: "accepted", given: [] }] };
  const own = { number: 2, name: "Turnover", kind: "invalid", parts: [{ name: "Turnover" }] };
  const rows = decisionTargets({ review: {}, reviewRows: [answers, own].map((decision) => ({ decision })), rows: [] } as unknown as Parameters<typeof decisionTargets>[0]);
  expect([decisionOf(rows, "Turnover"), decisionOf(rows, "UK_Turnover")]).toEqual([2, 1]);
});

it("goes from each refused row to the next one, and from the last to the first", () => {
  expect([2, 5, 9].map((n) => refusedLinks([2, 5, 9], n))).toEqual([{ next: 5 }, { next: 9 }, { next: 2 }]);
  expect([refusedLinks([4], 4), refusedLinks([4], 3)]).toEqual([{ next: null }, undefined]);
});

it("shows no old-check notice and no mapping offer after Confirm", () => {
  expect([isOutdatedShown({ outdated: true }, undefined), isOutdatedShown({ outdated: true }, { confirmed: false }), isOutdatedShown({ outdated: true }, { confirmed: true }), isOutdatedShown({ outdated: false }, undefined)]).toEqual([true, true, false, false]);
  const mapOffer = {};
  expect([mapOfferShown({ mapOffer }, undefined), mapOfferShown({ mapOffer }, { confirmed: true }), mapOfferShown({ mapOffer: undefined }, undefined)]).toEqual([mapOffer, undefined, undefined]);
});

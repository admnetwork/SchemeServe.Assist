import { describe, expect, it } from "vitest";
import { isOutdatedShown, mapOfferShown, refusedLinks, submissionStages, submissionTitle } from "./submission-status";

// Slice 19 Task 11, review: the rules of the page of a submission, for each UI.

type Input = Parameters<typeof submissionTitle>[0];
type Quote = NonNullable<Parameters<typeof submissionStages>[1]>;

const base = { review: null, reviewRows: [], notNeeded: new Map(), check: { kind: "valid" }, purpose: "new-business" };
const ingest = (kind: string, change: object = {}, openRows = 0, sources = 1) =>
  ({ ...base, state: { kind }, sources: Array(sources).fill({}), rows: Array(openRows).fill({ open: true, message: null }), ...change }) as unknown as Input;
const drafted = { change: { steps: [{}, {}] } };
const quote = (change: object = {}) => ({ writable: true, proposal: null, outdated: false, progress: undefined, issues: [], ...change }) as unknown as Quote;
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

  it("shows a held or a failed quote as stopped", () => {
    expect(["done", "held", "failed"].map((state) => words(ingest("ready"), quote(finished(state)))[1])).toEqual(["done (done)", "held (stopped)", "failed (stopped)"]);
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
    expect(submissionTitle(ingest("ready"), quote(finished("held")))).toBe("New business from a submission: held");
    expect(submissionTitle(ingest("ready"), quote({ writable: false }))).toBe("New business from a submission: no proposal on live");
  });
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

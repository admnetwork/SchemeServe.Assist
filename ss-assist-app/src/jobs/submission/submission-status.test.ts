import { describe, expect, it } from "vitest";
import { isOutdatedShown, mapOfferShown, submissionStages } from "./submission-status";

// Slice 19 Task 11, review: the rules of the page of a submission, for each UI.

type StageInput = Parameters<typeof submissionStages>[0];
type Quote = NonNullable<Parameters<typeof submissionStages>[1]>;

const ingest = (kind: string, openRows = 0, sources = 1) => ({ state: { kind }, sources: Array(sources).fill({}), review: null, rows: Array(openRows).fill({ open: true }) }) as unknown as StageInput;
const quote = (change: object) => ({ writable: true, proposal: null, outdated: false, progress: undefined, ...change }) as unknown as Quote;
const finished = (state: string) => ({ kind: "finished", run: { result: { steps: [{ n: 1, state }] } } });
const flags = (...input: Parameters<typeof submissionStages>) => submissionStages(...input).map(({ done, current }) => [done, current]);

describe("the stages of a submission", () => {
  it("follows the state of the submission", () => {
    expect(flags(ingest("empty", 0, 0), undefined)).toEqual([[false, false], [false, false], [false, false]]);
    expect(flags(ingest("loading"), undefined)).toEqual([[true, true], [false, false], [false, false]]);
    expect(flags(ingest("mapping"), undefined)).toEqual([[true, false], [false, true], [false, false]]);
    expect(flags(ingest("cleaning"), undefined)).toEqual([[true, false], [false, true], [false, false]]);
    expect(flags(ingest("failed"), undefined)).toEqual([[true, false], [false, false], [false, false]]);
    expect(flags(ingest("ready", 1), quote({}))).toEqual([[true, false], [false, true], [false, false]]);
  });

  it("follows the proposal and the result of the quote", () => {
    const ready = ingest("ready");
    expect(flags(ready, quote({ proposal: {} }))[2]).toEqual([false, true]);
    expect(flags(ready, quote({ proposal: {}, progress: finished("done") }))[2]).toEqual([true, false]);
    expect(flags(ready, quote({ proposal: {}, progress: finished("held") }))[2]).toEqual([false, false]);
    expect(submissionStages(ready, quote({ proposal: {} })).map(({ name, status }) => `${name}: ${status}`)).toEqual(["Load: 1 source read", "Act: 0 decisions open", "Apply: waiting for Confirm"]);
  });
});

it("shows no old-check notice and no mapping offer after Confirm", () => {
  expect([isOutdatedShown({ outdated: true }, undefined), isOutdatedShown({ outdated: true }, { confirmed: false }), isOutdatedShown({ outdated: true }, { confirmed: true }), isOutdatedShown({ outdated: false }, undefined)]).toEqual([true, true, false, false]);
  const mapOffer = {};
  expect([mapOfferShown({ mapOffer }, undefined), mapOfferShown({ mapOffer }, { confirmed: true }), mapOfferShown({ mapOffer: undefined }, undefined)]).toEqual([mapOffer, undefined, undefined]);
});

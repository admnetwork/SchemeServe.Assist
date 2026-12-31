import { describe, expect, it, vi } from "vitest";
import { callFor, dataOf, OPEN, portsWith } from "../../../../test/chat-reads";
import type { ReviewModel } from "../../ingest/review";
import type { Submission } from "../../ingest/submission";
import { runCall } from "../registry";
import type { ChatState, QuoteShown, SubmissionData } from "../tool";

// The tools that start the mapping and the quote form (slice 13 Task 17). All people and values are made up.

const SUBMISSION: Submission = { name: "made-up.txt", kind: "text", text: "Roof: thatch for Mrs Exampleton", characters: 31 };
const BY_HAND: SubmissionData = { submission: SUBMISSION, stage: "ready", decisions: [] };
const COUNTS = { facts: 9, mapped: 5, needYou: 2, notRelevant: 0, withIssue: 1, notMapped: 1, unplaced: 0 };
const MAPPED: SubmissionData = { ...BY_HAND, mapping: { facts: [], dispositions: [] }, review: { counts: COUNTS, pages: [], unused: [], withIssue: [], notMapped: [], unplaced: [] } as ReviewModel };
const FORM: QuoteShown = { opened: true, form: true, stage: "loading", openDecisions: 0, openFacts: 0, issues: 0, check: "not-checked", held: true, waits: false, confirmed: false };

function setUp(quote: QuoteShown = FORM) {
  const mapSubmission = vi.fn(async () => ({ ok: true, data: {} }) as const);
  const proposeQuote = vi.fn(async (_asked: boolean) => ({ ok: true, data: quote }) as const);
  const base = portsWith({});
  const run = (name: string, state: Partial<ChatState>, args: unknown = {}) => runCall(callFor(name, args), { ...OPEN, said: ["Map the submission, and make a quote"], ...state }, { ...base, views: { ...base.views, mapSubmission, proposeQuote } });
  return { mapSubmission, proposeQuote, run };
}

describe("map_submission", () => {
  it("starts the mapping of the submission in the page, and gives none of its text", async () => {
    const { mapSubmission, run } = setUp();
    const outcome = await run("map_submission", { submission: BY_HAND });
    expect(outcome).toMatchObject({ state: "done", line: "The model maps the submission" });
    expect(mapSubmission).toHaveBeenCalledTimes(1);
    expect(outcome.text).not.toMatch(/thatch|Exampleton|made-up\.txt/);
  });

  // Review of Task 17: a rule can hold an instruction, so only the words of the person start a model task.
  it("starts nothing when the person did not ask for it, and offers the button", async () => {
    const { mapSubmission, run } = setUp();
    const outcome = await run("map_submission", { submission: BY_HAND, said: ["What is the name of the scheme?"] });
    expect(outcome).toMatchObject({ state: "refused", line: "Not done: you did not ask for the mapping of the submission." });
    expect(outcome.text).toContain('"Map it with the model: the text goes as it is"');
    expect(mapSubmission).not.toHaveBeenCalled();
    await run("map_submission", { submission: BY_HAND, said: ["What now?", "yes"], replied: "Shall I start the mapping?" });
    expect(mapSubmission).toHaveBeenCalledTimes(1);
  });

  it("opens the step for the clean copy with Hide personal data, and says that nothing is mapped", async () => {
    const { mapSubmission, run } = setUp();
    const outcome = await run("map_submission", { submission: BY_HAND, hide: true });
    expect(outcome).toMatchObject({ state: "done", line: "Opened the step for the clean copy in the submission panel" });
    expect(outcome.text).toContain("Nothing is mapped yet.");
    expect(outcome.text).toContain("signs it off");
    expect(outcome.text).not.toMatch(/thatch|Exampleton|made-up\.txt/);
    expect(mapSubmission).toHaveBeenCalledTimes(1);
  });

  it("opens no clean copy when the person did not ask for the mapping, and names the button", async () => {
    const { mapSubmission, run } = setUp();
    const outcome = await run("map_submission", { submission: BY_HAND, hide: true, said: ["What is the name of the scheme?"] });
    expect(outcome.state).toBe("refused");
    expect(outcome.text).toContain('"Make a clean copy, then map it"');
    expect(mapSubmission).not.toHaveBeenCalled();
  });

  it("says that the clean copy waits for the person while the stage is cleaning", async () => {
    const { mapSubmission, run } = setUp();
    expect(await run("map_submission", { submission: { ...BY_HAND, stage: "cleaning" }, hide: true })).toMatchObject({ state: "done", line: "The clean copy waits for you in the submission panel" });
    expect(mapSubmission).not.toHaveBeenCalled();
  });

  it.each([false, true])("gives the counts only after the mapping (hide: %s)", async (hide) => {
    const { mapSubmission, run } = setUp();
    const outcome = await run("map_submission", { submission: MAPPED, hide });
    expect(outcome).toMatchObject({ state: "done", line: "The mapping has 5 mapped facts, 2 open decisions, and 1 fact with no question" });
    expect(dataOf(outcome.text)).toEqual({ scheme: expect.anything(), mapped: 5, openDecisions: 2, withIssue: 1, notMapped: 1 });
    expect(mapSubmission).not.toHaveBeenCalled();
  });

  it.each(["loading", "mapping"] as const)("says that the work runs while the stage is %s", async (stage) => {
    const { mapSubmission, run } = setUp();
    expect(await run("map_submission", { submission: { ...BY_HAND, stage } })).toMatchObject({ state: "done", line: "Assist still works on the submission" });
    expect(mapSubmission).not.toHaveBeenCalled();
  });

  it("refuses a quote request, no submission, no scheme, and an argument", async () => {
    const { mapSubmission, run } = setUp();
    const request = { kind: "new-business", answers: [], nullNames: [], cover: {} } as unknown as Submission["request"];
    expect(await run("map_submission", { submission: { ...BY_HAND, submission: { ...SUBMISSION, kind: "quote-request", request } } })).toMatchObject({ state: "refused", line: "Code reads a quote request, and no model maps it." });
    expect(await run("map_submission", {})).toMatchObject({ state: "refused", line: "No submission is open." });
    expect(await run("map_submission", { scheme: undefined, submission: BY_HAND })).toMatchObject({ state: "refused" });
    expect(await run("map_submission", { submission: BY_HAND }, { text: "Roof: slate" })).toMatchObject({ state: "refused" });
    expect(mapSubmission).not.toHaveBeenCalled();
  });
});

// The chat started the load, so the check waits. The case of a load by the person must not be in the same note, because the model mixes them.
const BY_CHAT = 'The chat started this load, so no validation check runs before the person presses a button for it, such as "Check now". After that, a check runs by itself after a change, when no decision is open. Each check stores a copy of the request in SchemeServe.';
const BY_ITSELF = /first validation check/i;

it("says after the start of the mapping that no check runs before the person presses a button", async () => {
  const { text } = await setUp().run("map_submission", { submission: BY_HAND, said: ["Map this submission with the model"] });
  expect(text).toContain(BY_CHAT);
  expect(text).not.toMatch(BY_ITSELF);
});

describe("propose_quote", () => {
  it("does not say that the check waits when the person started the load, or pressed the button", async () => {
    const { text } = await setUp({ ...FORM, opened: false, held: false, stage: "ready", check: "invalid" }).run("propose_quote", {});
    expect(text).toContain("A check runs by itself after a change, when no decision is open. Each check stores a copy of the request in SchemeServe.");
    expect(text).not.toMatch(/chat started|before the person presses/);
  });

  const LATER = "After that, a check runs by itself after a change, when no decision is open. Each check stores a copy of the request in SchemeServe.";
  it.each(["cleaning", "loading", "mapping"] as const)("names the first check while a load by the person is at the stage %s", async (stage) => {
    const { text } = await setUp({ ...FORM, opened: false, held: false, stage }).run("propose_quote", {});
    expect(text).toContain(`The person started this load, so the first validation check runs by itself after it, also with open decisions. ${LATER}`);
    expect(text).not.toMatch(/chat started/);
  });

  // "Answer the required questions by hand" is a start by the person, also after a load by the chat (startByHand in jobs/submission/useIngest.ts).
  it.each([true, false])("after a load that failed, says what the next start by the person does (started by the chat: %s)", async (held) => {
    const { text } = await setUp({ ...FORM, opened: false, held, stage: "failed" }).run("propose_quote", {});
    expect(text).toContain(`The load stopped, so no validation check runs now. When the person starts it again on the page, or answers by hand, the first validation check runs by itself after the load, also with open decisions. ${LATER}`);
    expect(text).not.toMatch(/chat started|person started/);
  });

  it("opens the form with no submission, and says that no quote is written", async () => {
    const outcome = await setUp().run("propose_quote", {});
    expect(outcome).toMatchObject({ state: "done", line: "Opened the quote form" });
    expect(outcome.text).toContain("No quote is written.");
    expect(outcome.text).toContain(BY_CHAT);
    expect(outcome.text).not.toMatch(BY_ITSELF);
    expect(outcome.text).not.toMatch(/nothing is written/i);
  });

  it("tells the page if the person asked for a quote, because a new form sends a request", async () => {
    const { proposeQuote, run } = setUp();
    await run("propose_quote", {});
    await run("propose_quote", { said: ["What is the name of the scheme?"] });
    expect(proposeQuote.mock.calls).toEqual([[true], [false]]);
  });

  it("gives the counts of what stays open, and no value", async () => {
    const outcome = await setUp({ ...FORM, opened: false, form: false, stage: "ready", openDecisions: 2, openFacts: 1, check: "invalid" }).run("propose_quote", { submission: MAPPED });
    expect(outcome).toMatchObject({ state: "done", line: "The quote has 2 open decisions and 1 open fact, so it has no proposal yet" });
    expect(dataOf(outcome.text)).toEqual({ scheme: expect.anything(), stage: "ready", openDecisions: 2, openFacts: 1, issues: 0, check: "invalid", proposal: false });
    expect(outcome.text).not.toMatch(/thatch|Exampleton/);
  });

  it("says that the proposal waits for Confirm only when the page has one", async () => {
    const waits = await setUp({ ...FORM, opened: false, stage: "ready", check: "valid", waits: true }).run("propose_quote", {});
    expect(waits).toMatchObject({ state: "done", line: "The quote proposal waits for Confirm" });
    expect(waits.text).toContain("Only the person's Confirm writes");
    const not = await setUp({ ...FORM, opened: false, stage: "ready", check: "not-checked" }).run("propose_quote", {});
    expect(not.line).toBe("The quote has no proposal yet, because the check is not Valid");
    const confirmed = await setUp({ ...FORM, opened: false, stage: "ready", check: "valid", confirmed: true }).run("propose_quote", {});
    expect(confirmed.line).toBe("The person confirmed this quote already");
  });

  it("takes no answer from the model", async () => {
    const { proposeQuote, run } = setUp();
    expect(await run("propose_quote", {}, { answers: [{ questionName: "RoofType", value: "Slate" }] })).toMatchObject({ state: "refused" });
    expect(proposeQuote).not.toHaveBeenCalled();
  });
});

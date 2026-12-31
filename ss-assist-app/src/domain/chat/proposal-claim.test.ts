import { describe, expect, it } from "vitest";
import { claimsOpened, claimsProposal, noProposalResult, nothingOpenedResult, OPENERS } from "./proposal-claim";

// The first sentence and the offers are replies of the model in the E1 run of 2026-12-24.
describe("a reply that says that a proposal is open", () => {
  it.each([
    "The new page will sit after \"Claims and history\" and before \"Cover Details\" (the calculation page). I've opened a proposal for it.",
    "It's not written yet \u2014 the proposal waits for your Confirm.",
    "I\u2019ve just opened a proposal with the question.",
    "Proposal 3 is open beside the chat.",
    "Done: the proposal is now open. Select Confirm to write it.",
    "I have prepared a proposal.",
    // The word "to" after the claim does not make it a plan.
    "I've opened a proposal to add the question.",
  ])("is a claim: %s", (text) => expect(claimsProposal(text)).toBe(true));

  it.each([
    "Once I know which list, I'll open the proposal: an optional FileLookup question after \"Describe what the business does\".",
    "I need the name (or id) of the insurer before I can open the proposal.",
    "I can open a proposal to add an insurer from the account to this scheme, but I need to know which one.",
    "Tell me which, and I'll open the proposal for the question change and the panel if that's the right one.",
    "Before I propose anything, two parts are not clear to me:",
    "If you want a change to it, tell me what you have in mind and I can open a proposal.",
    "Shall I go ahead and propose changing PreviousInsurer to a FileLookup that uses Trade Codes 2015?",
    "Let me add them to a new proposal.",
    "No proposal is open for this message.",
    "I haven't opened a proposal yet.",
    "I have not opened a proposal.",
    "A proposal waits for your Confirm before Assist writes it.",
    "Is the proposal open?",
    "When the proposal is open, select Confirm.",
    "I opened the submission panel.",
  ])("is no claim: %s", (text) => expect(claimsProposal(text)).toBe(false));

  it("is also a claim that the words went on, when no tool ran for them", () => {
    const text = "It may still exist in the account's lookup library where the scheme edit can see it, so I passed your words on.";
    expect(claimsProposal(text)).toBe(true);
    expect(claimsProposal(text, true)).toBe(false);
    for (const no of ["I can pass your words on.", "I have not sent your request.", "Shall I say that I passed your words on?"]) expect(claimsProposal(no), no).toBe(false);
  });

  it("gets the truth, and no text of the reply", () => {
    expect(noProposalResult({ environment: "dev" })).toContain("No proposal is open");
  });
});

// The first sentence is a reply of the model in an E7 run of 2026-12-25, with no call of a tool.
describe("a reply that says that the chat opened a form or a view", () => {
  const user = { role: "user", content: "I want a new quote." } as const;
  const after = (name: string) => [user, { role: "assistant", content: "", calls: [{ id: "c1", name, arguments: "{}" }] } as const, { role: "tool", callId: "c1", content: "Made-up result." } as const, { role: "assistant", content: "There." } as const, user];

  const ofPage = (id: string) => [{ role: "assistant", content: "", calls: [{ id, name: "read_open_scheme", arguments: "{}" }] } as const, { role: "tool", callId: id, content: "Made-up result." } as const];

  it.each([
    "I've opened the quote form for new business on this scheme for you.",
    "I\u2019ve just opened the rules view.",
    "Done. I opened a comparison of the two insurers beside the chat.",
    "I have opened the rule test on this case.",
    "I've now opened the list of cases.",
    "I've opened case 620001.",
    "I've opened the scheme for you.",
    "I've opened the warnings of the rules.",
  ])("is a claim: %s", (text) => {
    expect(claimsOpened(text, [user])).toBe(true);
    // The page tells the model of the open scheme with a call that opens nothing.
    expect(claimsOpened(text, after("read_open_scheme"))).toBe(true);
  });

  it.each([
    "I can open the quote form for you.",
    "Shall I open the quote form?",
    "I haven't opened the quote form yet.",
    "I have not opened a view.",
    "If I opened the rules view, you would see it.",
    "The rules view is open beside the chat.",
    "The person opened the form.",
    "Once I've opened the form, give the answers.",
    "We have opened the claim form for you.",
    'The reason says "I opened the form twice".',
    "I opened the subject with the roof, because it is the main point.",
    "I've opened the discussion, so say what you want in the form.",
  ])("is no claim: %s", (text) => expect(claimsOpened(text, [user])).toBe(false));

  it("is true after a call of any tool that opens something, in this turn or before", () => {
    for (const name of OPENERS) expect(claimsOpened("I've opened the quote form.", after(name)), name).toBe(false);
    expect(OPENERS).toEqual(expect.arrayContaining(["propose_quote", "show_rules", "show_rule", "show_warnings", "show_insurer_change", "compare_insurers", "compare_schemes", "compare_versions", "list_cases", "open_case", "open_scheme", "open_panel", "test_rules"]));
    // find_case opens the search over the page, and find_scheme only reads.
    expect(OPENERS.filter((name) => /^(?:read|find|search_scheme)/.test(name))).toEqual(["find_case"]);
  });

  // "I opened" can mean "I read".
  it.each([
    ["read_rules", "I opened the rules and read all 1,013 of them."],
    ["read_rules", "I opened rule 5010 and it refers a thatched roof."],
    ["read_case", "I've opened case 620001: it is at Quotation."],
    ["read_endorsements", "I opened the endorsement list and compared the wordings."],
    ["read_case", "I have opened a claim form for you."],
  ])("is no claim after a call of %s in this turn: %s", (name, text) => {
    const turn = after(name).slice(0, 3);
    expect(claimsOpened(text, turn)).toBe(false);
    // A later correction of the page does not hide the call.
    expect(claimsOpened(text, [...turn, ...ofPage("claim-3")])).toBe(false);
  });

  it("is a claim with no call of the model since the last message of the person", () => {
    const text = "I've opened the quote form for you.";
    for (const before of [[user], after("read_rules")]) {
      expect(claimsOpened(text, before)).toBe(true);
      // The page makes these calls itself.
      for (const id of ["page-1", "claim-1"]) expect(claimsOpened(text, [...before, ...ofPage(id)]), id).toBe(true);
    }
  });

  it("gets the truth, with the tools that open something", () => {
    const text = nothingOpenedResult({ environment: "dev" });
    expect(text).toContain("Nothing opened, because you called no tool that opens something.");
    for (const name of OPENERS.filter((opener) => opener !== "make_answer_sets")) expect(text).toContain(name);
    // It makes answers. The model must not call it to open a view.
    expect(text).not.toContain("make_answer_sets");
  });
});

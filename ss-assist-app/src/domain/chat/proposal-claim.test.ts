import { describe, expect, it } from "vitest";
import { claimsProposal, noProposalResult } from "./proposal-claim";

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

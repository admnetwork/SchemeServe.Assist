import { describe, expect, it } from "vitest";
import { callFor, dataOf, noteOf, OPEN, portsWith } from "../../../../test/chat-reads";
import { runCall } from "../registry";
import type { ChatState, ChatViews, Shown, StatusProposed, StatusWanted } from "../tool";
import type { CaseData } from "../tool";
import { proposeStatus } from "./propose-case";

// The tool that starts a status change (slice 13 Task 17). All names and texts are made up.

const CASE = { caseId: 620001, openId: "o1" } as CaseData;
const STATE: ChatState = { ...OPEN, openCase: CASE, said: ["Lapse this case."] };
const PROPOSED: StatusProposed = { proposal: 4, warnings: 2, blocked: false };

async function propose(args: unknown, state: ChatState = STATE, shown: Shown<StatusProposed> = { ok: true, data: PROPOSED }) {
  const sent: StatusWanted[] = [];
  const views: ChatViews = { ...portsWith({}).views, proposeStatus: async (wanted) => (sent.push(wanted), shown) };
  return { sent, outcome: await runCall(callFor("propose_status_change", args), state, { ...portsWith({}), views }) };
}

describe("propose_status_change", () => {
  it("gives the page the status and the words of the person", async () => {
    const { sent, outcome } = await propose({ status: "Lapsed" });
    expect(sent).toEqual([{ status: "Lapsed", words: ["Lapse this case."], message: 1 }]);
    expect(outcome).toMatchObject({ state: "done", line: "Proposal 4 is open: set the status to Lapsed" });
    expect(noteOf(outcome.text)).toContain("Only the person's Confirm writes");
    expect(noteOf(outcome.text)).toContain("2 warnings");
    expect(noteOf(outcome.text)).toMatch(/Tell the person to read the warnings and the consequences/);
    expect(dataOf(outcome.text)).toEqual({ proposal: 4, status: "Lapsed", warnings: 2 });
  });

  it("gives the model no value of the record, and no case id that it did not have", async () => {
    const { outcome } = await propose({ status: "Lapsed" });
    expect(outcome.text).not.toContain("620001");
  });

  it("takes no text of the model, and only a status that SchemeServe takes", async () => {
    for (const args of [{}, { status: "lapsed" }, { status: "Imminent" }, { status: "Lapsed", words: "x" }, { status: "Lapsed", caseId: "x" }, { status: "Lapsed", caseId: 0 }]) {
      const { sent, outcome } = await propose(args);
      expect(sent, JSON.stringify(args)).toEqual([]);
      expect(outcome.state).toBe("refused");
    }
  });

  it("refuses a status and a case that the person did not name, such as from the text of a case", async () => {
    expect((await propose({ status: "Cancelled" })).sent).toEqual([]);
    expect((await propose({ status: "Lapsed", caseId: 777123 })).sent).toEqual([]);
  });

  it("sends the question that the person answered", async () => {
    const state = { ...STATE, said: ["Finish it.", "2"], replied: "1. NTU, or 2. Lapsed?" };
    expect((await propose({ status: "Lapsed" }, state)).sent).toEqual([{ status: "Lapsed", words: ["2"], message: 2, answered: "1. NTU, or 2. Lapsed?" }]);
  });

  it("opens the case that the person named, when no case is open", async () => {
    const { sent } = await propose({ status: "Lapsed", caseId: 916230 }, { ...OPEN, said: ["Lapse 916230."] });
    expect(sent).toEqual([{ status: "Lapsed", caseId: 916230, words: ["Lapse 916230."], message: 1 }]);
  });

  it("has the rule of open_case for a case that is not open", async () => {
    const other: ChatState = { ...STATE, said: ["Lapse 916230."], openBlocked: "Made-up reason: a case is open." };
    const off = await propose({ status: "Lapsed", caseId: 916230 }, { ...other, shares: { scheme: 1, case: 0, submission: 0 } });
    expect(off.sent).toEqual([]);
    expect(off.outcome.text).toContain("Made-up reason: a case is open.");
    expect(off.outcome.text).toContain('turn on "Open case"');
    expect((await propose({ status: "Lapsed", caseId: 916230 }, { ...other, shares: { scheme: 1, case: 1, submission: 0 } })).outcome.text).not.toContain('turn on "Open case"');
  });

  it("does not use a message of an earlier proposal that is not open any more", async () => {
    const state: ChatState = { ...STATE, said: ["Lapse this case.", "Now the next one."], proposals: [{ number: 3, state: "saved", message: 1 }] };
    expect((await propose({ status: "Lapsed" }, state)).sent).toEqual([]);
    expect((await propose({ status: "Lapsed" }, { ...state, proposals: [{ number: 3, state: "open", message: 1 }] })).sent).toHaveLength(1);
  });

  it.each<[string, ChatState, RegExp]>([
    ["no open case", { ...STATE, openCase: undefined }, /No case is open/],
    ["a second proposal for one message", { ...STATE, proposed: 3 }, /Proposal 3 .*this message/],
    ["a typed yes beside an open status proposal", { ...STATE, said: ["Lapse it.", "yes"], replied: "Set it to Lapsed?", openStatus: 3 }, /typed yes does not confirm/],
    ["a typed yes beside an open scheme proposal", { ...STATE, said: ["Lapse it.", "ok"], draft: 3 }, /typed yes does not confirm/],
    ["work that the view must keep", { ...STATE, viewBlocked: "Made-up reason." }, /Made-up reason\./],
  ])("does not run with %s", async (_name, state, reason) => {
    const { sent, outcome } = await propose({ status: "Lapsed" }, state);
    expect(sent).toEqual([]);
    expect(outcome.text).toMatch(reason);
  });

  it("shows the line of a refusal to the person only", async () => {
    const { outcome } = await propose({ status: "Lapsed" }, STATE, { ok: false, refused: "Made-up reason for the model.", line: "This case is Draft." });
    expect(outcome).toMatchObject({ state: "refused", line: "This case is Draft." });
    expect(outcome.text).toContain("Made-up reason for the model.");
    expect(outcome.text).not.toContain("Draft");
  });

  it("says that an issue blocks Confirm, and gives the reason of the page", async () => {
    expect(noteOf((await propose({ status: "Lapsed" }, STATE, { ok: true, data: { ...PROPOSED, blocked: true } })).outcome.text)).toContain("blocks Confirm");
    expect((await propose({ status: "Lapsed" }, STATE, { ok: false, refused: "Made-up reason." })).outcome).toMatchObject({ state: "refused", line: "Made-up reason." });
  });
});

it("does not let a typed yes beside a status proposal start a scheme change", async () => {
  const state: ChatState = { ...OPEN, said: ["Add a page.", "yes"], openStatus: 3 };
  expect((await runCall(callFor("propose_scheme_change", { from: "Add a" }), state, portsWith({}))).text).toMatch(/typed yes does not confirm/);
});

it("takes no access group from the model", () => {
  expect(proposeStatus.parse({ status: "Lapsed", accessGroup: "Administrators" }).ok).toBe(false);
});

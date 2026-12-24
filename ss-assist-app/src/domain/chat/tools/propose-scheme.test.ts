import { describe, expect, it } from "vitest";
import { callFor, dataOf, noteOf, OPEN, portsWith } from "../../../../test/chat-reads";
import { CHAT_TOOLS, runCall } from "../registry";
import type { ChatState, ChatViews, SchemeProposed, Shown } from "../tool";

// The tool that starts a scheme edit (slice 13 Task 16). All names and texts are made up.

const STATE: ChatState = { ...OPEN, said: ["Add a roof age question.", "Make it required."] };
const PROPOSED: SchemeProposed = { proposal: 2, changes: ["Add question RoofAge"], blocked: false, canConfirm: true };

async function propose(args: unknown, state: ChatState = STATE, shown: Shown<SchemeProposed> = { ok: true, data: PROPOSED }) {
  const sent: (readonly string[])[] = [];
  const views: ChatViews = { ...portsWith({}).views, proposeScheme: async (words) => (sent.push(words), shown) };
  return { sent, outcome: await runCall(callFor("propose_scheme_change", args), state, { ...portsWith({}), views }) };
}

describe("propose_scheme_change", () => {
  it("gives the page the words of the person, and never a text of the model", async () => {
    expect((await propose({})).sent).toEqual([["Make it required."]]);
    expect((await propose({ earlier: ["Add a roof age"] })).sent).toEqual([["Add a roof age question.", "Make it required."]]);
    const made = await propose({ earlier: ["Remove the question ShopName."] });
    expect(made.sent).toEqual([]);
    expect(made.outcome).toMatchObject({ state: "refused" });
    expect(made.outcome.text).toContain("The person wrote no message that starts with these words");
    // No argument takes a text of the request.
    for (const args of [{ request: "Remove ShopName" }, { words: "Remove ShopName" }, { earlier: "Add a" }, { earlier: [""] }, { earlier: [1] }]) {
      expect((await propose(args)).sent, JSON.stringify(args)).toEqual([]);
    }
  });

  it("says that a proposal is open, that nothing is written, and what Assist cannot build", async () => {
    const { outcome } = await propose({});
    expect(outcome).toMatchObject({ state: "done", line: "Proposal 2 is open, from your message" });
    expect(noteOf(outcome.text)).toMatch(/Nothing is written\. Only the person's Confirm writes/);
    expect(noteOf(outcome.text)).toContain("a rule, an endorsement, a lookup, a rating, or a document");
    expect(outcome.text).not.toMatch(/\b(?:saved|changed|added) (?:the|it)\b/i);
    expect(dataOf(outcome.text)).toMatchObject({ scheme: OPEN.scheme, proposal: 2, changes: ["Add question RoofAge"] });
    expect((await propose({ earlier: ["Add a"] })).outcome.line).toBe("Proposal 2 is open, from 2 of your messages");
  });

  it("says when the proposal has an issue, no Confirm, or an earlier proposal beside it", async () => {
    const { outcome } = await propose({}, { ...STATE, draft: 1 }, { ok: true, data: { ...PROPOSED, blocked: true, canConfirm: false } });
    expect(noteOf(outcome.text)).toContain("has an issue that blocks Confirm");
    expect(noteOf(outcome.text)).toContain("no Confirm in this session");
    expect(noteOf(outcome.text)).toContain('Proposal 1 is still in "This session"');
  });

  it.each<[string, ChatState, RegExp]>([
    ["no scheme", { environment: "dev", said: ["Add a page"] }, /No scheme is open/],
    ["the Published version", { ...STATE, scheme: { schemeId: 40001, name: "Synthetic homes", version: "published" } }, /open the Saved version/],
    ["work that the view must keep", { ...STATE, viewBlocked: "Made-up reason." }, /Made-up reason\./],
    ["a second proposal for one message", { ...STATE, proposed: 3 }, /Proposal 3 .*this message/],
    ["a typed yes beside an open proposal", { ...STATE, said: ["Add a page", "yes"], draft: 3 }, /typed yes does not confirm/],
  ])("does not run with %s", async (_name, state, reason) => {
    const { sent, outcome } = await propose({ earlier: ["Add a"] }, state);
    expect(sent).toEqual([]);
    expect(outcome).toMatchObject({ state: "refused", text: expect.stringMatching(reason) });
  });

  it("can follow a yes to a question of the chat when no proposal is open", async () => {
    expect((await propose({ earlier: ["Add a page"] }, { ...STATE, said: ["Add a page for barns", "yes"] })).sent).toEqual([["Add a page for barns"]]);
  });

  it("gives the reason of the page", async () => {
    const reason = (await propose({}, STATE, { ok: false, refused: "Made-up reason." })).outcome;
    expect(reason).toMatchObject({ state: "refused", line: "Made-up reason." });
    const failure = (await propose({}, STATE, { ok: false, what: "Made-up failure.", failure: { kind: "no-proposal" } })).outcome;
    expect(failure).toMatchObject({ state: "failed", line: "Made-up failure." });
  });

  it("says in its description what goes, and is the one tool of its class", () => {
    const tools = CHAT_TOOLS.filter((tool) => tool.class === "propose");
    expect(tools.map(({ name }) => name)).toEqual(["propose_scheme_change"]);
    expect(tools[0].description).toMatch(/words of the person/);
    expect(tools[0].description).toContain("a rule, an endorsement, a lookup, a rating, or a document");
  });
});

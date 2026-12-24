import { describe, expect, it, vi } from "vitest";
import { callFor, portsWith } from "../../../../test/chat-reads";
import { CHAT_TOOLS, runCall } from "../registry";
import type { ChatState, ChatViews } from "../tool";

// The tools for "Report a problem" and "Give feedback" (slice 13 Task 23). All texts are made up.

const STATE: ChatState = { environment: "dev" };
const WORDS = { wanted: "Export the scheme.", happened: "Nothing.", expected: "A file." };

function portsOf(views: Partial<ChatViews>) {
  const ports = portsWith({});
  return { ...ports, views: { ...ports.views, ...views } };
}
const openReport = (kept: boolean) => vi.fn<ChatViews["openReport"]>(async () => ({ ok: true, data: { kept } }));

describe("report_problem", () => {
  it("opens the report with the words of the model, and says that the person sends it", async () => {
    const open = openReport(false);
    const outcome = await runCall(callFor("report_problem", WORDS), STATE, portsOf({ openReport: open }));
    expect(open.mock.calls).toEqual([[WORDS]]);
    expect(outcome).toMatchObject({ state: "done", line: 'Opened "Report a problem" with a draft' });
    expect(outcome.text).toMatch(/person edits.*copies or downloads.*sends it to nobody/i);
  });

  it("says that the words of the person stay, and does not give them", async () => {
    const outcome = await runCall(callFor("report_problem", WORDS), STATE, portsOf({ openReport: openReport(true) }));
    expect(outcome).toMatchObject({ state: "done", line: 'Opened "Report a problem" and kept the words of the person' });
    expect(outcome.text).toContain("did not use your draft");
  });

  it("takes a part that the model does not know as an empty text", async () => {
    const open = openReport(false);
    await runCall(callFor("report_problem", { ...WORDS, expected: "" }), STATE, portsOf({ openReport: open }));
    expect(open.mock.calls[0][0].expected).toBe("");
  });

  it.each([
    ["a log line", { ...WORDS, log: "Made-up line" }],
    ["an environment", { ...WORDS, environment: "live" }],
    ["a missing part", { wanted: "A", happened: "B" }],
    ["another type", { ...WORDS, wanted: 1 }],
    ["no words", { wanted: " ", happened: "", expected: "" }],
    ["a text that is not valid Unicode", { ...WORDS, wanted: "\ud800" }],
  ])("refuses %s", async (_label, args) => {
    const open = openReport(false);
    expect((await runCall(callFor("report_problem", args), STATE, portsOf({ openReport: open }))).state).toBe("refused");
    expect(open).not.toHaveBeenCalled();
  });
});

describe("give_feedback", () => {
  it("opens the panel, and writes no file and no comment", async () => {
    const openFeedback = vi.fn<ChatViews["openFeedback"]>(async () => ({ ok: true, data: {} }));
    const outcome = await runCall(callFor("give_feedback", {}), STATE, portsOf({ openFeedback }));
    expect(openFeedback.mock.calls).toEqual([[]]);
    expect(outcome).toMatchObject({ state: "done", line: 'Opened "Give feedback"' });
    expect((await runCall(callFor("give_feedback", { comment: "Made-up" }), STATE, portsOf({ openFeedback }))).state).toBe("refused");
  });
});

it.each(["report_problem", "give_feedback"])("%s names the button when the scheme source is off", async (name) => {
  const outcome = await runCall(callFor(name, name === "report_problem" ? WORDS : {}), { ...STATE, shares: { scheme: 0, case: 0, submission: 0 } }, portsOf({}));
  expect(outcome.state).toBe("refused");
  expect(outcome.text).toContain(name === "report_problem" ? 'The person can press "Report a problem" below the message box.' : 'The person can press "Give feedback" below the message box.');
  expect(CHAT_TOOLS.find((tool) => tool.name === name)?.inAddress).toBeUndefined();
});

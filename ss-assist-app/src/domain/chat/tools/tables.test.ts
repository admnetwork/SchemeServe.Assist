import { describe, expect, it, vi } from "vitest";
import { callFor, portsWith } from "../../../../test/chat-reads";
import { runCall } from "../registry";
import type { ChatState, ChatViews } from "../tool";

// The tool that opens the export tables (slice 13 Task 46). All texts are made up.

const STATE: ChatState = { environment: "live", scheme: { schemeId: 40001, name: "Synthetic shops", version: "saved" } };

async function run(state: ChatState, args: unknown = {}, shown: Awaited<ReturnType<ChatViews["openPanel"]>> = { ok: true, data: { panel: "tables" } }) {
  const openPanel = vi.fn<ChatViews["openPanel"]>(async () => shown);
  const ports = portsWith({});
  return { openPanel, outcome: await runCall(callFor("open_export_tables", args), state, { ...ports, views: { ...ports.views, openPanel } }) };
}

describe("open_export_tables", () => {
  it("opens the panel only, and says that the person reads, picks, and downloads", async () => {
    const { openPanel, outcome } = await run(STATE);
    expect(openPanel.mock.calls).toEqual([["tables"]]);
    expect(outcome).toMatchObject({ state: "done", line: "Opened the export tables" });
    expect(outcome.text).toMatch(/you do not get the file.*The person presses "Read the scheme"/);
  });

  it("gives the reason of the page when the panel does not open", async () => {
    expect((await run(STATE, {}, { ok: false, refused: "Made-up reason." })).outcome).toMatchObject({ state: "refused", text: expect.stringContaining("Made-up reason.") });
  });

  it.each([
    ["no scheme is open", { environment: "dev" }, {}],
    ["the page is busy", { ...STATE, viewBlocked: "Made-up work." }, {}],
    ["the model picks an insurer", STATE, { insurer: 41 }],
  ] satisfies [string, ChatState, unknown][])("opens nothing when %s", async (_label, state, args) => {
    const { openPanel, outcome } = await run(state, args);
    expect(outcome.state).toBe("refused");
    expect(openPanel).not.toHaveBeenCalled();
  });
});

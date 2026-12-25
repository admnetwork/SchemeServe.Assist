import { afterEach, describe, expect, it, vi } from "vitest";
import { CAN_BUILD, canBuildText, cannotBuildText, PARTS_WITH_NO_CHANGE } from "./can-build";
import { OPS } from "./one-change";

// The text on what Assist can build follows the operations of the code (slice 13 Task 16).
it("has a place for each operation that the model can give", () => {
  expect(Object.keys(CAN_BUILD)).toEqual(expect.arrayContaining([...OPS]));
});

it("names the parts of a scheme that no operation changes", () => {
  expect(PARTS_WITH_NO_CHANGE).toEqual(["insurer", "rule", "endorsement", "lookup", "rating", "document"]);
  expect(cannotBuildText()).toBe("a new insurer on the scheme, a rule, an endorsement, a lookup, a rating, or a document");
});

it("names each change once, and nothing that is always blocked", () => {
  expect(canBuildText()).toMatch(/add a question.*change a system id/);
  expect(canBuildText()).not.toMatch(/clear|rule\b|endorsement|add an insurer/);
  expect(canBuildText()).toContain("set the insurer of a risk group");
});

// One switch changes the proposal of the page, the system text, the tool, and the help (slice 13 Task 22).
describe("the switch for the add of an insurer", () => {
  afterEach(() => {
    vi.doUnmock("./add-insurer-available");
    vi.resetModules();
  });

  it.each([true, false])("gives the same answer in each text when it is %s", async (available) => {
    vi.resetModules();
    vi.doMock("./add-insurer-available", () => ({ ADD_INSURER_AVAILABLE: available }));
    const build = await import("./can-build");
    const { CHAT_SYSTEM_TEXT } = await import("../../worker/prompts/chat");
    const { CHAT_TOOLS } = await import("../chat/registry");
    const { HELP } = await import("../chat/help");
    const tool = CHAT_TOOLS.find(({ name }) => name === "propose_scheme_change")!.description;
    const can = "add an insurer of the account to the scheme";
    const cannot = "a new insurer on the scheme";
    const where = "The person adds the insurer in SchemeServe, outside Assist.";
    expect([build.canBuildText(), CHAT_SYSTEM_TEXT, tool].map((text) => text.includes(can))).toEqual([available, available, available]);
    expect([build.cannotBuildText(), CHAT_SYSTEM_TEXT, tool, HELP["not-in-assist"].person!].map((text) => text.includes(cannot))).toEqual([!available, !available, !available, !available]);
    expect([CHAT_SYSTEM_TEXT, HELP.change.person!].map((text) => text.includes(where))).toEqual([!available, !available]);
    // No empty part stays in a text.
    for (const text of [CHAT_SYSTEM_TEXT, HELP.change.person!]) expect(text).not.toMatch(/undefined| {2}| $/m);
  });
});

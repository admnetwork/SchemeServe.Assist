import { afterEach, expect, it, vi } from "vitest";

// The switch for the add of an insurer, in the system text (slice 13 Task 22). can-build.test.ts in src/domain/change/ has the other texts.
const SWITCH = "../../domain/change/add-insurer-available";

afterEach(() => {
  vi.doUnmock(SWITCH);
  vi.resetModules();
});

it.each([true, false])("the system text follows the switch when it is %s", async (available) => {
  vi.resetModules();
  vi.doMock(SWITCH, () => ({ ADD_INSURER_AVAILABLE: available }));
  const { CHAT_SYSTEM_TEXT } = await import("./chat");
  expect(CHAT_SYSTEM_TEXT.includes("add an insurer of the account to the scheme")).toBe(available);
  expect(CHAT_SYSTEM_TEXT.includes("a new insurer on the scheme")).toBe(!available);
  expect(CHAT_SYSTEM_TEXT.includes("The person adds the insurer in SchemeServe, outside Assist.")).toBe(!available);
  // No empty part stays in the text.
  expect(CHAT_SYSTEM_TEXT).not.toMatch(/undefined| {2}| $/m);
});

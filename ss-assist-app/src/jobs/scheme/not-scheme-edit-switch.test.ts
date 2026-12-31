import { afterEach, expect, it, vi } from "vitest";

const SWITCH = "../../domain/change/add-insurer-available";
afterEach(() => {
  vi.doUnmock(SWITCH);
  vi.resetModules();
});

it.each([true, false])("the text for another request follows the insurer switch when it is %s", async (available) => {
  vi.resetModules();
  vi.doMock(SWITCH, () => ({ ADD_INSURER_AVAILABLE: available }));
  const { NOT_SCHEME_EDIT_TEXT } = await import("./not-scheme-edit");
  expect(NOT_SCHEME_EDIT_TEXT.other.includes("the insurers of the scheme")).toBe(available);
  expect(NOT_SCHEME_EDIT_TEXT.other).toMatch(/an option, .*or the insurer of a risk group\.$/);
});

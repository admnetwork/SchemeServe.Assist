import { describe, expect, it } from "vitest";
import { isShortYes, isTypedConfirm } from "./typed-confirm";
import { cpuTimer } from "../../test/cpu-time";

describe("a short yes", () => {
  it.each(["yes", "OK.", "yes please", "Yes, please!", "ok thanks", "go on", "yes, go on", "sounds good", "carry on please"])("is %s", (text) => {
    expect(isShortYes(text)).toBe(true);
  });

  it.each(["yes, and make it required", "Please add a page", "go on the first page", "ok but not required", "1", ""])("is not %s", (text) => {
    expect(isShortYes(text)).toBe(false);
  });

  it("does not change what the other views take as a typed confirmation", () => {
    expect(isTypedConfirm("yes please")).toBe(false);
  });
});

it("reads a very long text in a short time", () => {
  const start = cpuTimer();
  for (const text of [`yes${" ".repeat(20_000)}x`, `${" ,".repeat(20_000)}please x`]) expect(isShortYes(text)).toBe(false);
  expect(start()).toBeLessThan(200);
  expect(isShortYes(`yes${" ".repeat(200)}please`)).toBe(true);
});

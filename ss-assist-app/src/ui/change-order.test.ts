import { describe, expect, it } from "vitest";
import { droppedText, orderNote, saveDropReason } from "./change-order";
import { RUNNER_TEXT } from "./useConfirm";

// The plain words for changes in order. Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 23.

describe("orderNote", () => {
  it("gives no note for a request with one change", () => {
    expect(orderNote(1, 1)).toBeUndefined();
  });

  it("says that more changes follow on each change before the last", () => {
    const next = "Assist shows the next change after you confirm this one and the save passes.";
    expect(orderNote(1, 2)).toEqual({ id: "scheme-edit:order", title: "Change 1 of 2", reason: next, blocking: false });
    expect(orderNote(2, 3)).toEqual({
      id: "scheme-edit:order",
      title: "Change 2 of 3",
      reason: `Assist made this change from the set that the save of change 1 of 3 returned. ${next}`,
      blocking: false,
    });
  });

  it("says that the last change is the last one, and where it comes from", () => {
    expect(orderNote(2, 2)).toEqual({
      id: "scheme-edit:order",
      title: "Change 2 of 2",
      reason: "Assist made this change from the set that the save of change 1 of 2 returned. This is the last change of your request.",
      blocking: false,
    });
  });
});

describe("droppedText", () => {
  it("names the one change that did not run", () => {
    expect(droppedText("The save of change 1 of 2 failed.", 1, 2)).toBe("The save of change 1 of 2 failed. Assist did not make change 2 of 2.");
  });

  it("names the range of the changes that did not run", () => {
    expect(droppedText("You opened another scheme or version.", 1, 3)).toBe("You opened another scheme or version. Assist did not make changes 2 to 3 of 3.");
  });
});

describe("saveDropReason", () => {
  it.each([
    [{ n: 1, state: "failed" as const }, "The save of change 1 of 2 failed."],
    [{ n: 1, state: "not run" as const, message: "The saved set changed after the load." }, "The save of change 1 of 2 did not run."],
    [{ n: 1, state: "not run" as const, message: RUNNER_TEXT.leftOut }, "You left out the save of change 1 of 2."],
    [{ n: 1, state: "outcome unknown" as const }, "Assist does not know if the save of change 1 of 2 landed."],
    [{ n: 1, state: "held" as const }, "The save of change 1 of 2 did not finish."],
    [undefined, "The save of change 1 of 2 did not finish."],
  ])("gives the reason for the step result %o", (result, reason) => {
    expect(saveDropReason(result, 1, 2)).toBe(reason);
  });
});

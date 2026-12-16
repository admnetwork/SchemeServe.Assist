import { describe, expect, it } from "vitest";
import type { OneChange } from "../domain/change/one-change";
import type { QuestionSet } from "../domain/question-set/types";
import { droppedText, holdDecision, ORDER_TEXT, orderNote, runDecision, saveDropReason, savedDetail } from "./change-order";
import type { PlainChange, PlainItem } from "./plain-change";
import { RUNNER_TEXT } from "./useConfirm";

// The plain words for changes in order. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 23.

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

describe("orderNote after a change that needed no save", () => {
  it("says that the change uses the same question set as the change before it", () => {
    expect(orderNote(2, 2, false)?.reason).toBe(
      "Assist made this change from the same question set as change 1 of 2. This is the last change of your request.",
    );
  });
});

// The note says what Assist does next: hold, skip, or drop (the re-review of Task 23).
describe("orderNote with the decision", () => {
  it("keeps the text about the next change for a hold", () => {
    expect(orderNote(1, 2, true, "hold")?.reason).toBe("Assist shows the next change after you confirm this one and the save passes.");
  });

  it("says that the next change shows now for a skip", () => {
    expect(orderNote(1, 2, true, "skip")?.reason).toBe("This change needs no save, so Assist shows the next change now.");
  });

  it("says that the later changes get no proposal for a drop", () => {
    expect(orderNote(2, 3, true, "drop")?.reason).toBe(
      "Assist made this change from the set that the save of change 1 of 3 returned. Assist does not make a proposal for the later changes. The conversation says why.",
    );
  });

  it("says that it is the last change for the last change, whatever the decision", () => {
    expect(orderNote(2, 2, true, "drop")?.reason).toBe(
      "Assist made this change from the set that the save of change 1 of 2 returned. This is the last change of your request.",
    );
  });
});

describe("holdDecision", () => {
  const ready = { environment: "dev", readOnly: false, applies: true, steps: 2, blocked: false, n: 1, of: 2 };

  it("keeps the later changes for a proposal that the person can confirm", () => {
    expect(holdDecision(ready)).toEqual({ kind: "hold" });
  });

  it("drops the later changes on live", () => {
    expect(holdDecision({ ...ready, environment: "live", readOnly: true, steps: 0 })).toEqual({ kind: "drop", reason: "Live is read-only." });
  });

  it("drops the later changes in a read-only session", () => {
    expect(holdDecision({ ...ready, readOnly: true })).toEqual({ kind: "drop", reason: "This session is read-only." });
  });

  it("drops the later changes when the change does not apply", () => {
    expect(holdDecision({ ...ready, applies: false, steps: 0 })).toEqual({ kind: "drop", reason: "Change 1 of 2 does not apply to the question set." });
  });

  it("goes on at once after a change that needs no save", () => {
    expect(holdDecision({ ...ready, steps: 0 })).toEqual({ kind: "skip" });
  });

  it("drops the later changes when an issue blocks sign-off", () => {
    expect(holdDecision({ ...ready, blocked: true })).toEqual({ kind: "drop", reason: "Change 1 of 2 has an issue that blocks sign-off." });
  });

  it("drops the later changes for a blocked change with no steps, and does not go on", () => {
    expect(holdDecision({ ...ready, steps: 0, blocked: true })).toEqual({ kind: "drop", reason: "Change 1 of 2 has an issue that blocks sign-off." });
  });
});

describe("runDecision", () => {
  const base = { next: "open" as const, baseOpen: false, olderBase: false, baseReason: () => "BASE", n: 1, of: 2 };

  it("goes on when step 1 is done and the returned set is the open base", () => {
    expect(runDecision({ ...base, save: { state: "done" } })).toEqual({ kind: "next" });
  });

  it("drops the later changes when the person left out step 1", () => {
    expect(runDecision({ ...base, next: "none", baseOpen: true, save: { state: "not run", message: RUNNER_TEXT.leftOut } })).toEqual({
      kind: "drop",
      saved: false,
      reason: "You left out the save of change 1 of 2.",
    });
  });

  it("goes on when step 2 is done or left out", () => {
    expect(runDecision({ ...base, save: { state: "done" }, publish: { state: "done" } })).toEqual({ kind: "next" });
    expect(runDecision({ ...base, save: { state: "done" }, publish: { state: "not run", message: RUNNER_TEXT.leftOut } })).toEqual({ kind: "next" });
  });

  it.each<[string, { state: "failed" | "outcome unknown" | "not run"; message?: string }, string]>([
    ["failed", { state: "failed" }, "The publish of change 1 of 2 failed."],
    ["outcome unknown", { state: "outcome unknown" }, "Assist does not know if the publish of change 1 of 2 landed."],
    ["not run", { state: "not run", message: "x" }, "The publish of change 1 of 2 did not run."],
  ])("says that the save passed, then drops the later changes, when an included step 2 is %s", (_name, publish, reason) => {
    expect(runDecision({ ...base, save: { state: "done" }, publish })).toEqual({ kind: "drop", saved: true, reason });
  });

  // Slice 15 Task 13: on a hidden scheme, Publish is the last step. A failed step before it stops Publish, and the reason
  // names that step.
  it("names the step that did not finish when a step before Publish stopped it", () => {
    const publish = { state: "not run" as const, message: RUNNER_TEXT.dependsOn(2) };
    expect(runDecision({ ...base, save: { state: "done" }, publish, stoppedAt: { step: 2, name: "rules" } })).toEqual({
      kind: "drop",
      saved: true,
      reason: "Step 2, rules, of change 1 of 2 did not finish, so Assist did not publish.",
    });
  });

  it("says that the save passed, then why, when the open base changed during the save", () => {
    expect(runDecision({ ...base, next: "none", save: { state: "done" } })).toEqual({ kind: "drop", saved: true, reason: "BASE" });
    expect(runDecision({ ...base, next: "replaced", save: { state: "done" } })).toEqual({ kind: "drop", saved: true, reason: "BASE" });
  });

  it("says that Assist could not read the returned set when the base did not change", () => {
    expect(runDecision({ ...base, next: "none", baseOpen: true, save: { state: "done" } })).toEqual({
      kind: "drop",
      saved: true,
      reason: "Assist could not read the set that the save of change 1 of 2 returned.",
    });
  });

  it("gives the reason of the base change when step 1 did not run because of an older base", () => {
    expect(runDecision({ ...base, next: "none", olderBase: true, save: { state: "not run", message: "x" } })).toEqual({ kind: "drop", saved: false, reason: "BASE" });
  });
});

describe("droppedText", () => {
  it("names the one change that did not run", () => {
    expect(droppedText("The save of change 1 of 2 failed.", 1, 2)).toBe("The save of change 1 of 2 failed. Assist did not make a proposal for change 2 of 2.");
  });

  it("names the range of the changes that did not run", () => {
    expect(droppedText("You opened the scheme again, or another scheme or version.", 1, 3)).toBe(
      "You opened the scheme again, or another scheme or version. Assist did not make a proposal for changes 2 to 3 of 3.",
    );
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

// The saved line of each change of a request. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 7.
// Each part comes from the plain words of the proposal, which come from the diff of the saved proposal.
function plainOf(page: string, ...items: PlainItem[]): PlainChange {
  return { groups: [{ page, items }], pages: 1, questions: items.length };
}

function item(fields: Partial<PlainItem> & Pick<PlainItem, "kind" | "action" | "subject">): PlainItem {
  return { text: "", rows: [], details: [], ...fields };
}

const TYPE_CHANGE: OneChange = { op: "update-question", formName: "PackageAdjustmentYN", field: "controlType", value: "Text" };

describe("ORDER_TEXT.saved", () => {
  it("names the change number and the saved change", () => {
    expect(ORDER_TEXT.saved(15, 16, 17, "Package adjustment (PackageAdjustmentYN) on Commercial Adjustments, Type: Yes/No to Text")).toBe(
      "Saved change 15 of 16 (proposal 17): Package adjustment (PackageAdjustmentYN) on Commercial Adjustments, Type: Yes/No to Text.",
    );
  });
});

describe("savedDetail", () => {
  it("names the question, its label, the page, and the field change", () => {
    const plain = plainOf(
      "Commercial Adjustments",
      item({ kind: "change", action: "Change question", subject: "Package adjustment (PackageAdjustmentYN)", rows: [{ label: "Type", before: "Yes/No", after: "Text" }] }),
    );
    expect(savedDetail({ plain, change: TYPE_CHANGE })).toBe("Package adjustment (PackageAdjustmentYN) on Commercial Adjustments, Type: Yes/No to Text");
  });

  it("counts the other field changes of the question", () => {
    const rows = [
      { label: "Type", before: "Yes/No", after: "Text" },
      { label: "Options", before: "Yes, No", after: "none" },
    ];
    const plain = plainOf("Cover", item({ kind: "change", action: "Change question", subject: "Flood (FloodYN)", rows }));
    expect(savedDetail({ plain, change: TYPE_CHANGE })).toBe("Flood (FloodYN) on Cover, Type: Yes/No to Text, and 1 more field change");
  });

  it("names a column as <question>_<column> with the column text, and leaves the column out of the field label", () => {
    const set = {
      questionPages: [
        {
          questionPageId: "PageVehicles",
          questions: [{ formName: "Vehicles", controlType: "MultiPage", columns: [{ formName: "Towing", text: "Towing a trailer?" }] }],
        },
      ],
    } as unknown as QuestionSet;
    const change: OneChange = { op: "update-column", formName: "Vehicles", column: "Towing", field: "controlType", value: "Text" };
    const plain = plainOf(
      "Vehicles",
      item({ kind: "change", action: "Change question", subject: "Vehicles (Vehicles)", rows: [{ label: "Column Towing: Type", before: "Yes/No", after: "Text" }] }),
    );
    expect(savedDetail({ plain, change, set })).toBe("Towing a trailer? (Vehicles_Towing) on Vehicles, Type: Yes/No to Text");
  });

  it("says that a page was added, with no page after it", () => {
    const plain = plainOf("Claims", item({ kind: "add", action: "Add page", subject: "Claims" }));
    expect(savedDetail({ plain, change: null })).toBe("added page Claims");
  });

  it("says that a question was added, and names its page", () => {
    const plain = plainOf("Claims", item({ kind: "add", action: "Add question", subject: "Any claims? (ClaimsYN)" }));
    expect(savedDetail({ plain, change: null })).toBe("added question Any claims? (ClaimsYN) on Claims");
  });

  it("says that an insurer was added, with no field rows", () => {
    const plain = plainOf("The scheme", item({ kind: "add", action: "Add insurer", subject: "Acme Insurance", rows: [{ label: "Insurers", before: "None", after: "Acme Insurance" }] }));
    expect(savedDetail({ plain, change: null })).toBe("added insurer Acme Insurance");
  });

  it("names the risk group and its field change", () => {
    const plain = plainOf(
      "Risk groups",
      item({ kind: "change", action: "Change risk group", subject: "Property", rows: [{ label: "Default insurer", before: "Not set", after: "Acme Insurance" }] }),
    );
    expect(savedDetail({ plain, change: null })).toBe("changed risk group Property, Default insurer: Not set to Acme Insurance");
  });

  it("gives the detail line of a change with no field rows", () => {
    const plain = plainOf("Cover", item({ kind: "change", action: "Change question", subject: "Cover (Cover)", details: ["The order of the options changes."] }));
    expect(savedDetail({ plain, change: null })).toBe("Cover (Cover) on Cover, the order of the options changed");
  });

  it("counts the other changes of a change with more than one card", () => {
    const plain: PlainChange = {
      groups: [
        { page: "Claims", items: [item({ kind: "add", action: "Add page", subject: "Claims" })] },
        { page: "Other", items: [item({ kind: "remove", action: "Remove question", subject: "Old (Old)" })] },
      ],
      pages: 2,
      questions: 1,
    };
    expect(savedDetail({ plain, change: null })).toBe("added page Claims, and 1 more change");
  });

  it("names the change from its op when the proposal has no plain words", () => {
    expect(savedDetail({ change: TYPE_CHANGE })).toBe("changed question PackageAdjustmentYN");
  });

  it("names a change to the question set once", () => {
    const plain = plainOf(
      "The question set",
      item({ kind: "change", action: "Change the question set", subject: "The question set", details: ["The order of the pages changes."] }),
    );
    expect(savedDetail({ plain, change: null })).toBe("changed the question set, the order of the pages changed");
  });
});

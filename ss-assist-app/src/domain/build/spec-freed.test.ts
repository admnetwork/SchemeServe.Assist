import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, correction, fieldOf, kennel, q, rows, when } from "../../../test/spec-kennel";
import { conditionRecords, type SpecBuild } from "./spec-build";
import type { Checklist } from "./spec-checklist";
import { compareBuild } from "./spec-compare";
import { applyCorrection, parseCorrectionReply, sendableFaults } from "./spec-correct";
import { recordCorrection, startCorrections } from "./spec-correct-loop";
import { FREED_TEXT, setRequired } from "./spec-required";

// A correction that removes a question also removes the conditions on it. The question that such a condition hid then shows in every
// quote. All values are synthetic.

const NAME = "K2 | Kennel name | Text | Yes | ";
const GATE = q("AlarmYN", "Is there a burglar alarm?", "YesNo");
const ALARM = kennel({ operations: [GATE, q("AlarmType", "Alarm type"), q("KennelName", "Kennel name")], conditions: [when("AlarmYN", ["Yes"], "AlarmType")] });

function correct(checklist: Checklist, from: SpecBuild, reply: object) {
  const { build } = setRequired(from, checklist);
  const parsed = parseCorrectionReply(correction(reply));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return applyCorrection({ build, checklist, sectionId: "section-1", faults: sendableFaults(compareBuild(checklist, build), "section-1"), reply: parsed.reply });
}

describe("a question that loses its condition, because the correction removes the question of the condition", () => {
  it.each([
    ["a condition that code only suspects", rows("K1 | Alarm type | Text | Yes | If there is a burglar alarm", NAME)],
    ["no required setting", rows("K1 | Alarm type | Text | | ", NAME)],
    ["no row that code can read", rows("K1 | Kennel name | Text | Yes | ")],
  ])("becomes optional, and the person can see it, with %s", (_, body) => {
    const checklist = checklistOf(body);
    const { build, required, notKept } = correct(checklist, ALARM, { remove: ["AlarmYN"] });
    expect(notKept).toBeNull();
    expect(fieldOf(build, "AlarmYN")).toBeUndefined();
    expect(fieldOf(build, "AlarmType")!.required).toBe(false);
    expect(required).toEqual([expect.objectContaining({ sectionId: "section-1", name: "AlarmType", text: "Alarm type", required: false, note: FREED_TEXT })]);
    expect(setRequired(build, checklist).changes).toEqual([]);
  });

  it("stays required when the specification asks for it in every case", () => {
    const { build, required } = correct(checklistOf(rows("K1 | Alarm type | Text | Yes | ", NAME)), ALARM, { remove: ["AlarmYN"] });
    expect(fieldOf(build, "AlarmType")!.required).toBe(true);
    expect(required).toEqual([]);
  });

  it("stays required when another condition still shows it", () => {
    const from = kennel({ operations: [GATE, q("GuardedYN", "Is the site guarded?", "YesNo"), q("AlarmType", "Alarm type"), q("KennelName", "Kennel name")], conditions: [when("AlarmYN", ["Yes"], "AlarmType"), when("GuardedYN", ["Yes"], "AlarmType")] });
    const { build } = correct(checklistOf(rows("K1 | Alarm type | Text | | ", NAME, "K3 | Is the site guarded? | Yes/No | Yes | ")), from, { remove: ["AlarmYN"] });
    expect(conditionRecords(build).map(({ target, question }) => [target, question])).toEqual([["AlarmType", "GuardedYN"]]);
    expect(fieldOf(build, "AlarmType")!.required).toBe(true);
  });

  it("becomes optional in a table too", () => {
    const pens = addTable("PageKennel", "Pens", [], { text: "Pens", columns: [item("Size", { text: "Pen size", required: true })] });
    const from = kennel({ operations: [GATE, q("KennelName", "Kennel name"), pens], conditions: [when("AlarmYN", ["Yes"], "Pens_Size")] });
    const { build, notKept } = correct(checklistOf(rows("K1 | Pen size | Text | | ", NAME)), from, { remove: ["AlarmYN"] });
    expect(notKept).toBeNull();
    expect(fieldOf(build, "Pens_Size")!.required).toBe(false);
  });

  it("becomes optional when the reply adds the question again with other words and no condition", () => {
    const from = kennel({ operations: [q("ExoticYN", "Any unusual pets held", "YesNo"), q("Species", "Species"), q("KennelName", "Kennel name")], conditions: [when("ExoticYN", ["Yes"], "Species")] });
    const checklist = checklistOf(rows("K1 | Do you keep exotic animals on site? | Yes/No | Yes | ", NAME, "K3 | Species | Text | | "));
    const { build, changes } = correct(checklist, from, { remove: ["ExoticYN"], operations: [q("Exotic2YN", "Do you keep exotic animals on site?", "YesNo")] });
    expect(fieldOf(build, "Exotic2YN")).toBeDefined();
    expect(fieldOf(build, "Species")!.required).toBe(false);
    expect(changes).toContainEqual(expect.objectContaining({ kind: "condition", name: "Species", after: null }));
  });

  // With required false in the reply, code first sets the question to required. The removal then sets it back to the setting of the reply.
  it.each([true, false])("is in the changes that the person sees, when the reply of the section gives required %s", (required) => {
    const from = kennel({ operations: [GATE, q("AlarmType", "Alarm type", "Text", { required }), q("KennelName", "Kennel name")], conditions: [when("AlarmYN", ["Yes"], "AlarmType")] });
    const checklist = checklistOf(rows("K1 | Alarm type | Text | Yes | Always required, even if there is no alarm", NAME));
    const start = startCorrections(from, checklist);
    expect(fieldOf(start.build, "AlarmType")!.required).toBe(true);
    const parsed = parseCorrectionReply(correction({ remove: ["AlarmYN"] }));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    const after = recordCorrection(start, { reply: parsed.reply }, 1);
    expect(fieldOf(after.build, "AlarmType")!.required).toBe(false);
    expect(after.required).toEqual([expect.objectContaining({ name: "AlarmType", required: false, note: FREED_TEXT })]);
  });
});

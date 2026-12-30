import { describe, expect, it } from "vitest";
import { addTable, item } from "../../../test/spec-build";
import { checklistOf, correction, kennel, list, q, rows, version, when } from "../../../test/spec-kennel";
import { parseCorrectionReply } from "./spec-correct";
import { recordCorrection, startCorrections, type CorrectionState } from "./spec-correct-loop";
import { nowInBuild } from "./spec-old-note";

// The note of a section from before a correction (slice 11 Task 33). Synthetic values only.

const BODIES = [
  rows("K1 | Does the kennel board dogs? | Yes/No | Yes | ", "K2 | Alarm type | Dropdown | Yes | None, monitored"),
  `${rows("K3 | Monitoring firm | Text | Conditional | If K2 is Monitored", "K4 | Kennel name | Text | No | ")}`,
  `${rows("K5 | Name of the dog | Text | Yes | ")}\nShow the table only if K1 is Yes.\n`,
];
const DOGS = addTable("PageKennel", "Dogs", [], { text: "Dogs", controlType: "TableControl", required: false, columns: [item("DogName", { text: "Name of the dog", required: false })] });
const start = () => startCorrections(kennel({ operations: [q("BoardsDogs", "Does the kennel board dogs?", "YesNo"), q("AlarmType", "Alarm type", "DropDown", list("None", "Monitored"))] }, { operations: [q("FirmName", "Monitoring firm"), q("KennelName", "Kennel name", "Text", { required: false }), q("Fax", "Fax line")] }, { operations: [DOGS] }), checklistOf(...BODIES));
function answer(state: CorrectionState, fields: object): CorrectionState {
  const parsed = parseCorrectionReply(correction(fields));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordCorrection(state, { reply: parsed.reply }, 1000);
}
const done = () => answer(answer(start(), { conditions: [when("AlarmType", ["Monitored"], "FirmName")], remove: ["Fax"] }), { conditions: [when("BoardsDogs", ["Yes"], "Dogs")] });
const FIRM = { text: "Monitoring firm", shows: '"Alarm type" is Monitored' };
const TABLE = { text: "Dogs", shows: '"Does the kennel board dogs?" is Yes' };

describe("nowInBuild", () => {
  it.each(["The condition on K3 is not built.", "FirmName is added with no condition.", "'Monitoring firm' shows for every answer.", "The set so far has no question for the alarm, so monitoring firm always shows."])("gives the condition that the build has now for a question that the note names: %s", (note) => {
    expect(nowInBuild(note, "section-2", done())).toMatchObject([FIRM]);
  });

  it.each(["This table shows for every quote.", "The table should show only when BoardsDogs is Yes. That question is not in the set so far."])("knows the one table of the section without its name: %s", (note) => {
    expect(nowInBuild(note, "section-3", done())).toMatchObject([TABLE]);
  });

  it("names a question that a correction took out", () => {
    expect(nowInBuild("The fax line is not in the specification.", "section-2", done())).toEqual([{ name: "Fax", text: "Fax line", isRemoved: true }]);
  });

  it("gives the setting, the type, and the answers of a question that a correction changed", () => {
    const body = rows("K1 | Alarm type | Dropdown | Yes | None, monitored");
    const state = answer(startCorrections(kennel({ operations: [q("AlarmType", "Alarm type", "DropDown", { ...list("None", "Linked"), required: false })] }), checklistOf(body)), { questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Monitored")] });
    expect(nowInBuild("AlarmType has no answers in the text, and it is optional.", "section-1", state)).toEqual([{ name: "AlarmType", text: "Alarm type", type: "DropDown", options: ["None", "Monitored"], required: true }]);
  });

  it("gives nothing for a question with no change, and for a change that the note does not name", () => {
    expect(nowInBuild("KennelName is optional.", "section-2", done())).toEqual([]);
    expect(nowInBuild("The referral is a rule.", "section-2", done())).toEqual([]);
    // K30 is another question, and "the table" of another section is not this one.
    expect(nowInBuild("K30 is not built. The table is there.", "section-2", done())).toEqual([]);
  });

  it.each(["Dogs_ChipType has no answers.", "The column ChipType has no answers.", "Dogs_ChipType (a list) is open."])("finds a column by its full name and by its short name: %s", (note) => {
    const body = rows("K1 | Type of chip | Dropdown | No | None, glass");
    const table = addTable("PageKennel", "Dogs", [], { text: "Dogs", controlType: "MultiPage", columns: [item("ChipType", { text: "Type of chip", controlType: "DropDown", required: false, ...list("None", "Steel") })] });
    const state = answer(startCorrections(kennel({ operations: [table] }), checklistOf(body)), { questions: [version("Dogs_ChipType", "Type of chip", "DropDown", "None", "Glass")] });
    expect(nowInBuild(note, "section-1", state)).toEqual([{ name: "Dogs_ChipType", text: "Type of chip", type: "DropDown", options: ["None", "Glass"] }]);
  });

  it("has only the setting that code changed while no correction built the condition", () => {
    expect(nowInBuild("The condition on K3 is not built.", "section-2", start())).toEqual([{ name: "FirmName", text: "Monitoring firm", required: false }]);
  });
});

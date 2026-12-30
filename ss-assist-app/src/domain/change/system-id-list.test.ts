import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { isListOnly, modelRequest, readSystemIdList } from "./system-id-list";

// The list reader of slice 15. Spec: docs/specs/doing/slice-15-system-id-change.md, "The list reader".
// Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 4. All names are synthetic.

// Page 1: the Text questions HomeAdress and PostCde, and a MultiPage Premises with the columns FloorAera and Bilding.
// Page 2: the Text questions VehicelMake, NoNoNumber, and Post-Code, and a DvlaLookup Car with its part names, such as
// Car_Registration.
function listSet(): QuestionSet {
  return setWithPages(
    [question("HomeAdress", "Text"), question("PostCde", "Text"), question("Premises", "MultiPage", [column("FloorAera", "Text"), column("Bilding", "Text")])],
    [question("VehicelMake", "Text"), question("NoNoNumber", "Text"), question("Post-Code", "Text"), question("Car", "DvlaLookup")],
  );
}

// A request on one line, in the form of the request of 2026-12-14 ("SystemId - OldName => NewName", separated by
// spaces), with synthetic names. Two items name a column.
const ONE_LINE =
  "HomeAdress - Adress => Address PostCde - Cde => Code Premises_FloorAera - Aera => Area VehicelMake - Vehicel => Vehicle Premises_Bilding - Bilding => Building";

describe("readSystemIdList, the items", () => {
  it("reads each item of a request on one line and gives one change for each item", () => {
    const list = readSystemIdList(ONE_LINE, listSet());
    expect(list.items).toHaveLength(5);
    expect(list.changes).toEqual([
      { op: "change-system-id", formName: "HomeAdress", newName: "HomeAddress" },
      { op: "change-system-id", formName: "PostCde", newName: "PostCode" },
      { op: "change-system-id", formName: "Premises", column: "FloorAera", newName: "FloorArea" },
      { op: "change-system-id", formName: "VehicelMake", newName: "VehicleMake" },
      { op: "change-system-id", formName: "Premises", column: "Bilding", newName: "Building" },
    ]);
    expect(list.problems).toEqual([]);
    expect(list.notes).toEqual([]);
    expect(list.rest).toBe("");
  });

  it("reads the items on separate lines", () => {
    const request = "HomeAdress - Adress => Address\nPremises_Bilding - Bilding => Building\r\nPostCde - Cde => Code\n";
    const list = readSystemIdList(request, listSet());
    expect(list.changes).toEqual([
      { op: "change-system-id", formName: "HomeAdress", newName: "HomeAddress" },
      { op: "change-system-id", formName: "Premises", column: "Bilding", newName: "Building" },
      { op: "change-system-id", formName: "PostCde", newName: "PostCode" },
    ]);
    expect(list.rest).toBe("");
  });

  it("gives the new system id of the column itself for a column item, not the question part", () => {
    const list = readSystemIdList("Premises_FloorAera - FloorAera => FloorArea", listSet());
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "Premises", column: "FloorAera", newName: "FloorArea" }]);
  });

  it("gives no item and no change for a request with no item", () => {
    const list = readSystemIdList("Make the post code optional.", listSet());
    expect(list.items).toEqual([]);
    expect(list.changes).toEqual([]);
    expect(isListOnly(list)).toBe(false);
  });
});

describe("readSystemIdList, the items that do not give a change", () => {
  it("blocks an item whose system id is not in the set", () => {
    const list = readSystemIdList("MissingName - Missing => Found PostCde - Cde => Code", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-not-found", item: 1, systemId: "MissingName" }]);
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "PostCde", newName: "PostCode" }]);
  });

  it("blocks an item whose old text is not in the system id", () => {
    const list = readSystemIdList("PostCde - Cod => Code", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-old-missing", item: 1, systemId: "PostCde", old: "Cod" }]);
    expect(list.changes).toEqual([]);
  });

  it("compares the old text with case", () => {
    const list = readSystemIdList("PostCde - cde => Code", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-old-missing", item: 1, systemId: "PostCde", old: "cde" }]);
  });

  it("blocks an item whose old text occurs two times in the system id", () => {
    const list = readSystemIdList("NoNoNumber - No => Yes", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-old-repeated", item: 1, systemId: "NoNoNumber", old: "No" }]);
    expect(list.changes).toEqual([]);
  });

  it("blocks an item whose old text equals its new text but is not in the system id", () => {
    const list = readSystemIdList("PostCde - Cod => Cod", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-old-missing", item: 1, systemId: "PostCde", old: "Cod" }]);
    expect(list.notes).toEqual([]);
  });

  it("blocks an item whose new text has a character that is not a letter, a digit, or an underscore", () => {
    const list = readSystemIdList("PostCde - Cde => Co-de", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-bad-new-text", item: 1, systemId: "PostCde", replacement: "Co-de" }]);
    expect(list.changes).toEqual([]);
  });

  it("blocks a column item whose new text has a character that is not allowed", () => {
    const list = readSystemIdList("Premises_FloorAera - Aera => Ar.ea", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-bad-new-text", item: 1, systemId: "Premises_FloorAera", replacement: "Ar.ea" }]);
  });

  it("does not block an existing system id with another character when the new text has only allowed characters", () => {
    const list = readSystemIdList("Post-Code - Code => Zip", listSet());
    expect(list.problems).toEqual([]);
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "Post-Code", newName: "Post-Zip" }]);
  });

  it("blocks an item whose new text is empty after the full stop is removed", () => {
    const list = readSystemIdList("PostCde - Cde => .", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-empty-new-text", item: 1, systemId: "PostCde" }]);
    expect(list.changes).toEqual([]);
  });

  it("blocks an item on a part name that SchemeServe makes, and names the system id that it comes from", () => {
    const list = readSystemIdList("Car_Registration - Registration => Plate", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-generated", item: 1, systemId: "Car_Registration", owner: "Car" }]);
    expect(list.changes).toEqual([]);
  });

  it("gives a note and no change for an item whose old text equals its new text", () => {
    const list = readSystemIdList("PostCde - Cde => Cde HomeAdress - Adress => Address", listSet());
    expect(list.notes).toEqual([{ kind: "system-id-list-same", item: 1, systemId: "PostCde", old: "Cde" }]);
    expect(list.problems).toEqual([]);
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "HomeAdress", newName: "HomeAddress" }]);
  });

  it("blocks a column item whose old text is in the question part of the system id", () => {
    const list = readSystemIdList("Premises_FloorAera - Premises => Site", listSet());
    expect(list.problems).toEqual([{ kind: "system-id-list-old-in-question", item: 1, systemId: "Premises_FloorAera", old: "Premises", question: "Premises" }]);
    expect(list.changes).toEqual([]);
  });
});

describe("readSystemIdList, the forms of an item", () => {
  it("does not put a full stop at the end of an item into the new system id", () => {
    const list = readSystemIdList("PostCde - Cde => Code.", listSet());
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "PostCde", newName: "PostCode" }]);
    expect(isListOnly(list)).toBe(true);
  });

  it("does not put a full stop at the end of an item on one line into the new system id", () => {
    const list = readSystemIdList("PostCde - Cde => Code. HomeAdress - Adress => Address.", listSet());
    expect(list.changes).toEqual([
      { op: "change-system-id", formName: "PostCde", newName: "PostCode" },
      { op: "change-system-id", formName: "HomeAdress", newName: "HomeAddress" },
    ]);
  });

  it.each(["->", "→", "=>"])("reads the arrow %s", (arrow) => {
    const list = readSystemIdList(`PostCde - Cde ${arrow} Code`, listSet());
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "PostCde", newName: "PostCode" }]);
  });

  it.each(["-", "–", "—"])("reads the dash %s", (dash) => {
    const list = readSystemIdList(`PostCde ${dash} Cde => Code`, listSet());
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "PostCde", newName: "PostCode" }]);
  });

  it("removes the backticks around the names", () => {
    const list = readSystemIdList("`Premises_FloorAera` - `Aera` => `Area`", listSet());
    expect(list.changes).toEqual([{ op: "change-system-id", formName: "Premises", column: "FloorAera", newName: "FloorArea" }]);
    expect(isListOnly(list)).toBe(true);
  });

  it("reads items with numbered list marks, on separate lines and on one line", () => {
    const lines = readSystemIdList("1. PostCde - Cde => Code\n2) HomeAdress - Adress => Address", listSet());
    expect(lines.changes).toHaveLength(2);
    expect(isListOnly(lines)).toBe(true);
    const oneLine = readSystemIdList("1. PostCde - Cde => Code 2. HomeAdress - Adress => Address", listSet());
    expect(oneLine.changes).toHaveLength(2);
    expect(isListOnly(oneLine)).toBe(true);
  });
});

describe("readSystemIdList, the other words", () => {
  it("is a request with only items when no other words stay", () => {
    expect(isListOnly(readSystemIdList(ONE_LINE, listSet()))).toBe(true);
  });

  it("keeps the other words of a mixed request, and the request is not a request with only items", () => {
    const list = readSystemIdList("PostCde - Cde => Code\nAlso make the post code optional.", listSet());
    expect(list.changes).toHaveLength(1);
    expect(list.rest).toBe("Also make the post code optional.");
    expect(isListOnly(list)).toBe(false);
  });

  it("reads a word before an item as other words", () => {
    const list = readSystemIdList("Rename these: PostCde - Cde => Code", listSet());
    expect(list.items).toHaveLength(1);
    expect(list.rest).toBe("Rename these:");
    expect(isListOnly(list)).toBe(false);
  });

  it("is a request with only items when only list marks and separators stay", () => {
    const list = readSystemIdList("- PostCde - Cde => Code,\n- HomeAdress - Adress => Address;", listSet());
    expect(list.changes).toHaveLength(2);
    expect(isListOnly(list)).toBe(true);
  });

  it("is a request with only items when all items give no change", () => {
    const list = readSystemIdList("PostCde - Cod => Code", listSet());
    expect(isListOnly(list)).toBe(true);
  });
});

// Slice 15 Task 5: the part of a request that goes to the model.
describe("modelRequest", () => {
  it("sends a request with no item whole, with no list changes", () => {
    const request = "Change the system id HomeAdress to HomeAddress.";
    expect(modelRequest(request, readSystemIdList(request, listSet()))).toEqual({ request });
  });

  it("sends the other words of a mixed request, with the changes of the items", () => {
    const request = "HomeAdress - Adress => Address\nAlso make PostCde optional.";
    expect(modelRequest(request, readSystemIdList(request, listSet()))).toEqual({
      request: "Also make PostCde optional.",
      listChanges: [{ op: "change-system-id", formName: "HomeAdress", newName: "HomeAddress" }],
    });
  });

  it("sends no list changes when no item of a mixed request gives a change", () => {
    const request = "HomeAdress - Missing => Address and make PostCde optional.";
    expect(modelRequest(request, readSystemIdList(request, listSet()))).toEqual({ request: "and make PostCde optional." });
  });
});

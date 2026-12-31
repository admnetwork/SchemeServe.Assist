import { describe, expect, it } from "vitest";
import type { QuestionOption } from "../../domain/question-set/types";
import { CONTROL_TYPE_LABELS, controlTypeLabel } from "./control-type-labels";

function options(...values: (string | null)[]): QuestionOption[] {
  return values.map((value) => ({ key: value, value }));
}

describe("controlTypeLabel", () => {
  it.each([
    ["DropDown", "List"],
    ["CheckBox", "Tick box"],
    ["Text", "Text"],
    ["TextArea", "Long text"],
    ["DatePicker", "Date"],
    ["Number", "Number"],
    ["Money", "Money"],
    ["Percentage", "Percentage"],
    ["Title", "Heading"],
    ["SmallTitle", "Heading"],
    ["Spacer", "Spacer"],
    ["Hidden", "Hidden"],
    ["TableControl", "Table"],
    ["MultiPage", "Repeating section"],
    ["FileUpload", "File upload"],
    ["FileLookup", "Lookup"],
    ["Total", "Total"],
    ["YesNo", "Yes/No"],
    ["YesNoDropDown", "Yes/No"],
  ])("shows %s as %s", (type, label) => {
    expect(controlTypeLabel(type, [])).toBe(label);
  });

  it("has a label in the map for each type that the test lists, and no other", () => {
    expect(Object.keys(CONTROL_TYPE_LABELS).sort()).toEqual(
      [
        "checkbox",
        "datepicker",
        "dropdown",
        "filelookup",
        "fileupload",
        "hidden",
        "money",
        "multipage",
        "number",
        "percentage",
        "smalltitle",
        "spacer",
        "tablecontrol",
        "text",
        "textarea",
        "title",
        "total",
        "yesno",
        "yesnodropdown",
      ].sort(),
    );
  });

  it("shows a Radio with exactly the options Yes and No, in any case, as Yes/No", () => {
    expect(controlTypeLabel("Radio", options("Yes", "No"))).toBe("Yes/No");
    expect(controlTypeLabel("Radio", options("no", "YES"))).toBe("Yes/No");
  });

  it("shows any other Radio as Choice", () => {
    expect(controlTypeLabel("Radio", options("Yes", "No", "Unknown"))).toBe("Choice");
    expect(controlTypeLabel("Radio", options("Yes", "Yes"))).toBe("Choice");
    expect(controlTypeLabel("Radio", options("Yes"))).toBe("Choice");
    expect(controlTypeLabel("Radio", options("Yes", null))).toBe("Choice");
    expect(controlTypeLabel("Radio", options("Red", "Blue"))).toBe("Choice");
    expect(controlTypeLabel("Radio", [])).toBe("Choice");
    expect(controlTypeLabel("Radio", undefined)).toBe("Choice");
  });

  it("matches the type name in any case", () => {
    expect(controlTypeLabel("dropdown", [])).toBe("List");
    expect(controlTypeLabel("TABLECONTROL", [])).toBe("Table");
    expect(controlTypeLabel("radio", options("Yes", "No"))).toBe("Yes/No");
  });

  it("shows the Core name of a type with no label", () => {
    expect(controlTypeLabel("TermChoice", [])).toBe("TermChoice");
    expect(controlTypeLabel("Client.Email", [])).toBe("Client.Email");
  });

  it("shows No type for a null type", () => {
    expect(controlTypeLabel(null, [])).toBe("No type");
  });
});

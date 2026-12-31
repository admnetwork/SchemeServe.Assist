import type { QuestionOption } from "../../domain/question-set/types";

// The plain label of each control type, keyed by the Core name in lower case.
// A type that is not in this map shows its Core name. Radio is not in the map: its label depends on its options.
export const CONTROL_TYPE_LABELS: Readonly<Record<string, string>> = {
  dropdown: "List",
  checkbox: "Tick box",
  text: "Text",
  textarea: "Long text",
  datepicker: "Date",
  number: "Number",
  money: "Money",
  percentage: "Percentage",
  title: "Heading",
  smalltitle: "Heading",
  spacer: "Spacer",
  hidden: "Hidden",
  tablecontrol: "Table",
  multipage: "Repeating section",
  fileupload: "File upload",
  filelookup: "Lookup",
  total: "Total",
  yesno: "Yes/No",
  yesnodropdown: "Yes/No",
};

// True when the option values are exactly Yes and No, in any case.
function isYesNo(options: readonly QuestionOption[] | null | undefined): boolean {
  if (!options || options.length !== 2) return false;
  const values = new Set(options.map((option) => (option.value ?? "").trim().toLowerCase()));
  return values.size === 2 && values.has("yes") && values.has("no");
}

// The label that the tree shows for a question or a column type. The match ignores case.
export function controlTypeLabel(controlType: string | null, options: readonly QuestionOption[] | null | undefined): string {
  if (controlType === null) return "No type";
  const key = controlType.toLowerCase();
  if (key === "radio") return isYesNo(options) ? "Yes/No" : "Choice";
  return CONTROL_TYPE_LABELS[key] ?? controlType;
}

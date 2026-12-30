import { parseControlType, type ControlType } from "../question-set/control-types";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import type { RuleId } from "./schemeserve-rules";
import type { BuiltItem, SpecBuild } from "./spec-build";
import { pageKey } from "./spec-plan";

// The notes of the SchemeServe rules on a specification build (slice 11 Task 29). Each note names the items that do not
// follow one rule of schemeserve-rules.ts. A note is for the person, and it never fails a section or blocks the import.
// SchemeServe accepts each of these items.

export type RuleNote = { ruleId: RuleId; text: string; names: string[] };

// A question or a column. own is its form name, and name is the name in the note: "<table>_<column>" for a column.
type Item = { name: string; own: string; controlType: ControlType | null; options: string[]; isBuilt: boolean };
type Found = { items: readonly Item[]; pageTitles: readonly string[] };

const named = (items: readonly Item[]) => items.map(({ name }) => name);
const builtNames = (test: (item: Item) => boolean) => ({ items }: Found) => [named(items.filter((item) => item.isBuilt && test(item)))];

// The types that SchemeServe writes to the same fields of the client
// (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1155-1169, :1189-1196).
const SAME_FIELD: Readonly<Partial<Record<ControlType, ControlType>>> = { "Client.AddressNoPostCode": "Client.Address", "Client.EmailAndPassword": "Client.Email" };

// The questions of each type that only one question can have, one group for each place. The questions of the base set
// count, but a group with no built question gives no note.
function repeated(items: readonly Item[], isSingle: (type: ControlType) => boolean): string[][] {
  const groups = new Map<ControlType, Item[]>();
  for (const item of items) {
    if (item.controlType === null || !isSingle(item.controlType)) continue;
    const type = SAME_FIELD[item.controlType] ?? item.controlType;
    groups.set(type, [...(groups.get(type) ?? []), item]);
  }
  return [...groups.values()].filter((group) => group.length > 1 && group.some(({ isBuilt }) => isBuilt)).map(named);
}

// The questions for the name of the client, when the set has both types.
function bothNames(items: readonly Item[]): string[] {
  const own = items.filter(({ controlType }) => controlType === "Client.CompanyName" || controlType === "Client.ContactName");
  return new Set(own.map(({ controlType }) => controlType)).size === 2 && own.some(({ isBuilt }) => isBuilt) ? named(own) : [];
}

const PROMPT_WORDS = /^(please )?(select|choose|pick)( (an?|one|your|the))?( (option|answer|value|item|one))?( from (the )?list)?$/;

// True for an option that asks for an answer and is not one, such as "- Select -", "Please choose...", an empty option, or
// "-". The bare word "Select" can be the name of a level of cover, so it is a prompt only as the first option.
export function isPromptOption(value: string, index: number): boolean {
  const plain = value.trim().toLowerCase();
  const words = plain.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/\s+/g, " ");
  if (words === "") return true;
  return PROMPT_WORDS.test(words) && (plain !== "select" || index === 0);
}

// True for a question whose answers are only yes and no. A prompt in the list does not count.
function isYesNo({ controlType, options }: Item): boolean {
  if (controlType === "YesNo" || controlType === "YesNoDropDown") return true;
  if (controlType !== "Radio" && controlType !== "DropDown") return false;
  const answers = options.filter((value, index) => !isPromptOption(value, index)).map((value) => value.trim().toLowerCase());
  return answers.length === 2 && answers.includes("yes") && answers.includes("no");
}

// The finders, in the order of the notes. Each group of names is one note.
const FINDERS = [
  {
    ruleId: "yes-no-suffix",
    text: "The system id of a yes or no question usually ends with YN. These do not:",
    find: builtNames((item) => isYesNo(item) && !item.own.endsWith("YN")),
  },
  {
    ruleId: "form-name-style",
    text: "A system id usually has letters and digits only, and starts with a capital letter. These do not:",
    find: builtNames(({ own }) => !/^[A-Z][A-Za-z0-9]*$/.test(own)),
  },
  {
    ruleId: "client-types",
    text: "SchemeServe has one place for each detail of the client. These questions share one, so the last answer wins:",
    find: ({ items }) => repeated(items, (type) => type.startsWith("Client.")),
  },
  {
    ruleId: "client-person-or-company",
    text: "The set has a company name and a contact name of the client. SchemeServe then names a new client after the contact, not after the company:",
    find: ({ items }) => [bothNames(items)],
  },
  {
    ruleId: "start-date-type",
    text: "SchemeServe takes the start date of the policy from a question of the type InceptionDate. The set has more than one:",
    find: ({ items }) => repeated(items, (type) => type === "InceptionDate"),
  },
  {
    ruleId: "no-prompt-option",
    text: "These questions have a prompt, such as \"- Select -\", or an empty text as an option. SchemeServe accepts it as an answer:",
    find: builtNames(({ options }) => options.some(isPromptOption)),
  },
  {
    ruleId: "no-total-type",
    text: "These questions have the type Total, which is for a value that SchemeServe calculates:",
    find: builtNames(({ controlType }) => controlType === "Total"),
  },
  {
    ruleId: "no-cover-details-title",
    text: "SchemeServe has its own page with the title \"Cover Details\", for calculations. These new pages have the same title:",
    find: ({ pageTitles }) => [pageTitles.filter((title) => pageKey(title) === "cover details")],
  },
] as const satisfies readonly { ruleId: RuleId; text: string; find: (found: Found) => string[][] }[];

export const NOTE_RULE_IDS: readonly RuleId[] = FINDERS.map(({ ruleId }) => ruleId);

function itemOf({ formName, controlType, options }: Question | TableColumn, table: string | null, isBuilt: (name: string) => boolean): Item[] {
  if (formName === null) return [];
  const name = table === null ? formName : `${table}_${formName}`;
  return [{ name, own: formName, controlType: parseControlType(controlType), options: (options ?? []).flatMap(({ value }) => value ?? []), isBuilt: isBuilt(name) }];
}

function itemsOfSet({ questionPages }: QuestionSet, isBuilt: (name: string) => boolean): Item[] {
  return questionPages.flatMap(({ questions }) =>
    questions.flatMap((question) => [...itemOf(question, null, isBuilt), ...question.columns.flatMap((column) => itemOf(column, question.formName ?? "", isBuilt))]),
  );
}

// The name of a built item as itemOf gives it. An option belongs to its question.
function builtName(item: BuiltItem): string[] {
  if (item.kind === "page") return [];
  return [item.kind === "column" ? `${item.formName}_${item.column}` : item.formName];
}

export function specRuleNotes({ set, pages }: SpecBuild): RuleNote[] {
  const built = pages.flatMap(({ sections }) => sections).flatMap((section) => (section.state === "built" ? section.items : []));
  const names = new Set(built.flatMap(builtName));
  const pageIds = new Set(built.flatMap((item) => (item.kind === "page" ? [item.pageId] : [])));
  const pageTitles = set.questionPages.flatMap(({ questionPageId, pageTitle }) => (pageIds.has(questionPageId ?? "") ? [pageTitle ?? ""] : []));
  const found: Found = { items: itemsOfSet(set, (name) => names.has(name)), pageTitles };
  return FINDERS.flatMap(({ ruleId, text, find }) => find(found).map((group) => ({ ruleId, text, names: group }))).filter((note) => note.names.length > 0);
}

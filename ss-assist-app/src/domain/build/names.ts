import { CALCULATION_PAGE_NAMES } from "../question-set/calculation-page";
import { compositeSuffixes } from "../question-set/control-types";
import { buildNameIndex } from "../question-set/names";
import { RESERVED_NAMES } from "../question-set/reserved-names";
import type { QuestionSet } from "../question-set/types";

// The form names of the Acturis build (slice 11 Tasks 10 and 11). docs/acturis-conventions.md gives the rules:
// form-name-style, form-name-prefix, form-name-length, and repeated-block-numbered.
//
// A name depends on the source and the base set only, never on a choice. So a choice renames no question.

// Two names that differ only in case are the same name here. Core's save check compares with case, but a case keeps its
// answers without case (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:499, Models/Answers.cs:60-68). So two
// such questions would share one answer.

// A set of names that ignores case.
export class NameSet {
  private readonly names = new Set<string>();

  // A copy that does not have the names.
  without(names: Iterable<string>): NameSet {
    const copy = new NameSet(this.names);
    for (const name of names) copy.names.delete(name.toLowerCase());
    return copy;
  }

  constructor(names: Iterable<string> = []) {
    for (const name of names) this.add(name);
  }

  add(name: string): void {
    this.names.add(name.toLowerCase());
  }

  has(name: string): boolean {
    return this.names.has(name.toLowerCase());
  }
}

const RESERVED = new NameSet(RESERVED_NAMES);

// The answers that Core makes for each multi-row question (SchemeServe.QuoteApi/Models/SchemeServeObjects/TableChild.cs:10-11,
// SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:1263). They are not in the name index, so the build keeps them
// free for each MultiPage.
export const ROW_COUNTS = ["RowCount", "DeletedRowCount"];

export function rowCountNames(formName: string): string[] {
  return ROW_COUNTS.map((suffix) => `${formName}_${suffix}`);
}

// The whole name is never longer, with its number.
export const FORM_NAME_LIMIT = 60;

// The words of a text: letters and digits only, each with a capital first letter. An apostrophe joins its word, and an
// accent is removed. The workbooks also use a grave accent as an apostrophe.
function wordsOf(text: string): string[] {
  return text
    .replace(/['`´‘’]/g, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
}

function lengthOf(words: readonly string[]): number {
  return words.reduce((sum, word) => sum + word.length, 0);
}

// The first whole words that fit in the limit. When the first word alone is too long, it is cut.
function shorten(words: readonly string[], limit: number): string[] {
  const kept: string[] = [];
  let length = 0;
  for (const word of words) {
    if (length + word.length > limit) break;
    kept.push(word);
    length += word.length;
  }
  return kept.length > 0 ? kept : words.slice(0, 1).map((word) => word.slice(0, limit));
}

// The two lists in the limit. The tail identifies the question or the answer, so it can always use half of the limit,
// and more when the head is short.
function join(head: readonly string[], tail: readonly string[], limit: number): string[] {
  const end = shorten(tail, Math.max(Math.floor(limit / 2), limit - lengthOf(head)));
  return [...shorten(head, limit - lengthOf(end)), ...end];
}

// The words of the form name of a question: the part, then the question.
export function questionWords(part: string, question: string, limit: number = FORM_NAME_LIMIT): string[] {
  return join(partWords(part), orWord(wordsOf(question), "Question"), limit);
}

// The words of the form name of a MultiPage: the name of its part.
export function multiPageWords(part: string, limit: number = FORM_NAME_LIMIT): string[] {
  return shorten(partWords(part), limit);
}

// The words of the form name of each answer of a Multiple Answers question: the part and the question, then the answer.
// The names of one question start with the same words, which leave space for its longest answer. An answer can always
// use half of the limit.
export function answerWords(part: string, question: string, answers: readonly string[], limit: number = FORM_NAME_LIMIT): string[][] {
  const head = partWords(part);
  const middle = orWord(wordsOf(question), "Question");
  const answerLimit = Math.max(Math.floor(limit / 2), limit - lengthOf(head) - lengthOf(middle));
  const ends = answers.map((answer) => shorten(orWord(wordsOf(answer), "Answer"), answerLimit));
  const start = join(head, middle, limit - Math.max(0, ...ends.map(lengthOf)));
  return ends.map((end) => [...start, ...end]);
}

// A name starts with a letter, so the word "Part" comes before a digit. A part with no letter or digit is "Part" too.
function partWords(part: string): string[] {
  const words = wordsOf(part);
  return /^[A-Z]/.test(words[0] ?? "") ? words : ["Part", ...words];
}

function orWord(words: string[], word: string): string[] {
  return words.length > 0 ? words : [word];
}

// The names that a built question cannot have: each name of the base set that Core counts, the names of the calculation
// page that Core adds, the row counts of each multi-row question, and the form names of the charges, the discounts, and the risk group modifiers.
export function takenNames(base: QuestionSet): NameSet {
  const taken = new NameSet([...buildNameIndex(base).byName.keys(), ...CALCULATION_PAGE_NAMES]);
  const add = (items: readonly { formName: string | null }[]) => {
    for (const { formName } of items) if (formName !== null) taken.add(formName);
  };
  for (const page of base.questionPages) {
    for (const question of page.questions) {
      if (question.formName !== null && question.columns.length > 0) for (const name of rowCountNames(question.formName)) taken.add(name);
      add(question.charges);
      add(question.modifiers);
    }
  }
  for (const group of base.riskGroups) add(group.modifiers);
  return taken;
}

// The value of a key that the build always sets. A missing one is a fault of the build, so it stops. An empty form name
// would hide it.
export function mustGet<K, V>(map: ReadonlyMap<K, V>, key: K): V {
  const value = map.get(key);
  if (value === undefined) throw new Error("The Acturis build has no value for one of its own keys.");
  return value;
}

// One name to assign. words gives the words of the name in a limit, so that a numbered name keeps its question and its
// answer. controlTypes holds each type that the question can have, so that its composite names are free.
export type NameRequest = {
  key: string;
  words: (limit: number) => readonly string[];
  controlTypes: readonly string[];
  // For a column: the form name of its MultiPage. The name "<question>_<column>" must be free too.
  within?: string;
  // For a column of a nested repeat: the repeat limit of the workbook. The assigned name is then the base of the names
  // of all the instances. instanceName gives each one, and all of them are free.
  instances?: number;
  // True for a MultiPage. Its row-count names must be free too.
  rowCounts?: boolean;
};

// The form name of one instance of a column. The number ends the name (nested-repeat-numbered).
export function instanceName(base: string, instance: number): string {
  return `${base}${instance}`;
}

// A name for each request. It adds the names, with their composite names, to used.
// A name goes to the first request that asks for it. After that, each copy gets the name with the first free number.
// So the copy of "Title 1" never takes the name of a question "Title 12". A name that is reserved or in used is also a
// copy.
export function assignNames(requests: readonly NameRequest[], used: NameSet): Map<string, string> {
  const names = new Map<string, string>();
  const claim = ({ key, controlTypes, within, instances, rowCounts }: NameRequest, name: string): boolean => {
    const own = instances === undefined ? [name] : Array.from({ length: instances }, (_, index) => instanceName(name, index + 1));
    const whole = within === undefined ? own : own.flatMap((item) => [item, `${within}_${item}`]);
    const suffixes = controlTypes.flatMap(compositeSuffixes);
    const all = whole.flatMap((item) => [item, ...suffixes.map((suffix) => `${item}_${suffix}`)]);
    if (rowCounts === true) all.push(...rowCountNames(name));
    if (whole.some((item) => RESERVED.has(item)) || all.some((item) => used.has(item))) return false;
    for (const item of all) used.add(item);
    names.set(key, name);
    return true;
  };
  const limitFor = ({ instances }: NameRequest) => FORM_NAME_LIMIT - (instances === undefined ? 0 : String(instances).length);
  const copies = requests.filter((request) => !claim(request, request.words(limitFor(request)).join("")));
  for (const request of copies) {
    let number = 2;
    while (!claim(request, `${request.words(limitFor(request) - String(number).length).join("")}${number}`)) number += 1;
  }
  // The order of the requests, not the order of the claims.
  return new Map(requests.map(({ key }) => [key, mustGet(names, key)]));
}

// The rule and the limit of the Mono editor for a system id
// (../SchemeServe.Frontend.Mono/apps/questionseteditor/src/validations/question/index.ts:359-368).
const SYSTEM_ID = /^[A-Za-z0-9()_]+$/;
export const SYSTEM_ID_LIMIT = 80;

// The system id that the person gives to a MultiPage. columns holds each column of the MultiPage, with its instances of
// the workbook. suggested is the system id that assignNames gave.
export type SystemIdRequest = { key: string; systemId: string; suggested: string; columns: readonly Pick<NameRequest, "key" | "controlTypes" | "instances">[] };

// Each other name that comes from the system id of a MultiPage: its row counts, and "<question>_<column>" with its composite
// names for each column.
function namesFrom(systemId: string, columns: SystemIdRequest["columns"], names: ReadonlyMap<string, string>): string[] {
  const ofColumns = columns.flatMap(({ key, controlTypes, instances }) => {
    const base = mustGet(names, key);
    const own = instances === undefined ? [base] : Array.from({ length: instances }, (_, index) => instanceName(base, index + 1));
    const suffixes = controlTypes.flatMap(compositeSuffixes);
    return own.flatMap((item) => [`${systemId}_${item}`, ...suffixes.map((suffix) => `${systemId}_${item}_${suffix}`)]);
  });
  return [...rowCountNames(systemId), ...ofColumns];
}

function systemIdFault(systemId: string, names: readonly string[], used: NameSet): string | undefined {
  if (systemId === "") return "A system id cannot be empty.";
  if (!SYSTEM_ID.test(systemId)) return "A system id can have only letters, digits, underscores, and parentheses.";
  if (systemId.length > SYSTEM_ID_LIMIT) return `A system id can have up to ${SYSTEM_ID_LIMIT} characters.`;
  const all = [systemId, ...names];
  const reserved = all.find((name) => RESERVED.has(name));
  if (reserved !== undefined) return `SchemeServe keeps the name "${reserved}" for its own use.`;
  const taken = all.find((name) => used.has(name));
  return taken === undefined ? undefined : `The scheme already has the name "${taken}".`;
}

// The system ids that the build can use, and the fault of each other one, by key. used holds the names of assignNames. This
// function does not change it. No other question changes its name.
// A MultiPage gives up its suggested names only when the build accepts its new system id. Then a system id that needs one of
// these names gets a second check. When two parts ask for the same system id, the first one gets it.
export function acceptSystemIds(requests: readonly SystemIdRequest[], names: ReadonlyMap<string, string>, used: NameSet): { accepted: Map<string, string>; faults: Map<string, string> } {
  const accepted = new Map<string, string>();
  const faults = new Map<string, string>();
  let free = used;
  let open = requests;
  for (let before = Infinity; open.length > 0 && open.length < before; ) {
    before = open.length;
    open = open.filter(({ key, systemId, suggested, columns }) => {
      const others = free.without([suggested, ...namesFrom(suggested, columns, names)]);
      const own = namesFrom(systemId, columns, names);
      const fault = systemIdFault(systemId, own, others);
      if (fault !== undefined) {
        faults.set(key, fault);
        return true;
      }
      faults.delete(key);
      accepted.set(key, systemId);
      for (const name of [systemId, ...own]) others.add(name);
      free = others;
      return false;
    });
  }
  return { accepted, faults };
}

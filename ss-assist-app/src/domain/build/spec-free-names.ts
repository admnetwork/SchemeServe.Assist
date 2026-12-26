import { compositeSuffixes } from "../question-set/control-types";
import { buildNameIndex } from "../question-set/names";
import { isReservedName } from "../question-set/reserved-names";
import type { QuestionSet } from "../question-set/types";
import { hasWhiteSpace } from "../question-set/whitespace";
import type { BuildChange, JoinRecord, SectionReply, SkippedPart } from "./spec-build";
import { MAX_INDEX_NAME_CHARS, isIndexName } from "./spec-index";

// The system names of a reply that SchemeServe does not accept. Core refuses a new question, or a new "<table>_<column>", with a name of its
// own list, with white space, or with a name that is there already (QuestionSetsService.cs:377-450, ReservedSystemIds). The model does not
// always obey the list in its prompt. The name is only for the system, so code gives a free one, and no question is lost.
//
// The new name comes only from the reply and from taken, so each view of a build gives the same one. Each reference of the reply follows it:
// the conditions, the answers and the columns of a later operation, the key column, and the reasons. The needs hold ids of sections, so they have no name.

const lower = (text: string) => text.toLowerCase();

// The names of a set, in lower case, also the ones that Core adds.
export function takenIn(set: QuestionSet): Set<string> {
  const { entries, addedByCore } = buildNameIndex(set);
  return new Set([...entries, ...addedByCore].map(({ name }) => lower(name)));
}

// The first free name: the name, or the name with a number from 2. The number goes before the end "YN", which says that the
// answer is yes or no.
export function freeName(name: string, isTaken: (name: string) => boolean): string {
  const [, stem = name, end = ""] = /^(.+?)(YN)?$/.exec(name) ?? [];
  const cut = stem.slice(0, MAX_INDEX_NAME_CHARS - 10);
  let free = name;
  // A digit at the end of the name would join the number, such as "Page4" and 2.
  for (let n = 2; isTaken(free); n += 1) free = `${cut}${/\d$/.test(cut) ? "No" : ""}${n}${end}`;
  return free;
}

// The name with the characters that Core and the name index accept.
const cleaned = (name: string) => (isIndexName(name) && !hasWhiteSpace(name) ? name : name.replace(/[\s\u0000-\u001f\u007f]+/g, "").slice(0, MAX_INDEX_NAME_CHARS - 10) || "Question");

type Field = { formName: string; controlType: string; text: string };
type Named = { table: string | null; field: Field };

function namedIn(operations: readonly BuildChange[]): Named[] {
  return operations.flatMap((operation): Named[] => {
    if (operation.op === "add-question") return [{ table: null, field: operation.question }];
    if (operation.op === "add-table") return [{ table: null, field: operation.question }, ...operation.question.columns.map((field) => ({ table: operation.question.formName, field }))];
    return operation.op === "add-columns" ? operation.columns.map((field) => ({ table: operation.formName, field })) : [];
  });
}

const namesOfField = (full: string, controlType: string) => [full, ...compositeSuffixes(controlType).map((suffix) => `${full}_${suffix}`)].map(lower);

// The reply with a free name for each new question, table, or column whose name SchemeServe does not accept. taken has the names of the set, in
// lower case. A second question of the reply with the same name gets a free name too. Code then cannot know which of the two another part of
// the reply means, so unclear has each such part, and the reply no longer has it. places has the place in the input for each operation that
// is left. It never changes the input.
export function withFreeNames(reply: SectionReply, taken: ReadonlySet<string>): { reply: SectionReply; renamed: JoinRecord[]; unclear: SkippedPart[]; places: number[] } {
  const named = namedIn(reply.operations);
  // The names that the reply gives itself.
  const own = new Set(named.flatMap(({ table, field }) => namesOfField(table === null ? field.formName : `${table}_${field.formName}`, field.controlType)));
  const given = new Set<string>();
  const renamed: JoinRecord[] = [];
  // The new name for each old one, with the full names. A second question with one name has no entry, because nothing refers to it.
  const names = new Map<string, string>();
  const short = new Map<string, string>();
  // A question of the reply with the short name of a column comes first.
  const isQuestion = new Set(named.filter(({ table }) => table === null).map(({ field }) => lower(field.formName)));
  // The names that two questions of the reply have.
  const repeated = new Set<string>();

  const nameOf = (field: Field, table: { old: string; now: string } | null): string => {
    const fullOf = (name: string) => (table === null ? name : `${table.now}_${name}`);
    const old = table === null ? field.formName : `${table.old}_${field.formName}`;
    const all = namesOfField(old, field.controlType);
    const isRepeated = all.some((one) => given.has(one));
    for (const one of all) given.add(one);
    const isBad = (name: string) => !isIndexName(name) || hasWhiteSpace(name) || isReservedName(fullOf(name)) || namesOfField(fullOf(name), field.controlType).some((one) => taken.has(one));
    // In a table with a new name, another column can have the new full name already.
    const isGiven = (name: string) => namesOfField(fullOf(name), field.controlType).some((one) => given.has(one));
    if (isRepeated) for (const one of [old, ...(table === null || isQuestion.has(lower(field.formName)) ? [] : [field.formName])]) repeated.add(lower(one));
    const isMoved = fullOf(field.formName) !== old;
    if (!isBad(field.formName) && (isMoved ? !isGiven(field.formName) : !isRepeated)) {
      if (isMoved && !isRepeated) names.set(lower(old), fullOf(field.formName));
      for (const one of namesOfField(fullOf(field.formName), field.controlType)) given.add(one);
      return field.formName;
    }
    const isOwn = (name: string) => [fullOf(name), ...(table === null ? [] : [`${table.old}_${name}`])].some((full) => namesOfField(full, field.controlType).some((one) => own.has(one)));
    const isUsed = (name: string) => isBad(name) || isOwn(name) || isGiven(name) || (table === null && isReservedName(name));
    const next = freeName(cleaned(field.formName), isUsed);
    for (const one of namesOfField(fullOf(next), field.controlType)) given.add(one);
    renamed.push({ kind: "renamed", text: field.text.trim(), from: old, to: fullOf(next), why: isRepeated ? "repeated" : isReservedName(old) ? "reserved" : "not-accepted" });
    if (!isRepeated) {
      names.set(lower(old), fullOf(next));
      if (table !== null) short.set(lower(field.formName), next);
    }
    return next;
  };

  const operations = reply.operations.map((operation): BuildChange => {
    switch (operation.op) {
      case "add-question":
        return { ...operation, question: { ...operation.question, formName: nameOf(operation.question, null) } };
      case "add-table": {
        const { question } = operation;
        const formName = nameOf(question, null);
        const columns = question.columns.map((column) => ({ ...column, formName: nameOf(column, { old: question.formName, now: formName }) }));
        const key = question.columns.findIndex((column) => column.formName === question.keyColumn);
        return { ...operation, question: { ...question, formName, columns, ...(key === -1 ? {} : { keyColumn: columns[key]!.formName }) } };
      }
      case "add-columns": {
        const formName = names.get(lower(operation.formName)) ?? operation.formName;
        return { ...operation, formName, columns: operation.columns.map((column) => ({ ...column, formName: nameOf(column, { old: operation.formName, now: formName }) })) };
      }
      case "add-option":
        return { ...operation, formName: names.get(lower(operation.formName)) ?? operation.formName };
      case "add-page":
        return operation;
    }
  });
  if (renamed.length === 0 && repeated.size === 0) return { reply, renamed, unclear: [], places: [...reply.operations.keys()] };
  const isRepeated = (name: string) => repeated.has(lower(name.trim()));
  const unclear: SkippedPart[] = [];
  const places = [...operations.keys()].filter((index) => {
    const before = reply.operations[index]!;
    if ((before.op !== "add-option" && before.op !== "add-columns") || !isRepeated(before.formName)) return true;
    unclear.push(...(before.op === "add-option" ? [{ what: "answer" as const, text: before.option.value, problems: [] }] : before.columns.map(({ text }) => ({ what: "column" as const, text: text.trim(), problems: [] }))));
    return false;
  });
  const textOf = (name: string) => named.find(({ table, field }) => lower(table === null ? field.formName : `${table}_${field.formName}`) === lower(name.trim()))?.field.text.trim() || name;
  const nowOf = (name: string) => names.get(lower(name.trim())) ?? (isQuestion.has(lower(name.trim())) ? name : (short.get(lower(name.trim())) ?? name));
  const conditions = reply.conditions?.filter(({ show, question }) => {
    if (![...show, question].some(isRepeated)) return true;
    unclear.push({ what: "condition", text: `${show.map(textOf).join(", ")}: ${textOf(question)}`, problems: [] });
    return false;
  }).map((condition) => ({ ...condition, show: condition.show.map(nowOf), question: nowOf(condition.question) }));
  // Only a word that is clearly a system name, such as "BoatName". "Total" is a reserved name and also a common word.
  const notBuilt = reply.notBuilt?.replace(/[\p{L}\p{N}_]+/gu, (word) => (/\p{Ll}\p{Lu}|_|\p{N}/u.test(word) ? (names.get(lower(word)) ?? word) : word)) ?? null;
  return { reply: { ...reply, operations: places.map((index) => operations[index]!), ...(conditions === undefined ? {} : { conditions }), notBuilt }, renamed, unclear, places };
}

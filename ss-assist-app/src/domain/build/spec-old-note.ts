import type { Question, TableColumn } from "../question-set/types";
import { isMultiRow } from "../question-set/control-types";
import { conditionRecords, findSection } from "./spec-build";
import { matchesOf } from "./spec-compare";
import type { CorrectionState } from "./spec-correct-loop";
import { conditionWords } from "./spec-fault-words";
import { plainWords } from "./spec-texts";

// The note of a section is from the section call, so it is from before each correction (slice 11 Task 33). "The condition on K3 is not built" stays
// on the page when a correction built that condition. For each changed question that the note names, this module gives what the build has now. The
// values come from the build and never from the note.

// Only the parts that a correction changed are present. shows is the condition in words, or null for a question that always shows.
export type NowInBuild = { name: string; text: string; shows?: string | null; required?: boolean; type?: string; options?: string[]; isRemoved?: true };

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
const hasWord = (note: string, word: string) => new RegExp(String.raw`(?<![\p{L}\p{N}_])${escaped(word)}(?![\p{L}\p{N}_])`, "u").test(note);
const hasInQuotes = (note: string, text: string) => new RegExp(String.raw`["“”'‘’(]${escaped(text)}["“”'‘’)]`, "iu").test(note);
// A name such as "Dogs" can be a usual word, so it counts only in quotes or in brackets.
const namesIt = (note: string, name: string) => (/[a-z][A-Z]|_|\d/.test(name) ? hasWord(note, name) : name !== "" && hasInQuotes(note, name));
const saysText = (note: string, text: string) => {
  const words = plainWords(text);
  return words.includes(" ") ? ` ${plainWords(note)} `.includes(` ${words} `) : words !== "" && hasInQuotes(note, text);
};
const THE_TABLE = /\b(?:the|this) (?:whole )?table\b/i;

export function nowInBuild(note: string, sectionId: string, { build, checklist, changes, required }: Pick<CorrectionState, "build" | "checklist" | "changes" | "required">): NowInBuild[] {
  // A required setting changes for many questions, so only those of the section count.
  const settings = required.filter((change) => change.sectionId === sectionId);
  const names = [...new Set([...changes, ...settings].map(({ name }) => name))];
  if (names.length === 0) return [];
  const fields = new Map<string, Question | TableColumn>(build.set.questionPages.flatMap((page) => page.questions).flatMap((question) => [[question.formName ?? "", question] as const, ...question.columns.map((column) => [`${question.formName ?? ""}_${column.formName ?? ""}`, column] as const)]));
  const textOf = (name: string) => fields.get(name)?.text ?? "";
  const refs = new Map(matchesOf(checklist, build).map(({ item, built }) => [built.name, item.ref]));
  const { state } = findSection(build, sectionId);
  const tables = state.state === "built" ? state.items.flatMap((item) => (item.kind === "table" && isMultiRow(fields.get(item.formName)?.controlType ?? null) ? [item.formName] : [])) : [];
  const records = conditionRecords(build);
  return names.flatMap((name): NowInBuild[] => {
    const own = changes.filter((change) => change.name === name);
    const oldTexts = own.flatMap((change) => (change.kind === "changed" || change.kind === "removed" ? [change.before.text] : []));
    const field = fields.get(name);
    const ref = refs.get(name) ?? "";
    const isNamed =
      namesIt(note, name) || (name.includes("_") && namesIt(note, name.slice(name.indexOf("_") + 1))) || (/\p{L}.*\d/u.test(ref) && hasWord(note, ref)) || [textOf(name), ...oldTexts].some((text) => saysText(note, text)) || (tables.length === 1 && tables[0] === name && THE_TABLE.test(note));
    if (!isNamed) return [];
    if (field === undefined) return own.some(({ kind }) => kind === "removed") ? [{ name, text: oldTexts.at(-1) ?? "", isRemoved: true }] : [];
    const isNew = own.some(({ kind }) => kind === "changed" || kind === "added");
    const options = (field.options ?? []).flatMap(({ value }) => value ?? []);
    return [
      {
        name,
        text: textOf(name),
        ...(own.some(({ kind }) => kind === "condition") ? { shows: conditionWords(records.filter(({ target, state: result }) => target === name && result === "built"), textOf) } : {}),
        ...(isNew ? { type: field.controlType ?? "", options } : {}),
        ...(settings.some((change) => change.name === name) ? { required: field.required } : {}),
      },
    ];
  });
}

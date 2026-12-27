import { counted } from "../chat/index-text";
import type { DocxText } from "../office/docx";
import type { MarkdownBlock } from "../office/markdown";
import { itemWords, type Specification, type SpecSection } from "./document";
import { DECISIONS, OTHER_REASONS, REFUSALS, SUMMARY_PARTS, type Decision, type InputCounts, type OtherReason, type Refusal, type SchemeSummary, type SummaryGroup, type SummaryItem, type SummaryPart, type SummarySentence, type SummaryUnit } from "./summary";

// The summary in the document (slice 13 Task 33): its words, for the page and for the files.

export const PART_TITLE: Readonly<Record<SummaryPart, string>> = { covers: "What the product covers", audience: "Who it is for" };
export const NO_SENTENCE = "The summary has no sentence here. That does not prove that the scheme has nothing here.";

// title is the heading above the groups. verb is the first word of each group. none shows when there is no group.
export const DECISION_TEXT: Readonly<Record<Decision, { title: string; verb: string; none?: string }>> = {
  refers: { title: "What it refers", verb: "Refers", none: "No rule that Assist read, and that runs, only refers." },
  declines: { title: "What it declines", verb: "Declines", none: "No rule that Assist read, and that runs, only declines." },
  // Most schemes have no such rule, so the title then does not show.
  both: { title: "What it refers and also declines", verb: "Refers and declines" },
};
export const GROUPS_LEAD = "The model chose the subject of each group. Code wrote the decision, the number, and the rules from the facts.";
export const OTHER_RULES = "Other rules";
const OTHER_NOTE = "These rules have no subject of the model that Assist can use.";
export const groupMark = ({ isEdited, original }: SummaryGroup): string | undefined => (original === null ? OTHER_NOTE : isEdited ? "A person edited this subject, and nothing checked it." : undefined);

// Such as "Refers: Roof and construction (12 rules)".
export const groupTitle = ({ decision, subject, rules }: SummaryGroup): string => `${DECISION_TEXT[decision].verb}: ${subject ?? OTHER_RULES} (${counted(rules.length, "rule")})`;
// What stands after the id of a rule in a group.
export const ruleDetails = ({ rule }: SummaryItem): string => `: ${rule!.words}. Insurer: ${rule!.insurer}. Record type: ${rule!.recordType || "None"}.`;

// Why Assist refused a sentence. It stands after the number of the sentences.
const REFUSAL_TEXT: Readonly<Record<Refusal, string>> = {
  "no-item": "named no item",
  "unknown-item": "named an item that does not exist",
  decision: "spoke of a decision or a rule that refers or declines, which only code writes",
  insurer: "named an insurer that its items do not name",
  figure: "had a number, an amount, a percentage, or a date that its items do not have",
  note: "did not keep the words of an author apart from the facts",
};

// Why a rule is in "Other rules". It stands after the number of the rules.
const OTHER_TEXT: Readonly<Record<OtherReason, string>> = {
  "no-answer": "in a part of the scheme with no answer, so the model did not group them",
  "left-out": "that the model left out",
  twice: "that the model put in two groups",
  subject: "with a subject that did not pass the check",
};

export const summaryItemWords = ({ kind, source }: SummaryItem): string => (kind === "note" ? `author's note on ${itemWords(source)}` : itemWords(source));
// The words of a rule beside its id, because an id alone says nothing to a reader.
export const summaryItemDetails = ({ rule }: SummaryItem): string => (rule ? ` (${rule.words})` : "");
const itemList = (items: readonly SummaryItem[]): string => items.map((item) => `${summaryItemWords(item)}${summaryItemDetails(item)}`).join(", ");

// The mark of a sentence, before its items.
export const markText = ({ isEdited }: Pick<SummarySentence, "isEdited">): string =>
  isEdited ? "Edited by a person, and not checked. The sentence of the model named: " : "Written by the model from the items named: ";

// Such as "part 2 (rule 5001 to rule 5400, 410 items)".
export function unitWords({ number, items }: SummaryUnit): string {
  const [first, last] = [items[0]!, items.at(-1)!].map(({ source }) => itemWords(source));
  return `part ${number} (${first === last ? first : `${first} to ${last}`}, ${counted(items.length, "item")})`;
}

const partsText = (count: number): string => `${counted(count, "part")} of the scheme`;
const reasonsText = <Key extends string>(keys: readonly Key[], counts: Readonly<Record<Key, number>>, texts: Readonly<Record<Key, string>>): string =>
  keys.filter((key) => counts[key] > 0).map((key) => `${counts[key]} ${texts[key]}`).join("; ");

// What the summary does not have, and what the checks found, one text for each line. allRules is false when Assist did not read the rules
// in full.
export function coverageTexts({ sentences, units, refused, other, deciding, counts }: SchemeSummary, allRules: boolean): string[] {
  const total = REFUSALS.reduce((sum, reason) => sum + refused[reason], 0);
  const removed = sentences.filter(({ text }) => text.trim() === "").length;
  const unitsIn = (wanted: string) => units.filter(({ state }) => state === wanted).map(({ unit }) => unitWords(unit));
  const [open, empty] = [unitsIn("no-answer"), unitsIn("no-sentence")];
  const others = OTHER_REASONS.reduce((sum, reason) => sum + other[reason], 0);
  return [
    ...(open.length === 0 ? [] : [`The model gave no answer for ${partsText(open.length)}, of ${units.length}: ${open.join("; ")}. The summary has no sentence from there.`]),
    ...(empty.length === 0 ? [] : [`The model answered, but no sentence shows for ${partsText(empty.length)}, of ${units.length}: ${empty.join("; ")}. Read these items yourself.`]),
    total === 0 ? "Assist refused no sentence of the model." : `Assist refused ${counted(total, "sentence")} of the model: ${reasonsText(REFUSALS, refused, REFUSAL_TEXT)}.`,
    ...(removed === 0 ? [] : [`A person removed ${counted(removed, "sentence")}.`]),
    ...(allRules ? [] : ["Assist did not read all the rules. So the rules that refer or decline can be more than those here."]),
    deciding === 0
      ? "No rule that Assist read, and that runs, refers or declines."
      : `${counted(deciding, "rule")} that Assist read, and that ${deciding === 1 ? "runs, refers or declines" : "run, refer or decline"}. Each one is in exactly one group.`,
    ...(others === 0 ? [] : [`“${OTHER_RULES}” has ${counted(others, "rule")}: ${reasonsText(OTHER_REASONS, other, OTHER_TEXT)}.`]),
    ...inputTexts(counts),
  ];
}

export const NOT_SENT =
  "These kinds of items did not go to the model: the triggers, the charges, the default insurers, the document templates, the lookups, and the ratings. So the model did not see a condition that shows or hides a question.";

// What did not go to the model.
export function inputTexts({ rulesOff, notesLeft, hidden, held }: InputCounts): string[] {
  return [
    NOT_SENT,
    ...(rulesOff === 0 ? [] : [`${counted(rulesOff, "rule")} did not go to the model, because ${rulesOff === 1 ? "it does" : "they do"} not run.`]),
    ...(hidden === 0 ? [] : [`${counted(hidden, "page or question", "pages or questions")} did not go to the model in full, because a trigger always hides ${hidden === 1 ? "it, or a column of it" : "them, or a column of them"}.`]),
    ...(notesLeft === 0 ? [] : [`${counted(notesLeft, "note")} did not go to the model, because the item of ${notesLeft === 1 ? "the note" : "each note"} did not go.`]),
    ...(held === 0 ? [] : [`Assist held back a part of ${counted(held, "item")}, because the part can hold a password, a key, or a bank number, or because Assist does not know its type.`]),
  ];
}

const bullets = (items: readonly DocxText[]): MarkdownBlock => ({ kind: "list", ordered: false, items });
const heading = (level: 3 | 4, text: string): MarkdownBlock => ({ kind: "heading", level, text });
const paragraph = (text: string): MarkdownBlock => ({ kind: "paragraph", text });
const upperFirst = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

function summarySection(summary: SchemeSummary, allRules: boolean): SpecSection {
  const { sentences, groups } = summary;
  const parts = SUMMARY_PARTS.map((part): MarkdownBlock[] => {
    const own = sentences.filter((sentence) => sentence.part === part && sentence.text.trim() !== "");
    const lines = own.map((sentence): DocxText => [sentence.text.trim(), ` (${markText(sentence)}${itemList(sentence.items)}.)`]);
    return [heading(3, PART_TITLE[part]), lines.length === 0 ? paragraph(NO_SENTENCE) : bullets(lines)];
  });
  // The files have no closed group. So each rule has one line here, and "Rules" has its parts.
  const decisions = DECISIONS.map((decision): MarkdownBlock[] => {
    const own = groups.filter((group) => group.decision === decision);
    const { title, none } = DECISION_TEXT[decision];
    if (own.length === 0) return none === undefined ? [] : [heading(3, title), paragraph(none)];
    return [
      heading(3, title),
      paragraph(GROUPS_LEAD),
      ...own.flatMap((group) => {
        const mark = groupMark(group);
        return [heading(4, groupTitle(group)), ...(mark === undefined ? [] : [paragraph(mark)]), bullets(group.rules.map((item) => `${upperFirst(summaryItemWords(item))}${ruleDetails(item)}`))];
      }),
    ];
  });
  const missing = [heading(3, "What the summary does not have"), bullets(coverageTexts(summary, allRules))];
  return { id: "summary", title: "Summary", layer: "summary", entries: [...parts, ...decisions, missing].map((blocks) => ({ items: 0, blocks })) };
}

// The document with the summary directly after the scheme. Without a summary, the caller uses the document as it is.
export function withSummary(document: Specification, summary: SchemeSummary): Specification {
  const [first, ...rest] = document.sections;
  const section = summarySection(summary, document.facts.counts.rules !== null);
  const own = document.gapLine === undefined ? section : { ...section, lead: `${document.gapLine} The summary can miss what stands there.` };
  return { ...document, sections: [first!, own, ...rest] };
}

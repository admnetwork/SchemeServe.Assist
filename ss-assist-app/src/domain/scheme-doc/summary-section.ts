import { counted } from "../chat/index-text";
import type { DocxText } from "../office/docx";
import type { MarkdownBlock } from "../office/markdown";
import { itemWords, type Specification, type SpecSection } from "./document";
import { DECISIONS, OTHER_REASONS, OTHER_SUBJECT, REFUSALS, SUMMARY_PARTS, type Decision, type InputCounts, type OtherReason, type Refusal, type SchemeSummary, type SummaryGroup, type SummaryItem, type SummaryPart, type SummarySentence, type SummaryUnit, type Warning } from "./summary";
import { sourceKey, type Fact } from "./types";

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
// The version for one insurer does not have all the rules and endorsements that Assist read. So its lines are about the document only.
export const noGroupText = (decision: Decision, isForInsurer: boolean): string | undefined =>
  isForInsurer && DECISION_TEXT[decision].none !== undefined ? `No rule in this document only ${DECISION_TEXT[decision].verb.toLowerCase()}.` : DECISION_TEXT[decision].none;
// The files for one insurer have no word on the checks and the counts. Those are for the person who makes the document, and the page shows them.
const READER_GROUPS_LEAD = "A model chose the subject of each rule. The words of the rule decide.";
const READER_EXCLUSIONS = "The model does not write about exclusions. Read all the endorsements, because an endorsement can limit the cover.";
const READER_EXCLUSIONS_LEAD = "These endorsements have a word such as “exclusion”.";
export const GROUPS_LEAD = "The model chose the subject of each rule. Assist did not check that the subject fits. Code wrote the decision, the number, and the rules from the facts.";
const OTHER_RULES = "Other rules";

// Such as "Refers: Construction (12 rules)".
export const groupTitle = ({ decision, subject, rules }: SummaryGroup): string => `${DECISION_TEXT[decision].verb}: ${subject === OTHER_SUBJECT ? OTHER_RULES : subject} (${counted(rules.length, "rule")})`;
// What stands after the id of a rule in a group.
export const ruleDetails = ({ rule }: SummaryItem): string => `: ${rule!.words}. Insurer: ${rule!.insurer}. Record type: ${rule!.recordType || "None"}. Status of the case: ${rule!.status || "None"}.`;

// The endorsements that code found by the word only. The lines always show, so no reader takes the sentences for the whole cover.
export const EXCLUSIONS_LEAD = "The model does not write about exclusions. Assist found these endorsements by the word only. Read all the endorsements.";
export const NO_EXCLUSIONS = "The model does not write about exclusions. Assist found no endorsement with the word in those that it read. Read all the endorsements.";
export function exclusionsText({ exclusions }: Pick<SchemeSummary, "exclusions">, isForInsurer: boolean): string {
  if (!isForInsurer) return exclusions.length === 0 ? NO_EXCLUSIONS : EXCLUSIONS_LEAD;
  return `The model does not write about exclusions. ${exclusions.length === 0 ? "Assist found no endorsement with the word in this document." : "Assist found these endorsements in this document by the word only."} Read all the endorsements.`;
}
// The endorsements that no sentence names, with none of the list above. The list shows after the run.
export const UNNAMED_LEAD = "No sentence names these endorsements. An endorsement can limit the cover. Read them.";
export const unnamedEndorsements = ({ unnamed }: SchemeSummary): readonly SummaryItem[] => unnamed.find(({ kind }) => kind === "endorsement")?.items.filter(({ endorsement }) => !endorsement?.hasExclusion) ?? [];
export const endorsementDetails = ({ endorsement }: SummaryItem): string => `: ${endorsement!.title}. Insurer: ${endorsement!.insurer}.`;

// The words after the rules of a warning, such as " declines on Jeweller. Check this sentence.".
const WARNING_VERB: Readonly<Record<Decision, readonly [one: string, many: string]>> = { refers: ["refers", "refer"], declines: ["declines", "decline"], both: ["refers and declines", "refer and decline"] };
export const warningText = ({ decision, values, rules }: Warning): string => ` ${WARNING_VERB[decision][rules.length === 1 ? 0 : 1]} on ${values.join(", ")}. Check this sentence.`;

// Why Assist refused a sentence. It stands after the number of the sentences.
const REFUSAL_TEXT: Readonly<Record<Refusal, string>> = {
  "no-item": "named no item",
  "unknown-item": "named an item that does not exist",
  decision: "spoke of a decision or a rule that refers or declines, which only code writes",
  insurer: "named an insurer that its items do not name",
  figure: "had a number, an amount, a percentage, or a date that its items do not have",
  question: "rested on questions only, and did not only say what the product asks",
  note: "did not keep the words of an author apart from the facts",
};

// Why a rule is in "Other rules". It stands after the number of the rules.
const OTHER_TEXT: Readonly<Record<OtherReason, string>> = {
  "no-answer": "in a part of the scheme with no answer, so the model did not group them",
  "left-out": "that the model left out",
  twice: "that the model put in two groups",
  other: "for which the model found no other subject",
};

export const summaryItemWords = ({ kind, source }: SummaryItem): string => (kind === "note" ? `author's note on ${itemWords(source)}` : itemWords(source));
// The words and the insurer of an item beside its id, because an id alone says nothing to a reader.
export const summaryItemDetails = ({ kind, rule, endorsement }: SummaryItem): string => {
  if (kind === "note") return "";
  const [words, insurer] = rule ? [rule.words, rule.insurer] : endorsement ? [endorsement.title, endorsement.insurer] : [];
  return words === undefined ? "" : ` (${words}. Insurer: ${insurer})`;
};
// The files have no button that shows all, so they name the first items and the number of the others.
const ITEMS_IN_FILE = 10;
const firstOf = (texts: readonly string[]): string => `${texts.slice(0, ITEMS_IN_FILE).join(", ")}${texts.length > ITEMS_IN_FILE ? `, and ${texts.length - ITEMS_IN_FILE} more` : ""}`;
// titles has the text of each question and page, by the key of its source. Only the files for one insurer have it.
type Titles = ReadonlyMap<string, string>;
const itemList = (items: readonly SummaryItem[], titles?: Titles): string =>
  firstOf(items.map((item) => {
    const title = item.kind === "note" ? undefined : titles?.get(sourceKey(item.source));
    return `${summaryItemWords(item)}${title ? ` (${title})` : summaryItemDetails(item)}`;
  }));
export const titlesOfItems = (facts: readonly Fact[]): Titles =>
  new Map(facts.flatMap((fact) => (fact.kind === "question" && fact.data.text ? [[sourceKey(fact.source), fact.data.text] as const] : fact.kind === "page" && fact.data.title ? [[sourceKey(fact.source), fact.data.title] as const] : [])));

// The mark of a sentence, before its items.
export const markText = ({ isEdited }: Pick<SummarySentence, "isEdited">): string =>
  isEdited ? "Edited by a person. Assist compared it with the rules, and did not check the rest. The sentence of the model named: " : "Written by the model from the items named: ";

// Such as "part 2 (rule 5001 to rule 5400, 410 items)".
export function unitWords({ number, items }: SummaryUnit): string {
  const [first, last] = [items[0]!, items.at(-1)!].map(({ source }) => itemWords(source));
  return `part ${number} (${first === last ? first : `${first} to ${last}`}, ${counted(items.length, "item")})`;
}

const partsText = (count: number): string => `${counted(count, "part")} of the scheme`;
// The words for a file that goes to one insurer. The internal words can say that a scheme has more than one insurer.
const INSURER_REFUSALS: typeof REFUSAL_TEXT = { ...REFUSAL_TEXT, insurer: "named the insurer, but its items do not name it" };
export const NOT_SENT_FOR_INSURER =
  "These kinds of items did not go to the model: the triggers, the charges, the document templates, and the ratings. So the model did not see a condition that shows or hides a question.";

const reasonsText = <Key extends string>(keys: readonly Key[], counts: Readonly<Record<Key, number>>, texts: Readonly<Record<Key, string>>): string =>
  keys.filter((key) => counts[key] > 0).map((key) => `${counts[key]} ${texts[key]}`).join("; ");

// What the summary does not have, and what the checks found, one text for each line. allRules is false when Assist did not read the rules
// in full.
export function coverageTexts({ sentences, units, refused, other, unnamed, notCompared, deciding, counts }: SchemeSummary, allRules: boolean, isForInsurer = false): string[] {
  const total = REFUSALS.reduce((sum, reason) => sum + refused[reason], 0);
  const removed = sentences.filter(({ text }) => text.trim() === "").length;
  const unitsIn = (wanted: string) => units.filter(({ state }) => state === wanted).map(({ unit }) => unitWords(unit));
  const [open, empty] = [unitsIn("no-answer"), unitsIn("no-sentence")];
  const others = OTHER_REASONS.reduce((sum, reason) => sum + other[reason], 0);
  const warned = sentences.filter(({ warnings }) => warnings.length > 0).length;
  const left = unnamed.filter(({ items }) => items.length > 0).map(({ kind, all, items }) => `${items.length} of ${kind === "rule" ? counted(all, "rule that does not refer or decline", "rules that do not refer or decline") : counted(all, kind)}`);
  return [
    ...(open.length === 0 ? [] : [`The model gave no answer for ${partsText(open.length)}, of ${units.length}: ${open.join("; ")}. The summary has no sentence from there.`]),
    ...(empty.length === 0 ? [] : [`The model answered, but no sentence shows for ${partsText(empty.length)}, of ${units.length}: ${empty.join("; ")}. Read these items yourself.`]),
    total === 0 ? "Assist refused no sentence of the model." : `Assist refused ${counted(total, "sentence")} of the model: ${reasonsText(REFUSALS, refused, isForInsurer ? INSURER_REFUSALS : REFUSAL_TEXT)}.`,
    ...(warned === 0 ? [] : [`${counted(warned, "sentence")} ${warned === 1 ? "has" : "have"} a word on which a rule refers or declines. Each one has a warning.`]),
    ...(notCompared === 0 ? [] : [`Assist did not compare the sentences with a value in words of ${counted(notCompared, "rule")}. Such a rule tests for each other value, or it has a test that Assist does not read.`]),
    ...(left.length === 0 ? [] : [`No sentence names ${left.length < 3 ? left.join(" and ") : `${left.slice(0, -1).join(", ")}, and ${left.at(-1)}`}.`]),
    ...(removed === 0 ? [] : [`A person removed ${counted(removed, "sentence")}.`]),
    ...(allRules ? [] : ["Assist did not read all the rules. So the rules that refer or decline can be more than those here."]),
    deciding === 0
      ? `No rule ${isForInsurer ? "in this document" : "that Assist read, and that runs,"} refers or declines.`
      : `${counted(deciding, "rule")} ${isForInsurer ? `in this document ${deciding === 1 ? "refers or declines" : "refer or decline"}` : `that Assist read, and that ${deciding === 1 ? "runs, refers or declines" : "run, refer or decline"}`}. Each one is in exactly one group.`,
    ...(others === 0 ? [] : [`“${OTHER_RULES}” has ${counted(others, "rule")}: ${reasonsText(OTHER_REASONS, other, OTHER_TEXT)}.`]),
    ...inputTexts(counts, isForInsurer),
  ];
}

export const NOT_SENT =
  "These kinds of items did not go to the model: the triggers, the charges, the default insurers, the document templates, the lookups, and the ratings. So the model did not see a condition that shows or hides a question.";

// What did not go to the model.
export function inputTexts({ rulesOff, notesLeft, hidden, held }: InputCounts, isForInsurer = false): string[] {
  return [
    isForInsurer ? NOT_SENT_FOR_INSURER : NOT_SENT,
    ...(rulesOff === 0 ? [] : [`${counted(rulesOff, "rule")} did not go to the model, because ${rulesOff === 1 ? "it does" : "they do"} not run.`]),
    ...(hidden === 0 ? [] : [`${counted(hidden, "page or question", "pages or questions")} did not go to the model in full, because a trigger always hides ${hidden === 1 ? "it, or a column of it" : "them, or a column of them"}.`]),
    ...(notesLeft === 0 ? [] : [`${counted(notesLeft, "note")} did not go to the model, because the item of ${notesLeft === 1 ? "the note" : "each note"} did not go.`]),
    ...(held === 0 ? [] : [`Assist held back a part of ${counted(held, "item")}, because the part can hold a password, a key, or a bank number, or because Assist does not know its type.`]),
  ];
}

const upperFirst = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
// Such as "Rule 5002 declines on Jeweller. Check this sentence.".
export const warningLine = (warning: Warning): string => `${upperFirst(firstOf(warning.rules.map(summaryItemWords)))}${warningText(warning)}`;

const bullets = (items: readonly DocxText[]): MarkdownBlock => ({ kind: "list", ordered: false, items });
const heading = (level: 3 | 4, text: string): MarkdownBlock => ({ kind: "heading", level, text });
const paragraph = (text: string): MarkdownBlock => ({ kind: "paragraph", text });

// The files have no closed group. So each rule has one line, and "Rules" has its parts. With more rules than this, the lines have a section
// of their own at the end, and the summary near the top has the groups only.
const RULES_AT_TOP = 50;
const isLong = ({ deciding }: SchemeSummary): boolean => deciding > RULES_AT_TOP;
export const SUMMARY_RULES_TITLE = "Rules that refer or decline, by subject";
const RULES_PLACE = `The full list is in the section “${SUMMARY_RULES_TITLE}”, at the end of this document.`;
const groupBlocks = (group: SummaryGroup): MarkdownBlock[] => [heading(4, groupTitle(group)), bullets(group.rules.map((item) => `${upperFirst(summaryItemWords(item))}${ruleDetails(item)}`))];

function rulesSection({ groups, deciding }: SchemeSummary, isForInsurer: boolean): SpecSection {
  const entries = DECISIONS.flatMap((decision) => {
    const own = groups.filter((group) => group.decision === decision);
    return own.map((group, index) => ({ items: group.rules.length, blocks: [...(index === 0 ? [heading(3, DECISION_TEXT[decision].title)] : []), ...groupBlocks(group)] }));
  });
  return { id: "summary-rules", title: SUMMARY_RULES_TITLE, layer: "fact", count: deciding, lead: isForInsurer ? READER_GROUPS_LEAD : GROUPS_LEAD, entries };
}

// What stands after a sentence, and the lines on its warnings. In a file for an insurer, the person decided on each warning before the download.
function sentenceLines(sentence: SummarySentence): DocxText[] {
  return [
    [sentence.text.trim(), ` (${markText(sentence)}${itemList(sentence.items)}.)`],
    ...sentence.warnings.map((warning): DocxText => [{ text: "Warning on the sentence above: ", bold: true }, warningLine(warning)]),
  ];
}
const readerLines = ({ text, items, isEdited }: SummarySentence, titles: Titles): DocxText[] => [[text.trim(), ` (${isEdited ? "A person changed this sentence. " : ""}Items: ${itemList(items, titles)}.)`]];

// titles is there for the document of one insurer.
function summarySection(summary: SchemeSummary, allRules: boolean, titles?: Titles): SpecSection {
  const isForInsurer = titles !== undefined;
  const { sentences, groups } = summary;
  const endorsements = (lead: string, items: readonly SummaryItem[]) => [paragraph(lead), bullets(items.map((item) => `${upperFirst(summaryItemWords(item))}${endorsementDetails(item)}`))];
  const unnamed = unnamedEndorsements(summary);
  const readerExclusions = [paragraph(READER_EXCLUSIONS), ...(summary.exclusions.length === 0 ? [] : endorsements(READER_EXCLUSIONS_LEAD, summary.exclusions))];
  const exclusions = isForInsurer ? readerExclusions : [
    ...(summary.exclusions.length === 0 ? [paragraph(exclusionsText(summary, false))] : endorsements(exclusionsText(summary, false), summary.exclusions)),
    ...(unnamed.length === 0 ? [] : endorsements(UNNAMED_LEAD, unnamed)),
  ];
  const parts = SUMMARY_PARTS.map((part): MarkdownBlock[] => {
    const own = sentences.filter((sentence) => sentence.part === part && sentence.text.trim() !== "");
    const lines = own.flatMap((sentence) => (titles ? readerLines(sentence, titles) : sentenceLines(sentence)));
    return [heading(3, PART_TITLE[part]), lines.length === 0 ? paragraph(NO_SENTENCE) : bullets(lines), ...(part === "covers" ? exclusions : [])];
  });
  const decisions = DECISIONS.map((decision): MarkdownBlock[] => {
    const own = groups.filter((group) => group.decision === decision);
    const { title } = DECISION_TEXT[decision];
    const none = noGroupText(decision, isForInsurer);
    if (own.length === 0) return none === undefined ? [] : [heading(3, title), paragraph(none)];
    return [heading(3, title), paragraph(isForInsurer ? READER_GROUPS_LEAD : GROUPS_LEAD), ...(isLong(summary) ? [paragraph(RULES_PLACE), bullets(own.map(groupTitle))] : own.flatMap(groupBlocks))];
  });
  const missing = isForInsurer ? [] : [heading(3, "What the summary does not have"), bullets(coverageTexts(summary, allRules))];
  return { id: "summary", title: "Summary", layer: "summary", entries: [...parts, ...decisions, ...(missing.length === 0 ? [] : [missing])].map((blocks) => ({ items: 0, blocks })) };
}

// The document with the summary directly after the scheme, and a long list of its rules at the end. Without a summary, the caller uses the document as it is.
export function withSummary(document: Specification, summary: SchemeSummary): Specification {
  const [first, ...rest] = document.sections;
  const section = summarySection(summary, document.facts.counts.rules !== null, document.forInsurer && titlesOfItems(document.facts.facts));
  const own = document.gapLine === undefined ? section : { ...section, lead: `${document.gapLine} The summary can miss what stands there.` };
  return { ...document, sections: [first!, own, ...rest, ...(isLong(summary) ? [rulesSection(summary, document.forInsurer !== undefined)] : [])] };
}

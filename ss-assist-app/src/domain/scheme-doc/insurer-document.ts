import { dateWords } from "../case/date-words";
import { counted } from "../chat/index-text";
import type { DocxText } from "../office/docx";
import type { MarkdownBlock } from "../office/markdown";
import type { ComparisonType } from "../question-set/types";
import {
  bullets, COMPARISON_TEXT, specificationMarkdown, controlParts, factorText, gapLineOf, heading, itemWords, joined, line, NOT_FULL, ofKind, paragraph, PART_TEXT, ratingRow, tableEntries, timeWords, upperFirst, VERSION_TEXT, yesNo, yesOnly,
  type ColumnData, type LAYER_TEXT, type NotePlace, type SectionId, type Specification, type SpecEntry, type SpecSection,
} from "./document";
import { NO_LIST, typeWords, type InsurerVersion } from "./insurer";
import { buildSummary, summaryInput } from "./summary";
import { markdownTexts } from "./other-insurer-check";
import { withSummary } from "./summary-section";
import { sourceKey, type Fact, type FactOf, type FactSource, type PartName } from "./types";

// The document for one insurer (slice 13 Task 34). It reads the facts of insurer.ts only, and never those of the internal document. So it
// can show each value that the facts have. No word of this file says that a scheme can have more than one insurer.

const LAYERS: typeof LAYER_TEXT = {
  about: { name: "About this document", what: "SchemeServe Assist made this document from the record of the scheme. The sender chose what it holds." },
  fact: { name: "Facts", what: "These facts come from the record of the scheme. A note of an author has a frame and a date. A note is not a fact." },
  summary: { name: "Summary", what: "A model wrote the sentences from the items that stand after them. The sentences do not name each item of this document. Read the items, because the items decide." },
  note: { name: "Notes", what: "These are the words of an author. They are not facts from the record of the scheme." },
};

const dayWords = (iso: string): string => dateWords(iso.slice(0, 10));
const noteHead = ({ source, data }: FactOf<"note">): string => `Note of the author on ${itemWords(source)}, ${dayWords(data.savedAt)}`;
// The line on the factors is in each version without all the values, so it does not tell if a factor stays out.
const FACTORS = "A rating can have a factor that this document does not show.";
// hasRows is false when no rating of the document has its values.
function valuesText(hasValues: boolean, hasRows: boolean): string {
  if (!hasValues) return `This document holds no rating values. It gives names of rating factors, and no figure of a rating. A text can have an amount. ${FACTORS}`;
  return hasRows ? "This document holds rating values, such as rates, fees, loads, discounts, and commissions." : `This document holds no values of a rating. A charge or a rule can have a figure. ${FACTORS}`;
}
// This line is in each version, so it does not tell if a trigger stays out.
const CONDITIONS = "A question or a page can have a condition that this document does not show.";
const NO_VALUES = "This document does not have the values of this rating.";
const EMPTY = "This document has no item here.";
// The line on the rules that the document does not have. Nic decides on its words, so they stand in one place.
const RULES_LEFT = (count: number, what: string): string => (count === 0 ? `This ${what} leaves out no rule of the scheme that Assist read.` : `This ${what} leaves out ${counted(count, "rule")} of the scheme.`);

// what is the word for the output: the document, or the file of the scheme tables (tables.ts).
export function rulesLeftText({ rulesLeft, gapParts }: InsurerVersion, what = "document"): string {
  const all = gapParts.includes("rules") ? " Assist did not read all the rules, so the number can be higher." : "";
  return `${RULES_LEFT(rulesLeft, what)}${all}`;
}

// This document has no type name of SchemeServe.
export const controlLines = (control: Parameters<typeof controlParts>[0]) => controlParts(control).filter(([label]) => label !== "Type in SchemeServe").map(([label, value]) => [label, label === "Shows only for" ? String(value).split(", ").map(typeWords).join(", ") : value] as const);

function columnRow({ includeHour, ...column }: ColumnData): string[] {
  const parts = [...controlLines(column), ...(includeHour ? [["Includes the hour", "Yes"] as const] : [])];
  return [column.text ?? "", parts.map(([label, value]) => `${label}: ${value}`).join("; ")];
}

function questionBlocks({ data }: FactOf<"question">): MarkdownBlock[] {
  const { page: _page, name, text, riskGroup, columns = [], terms, maxPageLimit, maxQuestionsPerPage, ...control } = data;
  return [
    heading(4, `Question ${name}: ${text}`),
    ...bullets([
      ...controlLines({ ...control, name: null, text: undefined }).flatMap(([label, value]) => line(label, value)),
      ...line("Policy terms", terms?.join(", ")),
      ...line("Maximum number of pages", maxPageLimit),
      ...line("Maximum number of questions on a page", maxQuestionsPerPage),
      ...line("Risk group", riskGroup),
    ]),
    ...(columns.length === 0 ? [] : [{ kind: "table", head: ["Column", "Details"], rows: columns.map(columnRow), widths: [3, 5] } satisfies MarkdownBlock]),
  ];
}

function triggerText({ action, targetKind, target, conditions, hidden }: FactOf<"trigger">["data"], targets: ReadonlyMap<string, string>): DocxText {
  const item = `the ${targetKind} ${targets.get(`${targetKind} ${target}`) ?? target}`;
  if (hidden) return [{ text: "Hidden: ", bold: true }, `the scheme hides ${item} at all times`];
  const when = conditions.map(({ question, comparison, value, column }) => `${question} ${COMPARISON_TEXT[comparison as ComparisonType] ?? comparison} ${value === null ? "no value" : `“${value}”`}${column === undefined ? "" : ` (column ${column})`}`);
  return [{ text: `${action}: `, bold: true }, `${item}, ${when.length === 0 ? "with no condition" : `when ${when.join(" and ")}`}`];
}

// The words have each condition and each action of the rule. The parts in the form of SchemeServe have system ids, so they are not here.
function ruleBlocks({ data: { ruleId, words, recordType, status, position, actions } }: FactOf<"rule">): MarkdownBlock[] {
  const reasons = actions.flatMap(({ parameters = [] }) => parameters.flatMap(({ name, value }) => (name === "Reason" ? [value] : [])));
  return [
    heading(3, `Rule ${ruleId}`),
    ...bullets([
      ...line("In words", words),
      ...reasons.flatMap((reason) => line("Reason", reason)),
      ...line("Record type", recordType ? typeWords(recordType) : "None"),
      ...line("Status", status ?? "None"),
      ...line("Place in the run order of the status, in this document", position ?? "The rule does not run"),
    ]),
  ];
}

function chargeText({ name, type, basis, riskGroup, coverColumn, value }: FactOf<"charge">["data"]): DocxText {
  return [{ text: "Charge: ", bold: true }, joined([name ?? "", type && typeWords(type), `basis ${typeWords(basis).toLowerCase()}`, riskGroup && `risk group ${riskGroup}`, coverColumn && `cover from ${coverColumn}`, value !== undefined && `value ${value}`])];
}

type Growing = { source?: FactSource; items: number; blocks: MarkdownBlock[] };

function addTo({ blocks }: Growing, item: DocxText, title?: string) {
  const last = blocks.at(-1);
  if (last?.kind === "list") blocks[blocks.length - 1] = { ...last, items: [...last.items, item] };
  else blocks.push(...(title === undefined ? [] : [heading(4, title)]), ...bullets([item]));
}

// The name of the file: no name and no id of the scheme.
export const insurerFileName = (what: string, name: string, readAt: string): string => {
  const slug = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
  return `${what}-for-${slug || "insurer"}-${readAt.slice(0, 10)}`;
};

// hasValues is the answer of the person to "Include rating values".
export function insurerSpecification(version: InsurerVersion, made: Date, hasValues: boolean): Specification {
  const { facts, insurer, gapParts } = version;
  const { scheme, readAt, counts, leftOut, cautions } = facts;
  const targets = new Map<string, string>([
    ...ofKind(facts.facts, "page").map(({ data }) => [`page ${data.id}`, data.title?.trim() ? `“${data.title}” (page ${data.id})` : `${data.id}`] as const),
    ...ofKind(facts.facts, "question").flatMap(({ data }) => [[`question ${data.name}`, `“${data.text}” (question ${data.name})`] as const, ...(data.columns ?? []).map((column) => [`question ${data.name}_${column.name}`, `“${column.text}” in “${data.text}” (question ${data.name})`] as const)]),
  ]);

  const lists = { scheme: [] as Growing[], pages: [] as Growing[], "page-triggers": [] as Growing[], "risk-groups": [] as Growing[], rules: [] as Growing[], endorsements: [] as Growing[], ratings: [] as Growing[] };
  let current: Growing | undefined;
  let triggers: Growing | undefined;
  const start = (list: Growing[], source: FactSource, blocks: MarkdownBlock[], items = 1) => list.push((current = { source, items, blocks }));
  const placed: { note: FactOf<"note">; item: Fact | undefined; entry: Growing }[] = [];
  const noted = new Map<string, string>();
  const rows = [
    ...(scheme.name ? [["Scheme", scheme.name]] : []),
    ["Insurer", insurer.name],
    ["Version of the question set", VERSION_TEXT[scheme.version]],
    ["Read started", timeWords(readAt)],
    ["Read ended", timeWords(made.toISOString())],
    ["Rating values", valuesText(hasValues, ofKind(facts.facts, "rating-values").length > 0)],
  ];

  const withValues = new Set(ofKind(facts.facts, "rating-values").map(({ source }) => sourceKey(source)));
  facts.facts.forEach((fact, index) => {
    switch (fact.kind) {
      case "scheme":
        start(lists.scheme, fact.source, [{ kind: "table", head: ["Part", "Value"], rows, widths: [1, 2] }], 0);
        break;
      case "page": {
        const { id, title, isPostQuote, quoteTypes } = fact.data;
        triggers = undefined;
        start(lists.pages, fact.source, [heading(3, title?.trim() ? `Page ${id}: ${title}` : `Page ${id}`), ...bullets([...line("After the quote", yesOnly(isPostQuote)), ...line("Shows only for", quoteTypes && (quoteTypes.map(typeWords).join(", ") || "no quote type"))])], 0);
        break;
      }
      case "question": {
        start(lists.pages, fact.source, questionBlocks(fact));
        const first = noted.get(sourceKey(fact.source));
        if (first !== undefined) current!.blocks.push(paragraph(`The note on this question is at its first place, on page ${first}.`));
        break;
      }
      case "trigger":
        if (fact.data.targetKind === "page") lists["page-triggers"].push({ source: fact.source, items: 1, blocks: bullets([triggerText(fact.data, targets)]) });
        else {
          if (!triggers) lists.pages.push((triggers = { items: 0, blocks: [heading(4, `Triggers of page ${fact.data.page}`)] }));
          addTo(triggers, triggerText(fact.data, targets));
        }
        break;
      case "risk-group": {
        const { name, reportName, isAddOn } = fact.data;
        start(lists["risk-groups"], fact.source, [heading(3, name?.trim() || "Risk group with no name"), ...bullets([...line("Name in reports", reportName), ...line("Add-on", yesNo(isAddOn))])]);
        break;
      }
      case "charge":
        // SchemeServe gives a discount one time with no value, and one time with the value of this insurer.
        if (fact.data.value === undefined && facts.facts.some((one) => one.kind === "charge" && one.data.value !== undefined && sourceKey(one.source) === sourceKey(fact.source) && one.data.name === fact.data.name)) break;
        if (current) addTo(current, chargeText(fact.data), "Charges, discounts, and loads");
        break;
      case "rule":
        start(lists.rules, fact.source, ruleBlocks(fact));
        break;
      case "endorsement": {
        const { id, code, title, type, body } = fact.data;
        start(lists.endorsements, fact.source, [heading(3, `Endorsement ${id}: ${[code, title].filter((text) => text?.trim()).join(": ") || "No title"}`), ...bullets([...line("Type", type && typeWords(type)), ...line("Wording", body || "None")])]);
        break;
      }
      case "rating": {
        const { ratingId, riskGroup, recordTypes, from, to, factors } = fact.data;
        start(lists.ratings, fact.source, [heading(3, `Rating ${ratingId}: ${riskGroup}`), ...bullets([...line("Record types", recordTypes.map(typeWords).join(", ")), ...line("From", from), ...line("To", to), ...(factors?.flatMap(factorText) ?? line("Factors", "Assist did not read this rating.")), ...(hasValues && factors !== null && !withValues.has(sourceKey(fact.source)) ? [NO_VALUES] : [])])]);
        break;
      }
      case "rating-values":
        if (fact.data.rows.length === 0 && current) addTo(current, [{ text: "Rows: ", bold: true }, "None"]);
        lists.ratings.push(...tableEntries(["Table", "Row", "Conditions", "Actions"], fact.data.rows.map(ratingRow), [1, 1, 6, 3], fact.source).map((entry) => ({ ...entry, blocks: [...entry.blocks] })));
        break;
      case "note": {
        // insurer.ts keeps a note only directly after its item.
        const item = facts.facts[index - 1];
        if (!current) break;
        current.blocks.push({ kind: "quote", head: noteHead(fact), text: fact.data.text });
        placed.push({ note: fact, item, entry: current });
        if (item?.kind === "question") noted.set(sourceKey(item.source), item.data.page);
        break;
      }
      // The first section has the insurer, and a table has the documents. insurer.ts lets no other kind in.
      case "insurer":
      case "document":
      case "default-insurer":
      case "lookup":
        break;
    }
  });

  const PARTS: readonly PartName[] = ["pages", "questions", "triggers", "riskGroups", "rules", "endorsements", "documents", "ratings"];
  const countRows = PARTS.map((part) => [PART_TEXT[part], counts[part] === null ? "Not read in full. See “Gaps”." : String(counts[part])]);
  const part = (id: SectionId, title: string, name: PartName, entries: readonly SpecEntry[], unit?: string): SpecSection => {
    const isWhole = counts[name] !== null;
    const lead = !isWhole ? NOT_FULL : entries.length === 0 ? EMPTY : undefined;
    return { id, title, layer: "fact", count: isWhole ? entries.reduce((sum, { items }) => sum + items, 0) : null, ...(unit === undefined ? {} : { unit }), ...(lead === undefined ? {} : { lead }), entries };
  };
  const first: SpecSection = { id: "scheme", title: "The scheme", layer: "about", entries: [...lists.scheme, { items: 0, blocks: [heading(3, "Number of items in this document"), { kind: "table", head: ["Part", "Number"], rows: countRows, widths: [1, 2] }] }] };
  const body: SpecSection[] = [
    part("pages", "Pages and questions", "questions", lists.pages, "question"),
    part("page-triggers", "Triggers of pages", "triggers", lists["page-triggers"]),
    part("risk-groups", "Risk groups", "riskGroups", lists["risk-groups"]),
    part("rules", "Rules", "rules", lists.rules),
    part("endorsements", "Endorsements", "endorsements", lists.endorsements),
    part("documents", "Document templates", "documents", tableEntries(["Name"], ofKind(facts.facts, "document").map(({ data }) => [data.name ?? ""]), [1])),
    part("ratings", "Ratings", "ratings", lists.ratings),
  ];
  const notes = placed.map(({ note, item, entry }): NotePlace => {
    const section = body.find(({ entries }) => entries.includes(entry)) ?? first;
    const name = item?.kind === "page" || item?.kind === "endorsement" ? item.data.title : item?.kind === "question" ? item.data.text : undefined;
    return { item: upperFirst(`${itemWords(note.source)}${name ? `: ${name}` : ""}`), author: "", date: dayWords(note.data.savedAt), section: section.id, sectionTitle: section.title, entry: Math.max(0, section.entries.indexOf(entry)), head: noteHead(note) };
  });
  const withNotes = (section: SpecSection): SpecSection => ({ ...section, notes: notes.filter(({ section: id }) => id === section.id).length });
  const noteList: SpecSection = { id: "note-list", title: "Notes of the authors", layer: "about", count: notes.length, entries: tableEntries(["Item", "Date", "Section"], notes.map(({ item, date, sectionTitle: section }) => [item, date, section]), [4, 3, 3]) };

  const leftRows = leftOut.map(({ part: name, what, count, items = [] }) => [PART_TEXT[name], what, count === null ? "Not counted" : String(count), items.map(itemWords).join(", ")]);
  const gaps: SpecSection = {
    id: "gaps",
    title: "Gaps",
    layer: "about",
    count: gapParts.length,
    unit: "part",
    lead: `This document is not the whole record of the scheme. ${rulesLeftText(version)} ${CONDITIONS}`,
    entries: [
      ...(gapParts.length === 0 ? [] : [{ items: 0, blocks: bullets(gapParts.flatMap((name) => line(PART_TEXT[name], "Assist did not read this part in full. So this document can miss an item of it."))) }]),
      { items: 0, blocks: [heading(3, "What to know about the facts"), ...bullets(cautions.flatMap(({ part: name, text }) => line(PART_TEXT[name], text)))] },
      ...(leftRows.length === 0 ? [] : [{ items: 0, blocks: [heading(3, "What this document does not show of its items"), { kind: "table", head: ["Part", "Left out", "Number", "Items"], rows: leftRows, widths: [3, 4, 2, 4] } satisfies MarkdownBlock] }]),
    ],
  };
  const gapLine = gapLineOf(facts);
  const plainTitle = `Product specification for ${insurer.name}`;
  return {
    facts,
    made,
    title: scheme.name ? `${plainTitle}: ${scheme.name}` : plainTitle,
    ...(gapLine === undefined ? {} : { gapLine }),
    notes,
    sections: [withNotes(first), ...(notes.length === 0 ? [] : [noteList]), gaps, ...body.map(withNotes)],
    forInsurer: { name: insurer.name, plainTitle, header: `For ${insurer.name}. Read started ${timeWords(readAt)}`, fileName: insurerFileName("product-specification", insurer.name, readAt), layers: LAYERS },
  };
}

// The texts that Assist itself writes in the document of this version: the document of the same facts, with no text of the scheme. A name
// that is also here is of no use for the search of other-insurer-check.ts.
const NO_TEXT = "\uE000";
const OWN_FIELDS: ReadonlySet<string> = new Set(["id", "page", "target", "targetKind", "comparison", "state", "savedAt", "version"]);
const masked = (value: unknown, key = ""): unknown => {
  if (typeof value === "string") return OWN_FIELDS.has(key) || value === "" || value === "Reason" || value === NO_LIST ? value : NO_TEXT;
  if (Array.isArray(value)) return value.map((one) => masked(one));
  return typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([name, one]) => [name, masked(one, name)])) : value;
};
// The version with no text of the scheme.
export function maskedVersion(version: InsurerVersion): InsurerVersion {
  const { facts } = version;
  return { ...version, facts: { ...facts, scheme: { ...facts.scheme, name: NO_TEXT }, facts: facts.facts.map((fact) => ({ ...fact, data: masked(fact.data) }) as Fact) } };
}
export function fixedTexts(version: InsurerVersion, made: Date, hasValues: boolean): string[] {
  const plain = maskedVersion(version);
  const document = insurerSpecification(plain, made, hasValues);
  const whole = withSummary(document, buildSummary(summaryInput(plain.facts.facts), []));
  return [...new Set([...markdownTexts(specificationMarkdown(whole)), whole.forInsurer!.header, whole.forInsurer!.fileName])];
}

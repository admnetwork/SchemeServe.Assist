import { dateWords } from "../case/date-words";
import { counted } from "../chat/index-text";
import { writeDocx, type DocxText } from "../office/docx";
import { markdownLayout, quoteTable, type MarkdownBlock } from "../office/markdown";
import type { ComparisonType } from "../question-set/types";
import { sourceKey, type Fact, type FactOf, type FactSource, type PartName, type SchemeFacts, type TriggerCondition } from "./types";

// The internal specification of a scheme (slice 13 Task 32). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The product
// specification". One list of sections gives the page, the Markdown, and the DOCX, so the three have the same text. Pure
// functions: the clock of made comes from the caller.
// The reader always sees who wrote a statement. Each section has the mark of its layer, and each note is a quote with its author
// and date. So the words of a person never stand between the facts.
// Each name, text, and value is source text. The page shows it as plain text, and each writer escapes it.

export type Layer = "about" | "fact" | "note";

// The words of each mark. The page shows them too.
export const LAYER_TEXT: Readonly<Record<Layer, { name: string; what: string }>> = {
  about: { name: "About this document", what: "Assist wrote this part from its reads of SchemeServe." },
  fact: { name: "Facts", what: "Assist read these facts from SchemeServe. An author's note between them has a frame, a name, and a date." },
  note: { name: "Author's notes", what: "These are the words of the authors. They are not facts from SchemeServe." },
};

// One item, or one part of a long table. source is the item that the entry is about.
export type SpecEntry = Readonly<{ source?: FactSource; blocks: readonly MarkdownBlock[] }>;

export type SectionId = "scheme" | "gaps" | "insurers" | "pages" | "page-triggers" | "risk-groups" | "rules" | "endorsements" | "documents" | "lookups" | "ratings" | "notes";

// count is the number of the items, or null when Assist did not read them in full. Undefined for a section with no items.
export type SpecSection = Readonly<{ id: SectionId; title: string; layer: Layer; count?: number | null; lead?: string; entries: readonly SpecEntry[] }>;

export type Specification = Readonly<{ facts: SchemeFacts; made: Date; title: string; sections: readonly SpecSection[] }>;

export const VERSION_TEXT = { saved: "Saved", published: "Published" } as const;

export const INTERNAL_TEXT = "Internal. This document has commercial data, such as rates. Do not send it to an insurer or a broker.";

const PART_TEXT: Readonly<Record<PartName | "scheme", string>> = {
  scheme: "Scheme",
  insurers: "Insurers",
  pages: "Pages",
  questions: "Questions",
  triggers: "Triggers",
  riskGroups: "Risk groups",
  rules: "Rules",
  endorsements: "Endorsements",
  documents: "Document templates",
  lookups: "Lookups",
  ratings: "Ratings",
  notes: "Author's notes",
};

// Such as "24 December 2026, 10:15 UTC". The text names the zone, because a reader can be in another one.
export const timeWords = (iso: string): string => `${dateWords(iso.slice(0, 10))}, ${iso.slice(11, 16)} UTC`;

// The parts of an entry

const heading = (level: 3 | 4, text: string): MarkdownBlock => ({ kind: "heading", level, text });
const bullets = (items: readonly DocxText[]): MarkdownBlock[] => (items.length === 0 ? [] : [{ kind: "list", ordered: false, items }]);
const paragraph = (text: string): MarkdownBlock => ({ kind: "paragraph", text });

// "Label: value", or nothing when there is no value.
const line = (label: string, value: string | number | null | undefined): DocxText[] => (value === undefined || value === null || value === "" ? [] : [[{ text: `${label}: `, bold: true }, String(value)]]);
const yesNo = (value: boolean): string => (value ? "Yes" : "No");
const joined = (parts: readonly (string | false | undefined)[]): string => parts.filter(Boolean).join("; ");

// The rows of one table in a list. A long table goes in parts, so that the page can show a part of it.
const TABLE_ROWS = 100;
function tableEntries(head: readonly string[], rows: readonly (readonly string[])[], widths: readonly number[], source?: FactSource): SpecEntry[] {
  return Array.from({ length: Math.ceil(rows.length / TABLE_ROWS) }, (_, index) => ({
    ...(source ? { source } : {}),
    blocks: [{ kind: "table", head, rows: rows.slice(index * TABLE_ROWS, (index + 1) * TABLE_ROWS), widths }],
  }));
}

function noteBlocks({ state, name, text, author, savedAt }: FactOf<"note">["data"], source?: FactSource): MarkdownBlock[] {
  const place = source === undefined ? [] : [
    heading(3, `${source.kind} ${source.id}`),
    ...bullets([
      ...line("Item", state === "gone" ? "Item not found. The scheme does not have this item now." : "Assist could not check if the scheme has this item."),
      ...line("Name of the item at the last save of the note", name),
    ]),
  ];
  return [...place, { kind: "quote", head: `Author's note by ${author}, ${timeWords(savedAt)}`, text }];
}

type QuestionData = FactOf<"question">["data"];
type ControlData = Pick<QuestionData, "type" | "required"> & Partial<QuestionData>;

const optionText = (option: NonNullable<QuestionData["options"]>[number]): string => (option === null ? "(empty)" : typeof option === "string" ? option : `${option.value ?? "(empty)"} (key ${option.key ?? "(empty)"})`);

// What a question and a column have in common, as pairs of a label and a value.
type Part = readonly [label: string, value: string | number | null | undefined];
const yesOnly = (value: boolean | undefined): string | undefined => (value ? "Yes" : undefined);
function controlParts(control: ControlData): Part[] {
  return [
    ["Type in SchemeServe", control.type],
    ["Required", yesNo(control.required)],
    ["Read only", yesOnly(control.readOnly)],
    ["Shows only for", control.quoteTypes && (control.quoteTypes.join(", ") || "no quote type")],
    ["Options", control.options?.map(optionText).join("; ")],
    ["Lookup", control.lookup],
    ["Help text", control.help],
    ["Information text", control.info],
    ["Link text", control.linkText],
    ["Limit in the past, in days", control.minDays],
    ["Limit in the past, in months", control.minMonths],
    ["Limit in the past, in years", control.minYears],
    ["Limit in the future, in days", control.maxDays],
    ["Limit in the future, in months", control.maxMonths],
    ["Limit in the future, in years", control.maxYears],
    ["Minimum date offset", control.minDateOffset],
    ["Maximum date offset", control.maxDateOffset],
    ["Includes the time", yesOnly(control.includeTime)],
    ["Maximum length", control.maxWordLength],
    ["File types", control.uploadTypes],
  ];
}

const isThere = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

function questionBlocks({ data, source }: FactOf<"question">): MarkdownBlock[] {
  const columns = (data.columns ?? []).map((column) => [
    column.text || column.name || "No name",
    column.name ?? "No system id",
    joined([...controlParts(column).filter(([, value]) => isThere(value)).map(([label, value]) => `${label}: ${value}`), column.includeHour && "Includes the hour: Yes"]),
  ]);
  return [
    heading(4, data.text || data.name || `Question ${source.id}`),
    ...bullets([
      ...line("System id", data.name ?? "None"),
      ...controlParts(data).flatMap(([label, value]) => line(label, value)),
      ...line("Policy terms", data.terms?.join(", ")),
      ...line("Maximum number of pages", data.maxPageLimit),
      ...line("Maximum number of questions on a page", data.maxQuestionsPerPage),
      ...line("Risk group", data.riskGroup),
    ]),
    ...(columns.length === 0 ? [] : [{ kind: "table", head: ["Column", "System id", "Details"], rows: columns, widths: [3, 3, 5] } satisfies MarkdownBlock]),
  ];
}

function chargeText({ name, systemId, type, basis, riskGroup, coverColumn, insurer, value }: FactOf<"charge">["data"]): DocxText {
  const label = value === undefined ? "Charge" : insurer === undefined ? "Charge with a default value" : `Charge for ${insurer}`;
  return [
    { text: `${label}: `, bold: true },
    joined([name || systemId || "No name", isThere(name) && isThere(systemId) && `system id ${systemId}`, type, `basis ${basis}`, riskGroup && `risk group ${riskGroup}`, coverColumn && `cover from the column ${coverColumn}`, value !== undefined && `value ${value}`]),
  ];
}

// The triggers

// A comparison with no words here shows as SchemeServe names it.
const COMPARISON_TEXT: Partial<Record<ComparisonType, string>> = {
  EQUAL: "is",
  NOT_EQUAL: "is not",
  GREATER_THAN: "is more than",
  LESS_THAN: "is less than",
  CONTAINS: "contains",
  NOT_CONTAINS: "does not contain",
  REGEX: "matches the pattern",
  NOT_REGEX: "does not match the pattern",
};

type Names = Readonly<{ questions: ReadonlyMap<string, string>; pages: ReadonlyMap<string, string> }>;

const named = (id: string | null, names: ReadonlyMap<string, string>): string => {
  if (id === null) return "an item with no name";
  const text = names.get(id);
  return text ? `“${text}” (${id})` : id;
};

function conditionText({ question, comparison, value, valueType, parameter, column, withheld }: TriggerCondition, { questions }: Names): string {
  const compared = value === null ? (withheld ? "a value that Assist held back" : "no value") : `“${value}”`;
  const more = joined([valueType !== "String" && `value type ${valueType}`, parameter && `parameter ${parameter}`, column !== undefined && `column ${column}`, withheld && value !== null && "Assist held back a part"]);
  return `${named(question, questions)} ${COMPARISON_TEXT[comparison as ComparisonType] ?? comparison} ${compared}${more === "" ? "" : ` (${more})`}`;
}

// Core shows or hides the target when each condition of the trigger is true (domain/ingest/in-play.ts).
function triggerText({ data }: FactOf<"trigger">, names: Names): DocxText {
  const target = `the ${data.targetKind} ${named(data.target, data.targetKind === "page" ? names.pages : names.questions)}`;
  if (data.hidden) return [{ text: "Hidden: ", bold: true }, `the editor of SchemeServe hides ${target} at all times`];
  const when = data.conditions.length === 0 ? "with no condition" : `when ${data.conditions.map((condition) => conditionText(condition, names)).join(" and ")}`;
  return [{ text: `${data.action}: `, bold: true }, `${target}, ${when}`];
}

// The rules

type RuleData = FactOf<"rule">["data"];
type RulePart = RuleData["actions"][number] & Partial<Pick<RuleData["conditions"][number], "operator" | "testValue">>;

const HELD_BACK = "Assist held back a part, because it can hold a password or a key, or because Assist does not know its type.";

// The words, and then the parts as SchemeServe has them, so that the reader can check the words.
function partText({ type, words, parameters = [], withheld, operator, testValue }: RulePart): string {
  const raw = joined([`type ${type}`, ...parameters.map(({ name, value }) => `${name} = ${value}`), operator && `operator ${operator}`, testValue !== undefined && testValue !== "" && `test value ${testValue}`]);
  return `${withheld ? HELD_BACK : (words ?? "Assist has no words for this part.")} (${raw})`;
}

// Bullets, and no ordered list: Word permits 2,047 lists, and each ordered list is one of them (domain/office/docx.ts).
function ruleBlocks({ data }: FactOf<"rule">): MarkdownBlock[] {
  return [
    heading(3, `Rule ${data.ruleId}`),
    ...bullets([
      ...line("In words", data.words ?? (data.withheld ? HELD_BACK : "Assist has no words for the whole rule. Read its parts.")),
      ...line("Insurer", data.insurer),
      ...line("Record type", data.recordType ?? "None"),
      ...line("Status", data.status ?? "None"),
      ...line("State", data.on ? "On" : "Off"),
      ...line("Priority", data.priority),
      ...line("Place in the run order of the status", data.position ?? "The rule does not run"),
      ...data.conditions.flatMap((part) => line("Condition", partText(part))),
      ...(data.conditions.length === 0 ? line("Condition", "None") : []),
      ...data.actions.flatMap((part) => line("Action", partText(part))),
      ...(data.actions.length === 0 ? line("Action", "None") : []),
    ]),
  ];
}

// The ratings

type RatingItem = FactOf<"rating-values">["data"]["rows"][number]["conditions"][number];

function ratingItemText(item: RatingItem): string {
  const { name, parameter, value, rangeMin, rangeMax, withheld } = item as { name: string; parameter?: string; value?: unknown; rangeMin?: unknown; rangeMax?: unknown; withheld?: true };
  const range = joined([isThere(rangeMin) && `from ${rangeMin}`, isThere(rangeMax) && `to ${rangeMax}`]).replace("; ", " ");
  return [name, parameter, isThere(value) ? `= ${value}` : "", range, withheld ? "(Assist held back a part)" : ""].filter(Boolean).join(" ");
}

function ratingBlocks({ data }: FactOf<"rating">): MarkdownBlock[] {
  const factors = data.factors?.map(({ kind, name, questions, withheld }) => line(kind === "condition" ? "Condition" : "Action", `${name}${questions.length > 0 ? ` on ${questions.join(", ")}` : ""}${withheld ? ` (${HELD_BACK})` : ""}`));
  return [
    heading(3, `Rating ${data.ratingId}: ${data.riskGroup}`),
    ...bullets([
      ...line("Insurer", data.insurer ?? "None"),
      ...line("Record types", data.recordTypes.join(", ")),
      ...line("From", data.from),
      ...line("To", data.to),
      ...(factors?.flat() ?? line("Factors", "Assist did not read this rating. See “Gaps”.")),
    ]),
  ];
}

// The sections

const orId = (value: string | null | undefined, id: number): string => value?.trim() || `No name (id ${id})`;

function schemeSection({ scheme, environment, readAt, counts, facts }: SchemeFacts, made: Date): SpecSection {
  const [first, next] = facts;
  const setId = first?.kind === "scheme" ? first.data.questionSetId : undefined;
  const note = next?.kind === "note" && isNoteOf(next, first) ? noteBlocks(next.data) : [];
  const rows = [
    ["Scheme", `${scheme.name || "No name"} (id ${scheme.schemeId})`],
    ["Environment", environment],
    ["Version of the question set", `${VERSION_TEXT[scheme.version]}${setId ? ` (question set ${setId})` : ""}`],
    ["Facts read", timeWords(readAt)],
    ["Document made", timeWords(made.toISOString())],
    ["Reader", INTERNAL_TEXT],
  ];
  const countRows = (Object.keys(counts) as PartName[]).map((part) => [PART_TEXT[part], counts[part] === null ? "Not read in full. See “Gaps”." : String(counts[part])]);
  return {
    id: "scheme",
    title: "The scheme",
    layer: "about",
    entries: [
      ...(first ? [{ source: first.source, blocks: [{ kind: "table", head: ["Part", "Value"], rows, widths: [1, 2] } satisfies MarkdownBlock, ...note] }] : []),
      { blocks: [heading(3, "Number of items"), { kind: "table", head: ["Part", "Number"], rows: countRows, widths: [1, 2] }] },
    ],
  };
}

function gapsSection({ gaps, cautions, leftOut }: SchemeFacts): SpecSection {
  const rows = leftOut.filter(({ count }) => count !== 0).map(({ part, what, count, reason }) => [PART_TEXT[part], what, count === null ? "Not counted" : String(count), reason]);
  return {
    id: "gaps",
    title: "Gaps",
    layer: "about",
    lead: gaps.length === 0 ? "Assist read each part of the scheme that this document has." : `Assist did not read these parts, or did not read them in full: ${counted(gaps.length, "gap")}.`,
    entries: [
      { blocks: bullets(gaps.flatMap(({ part, text, details = [] }) => line(PART_TEXT[part], [text, ...details].join(" ")))) },
      { blocks: [heading(3, "What to know about the facts"), ...bullets(cautions.flatMap(({ part, text }) => line(PART_TEXT[part], text)))] },
      { blocks: [heading(3, "What this document leaves out"), { kind: "table", head: ["Part", "Left out", "Number", "Reason"], rows, widths: [2, 4, 2, 4] }] },
    ].filter(({ blocks }) => blocks.length > 0) as SpecEntry[],
  };
}

// The facts put a note that matches directly after its item (domain/scheme-doc/facts.ts).
const isNoteOf = (note: FactOf<"note">, item: Fact | undefined): boolean =>
  note.data.state === "found" && item !== undefined && item.kind === item.source.kind && sourceKey(item.source) === sourceKey(note.source);

// Only the made part of an entry changes, while the sections grow.
type Growing = { source?: FactSource; blocks: MarkdownBlock[] };

export function specification(facts: SchemeFacts, made: Date): Specification {
  const { scheme, counts } = facts;
  const ofKind = <Kind extends Fact["kind"]>(kind: Kind) => facts.facts.filter((fact) => fact.kind === kind) as FactOf<Kind>[];
  const names: Names = {
    questions: new Map(ofKind("question").flatMap(({ data }) => (data.name && data.text ? [[data.name, data.text] as const] : []))),
    pages: new Map(ofKind("page").flatMap(({ data }) => (data.id && data.title ? [[data.id, data.title] as const] : []))),
  };
  const lists: Record<"pages" | "page-triggers" | "risk-groups" | "rules" | "endorsements" | "ratings" | "notes", Growing[]> = { pages: [], "page-triggers": [], "risk-groups": [], rules: [], endorsements: [], ratings: [], notes: [] };

  // Adds a line to the last list of the entry, or starts one with the heading.
  const addTo = (entry: Growing, item: DocxText, title?: string) => {
    const last = entry.blocks.at(-1);
    if (last?.kind === "list") entry.blocks[entry.blocks.length - 1] = { ...last, items: [...last.items, item] };
    else entry.blocks.push(...(title === undefined ? [] : [heading(4, title)]), ...bullets([item]));
  };

  // The entry of the last item, for the facts that follow it.
  let current: Growing | undefined;
  const start = (list: Growing[], source: FactSource, blocks: MarkdownBlock[]) => list.push((current = { source, blocks }));
  // The entry with the triggers of the last page.
  let triggers: Growing | undefined;

  facts.facts.forEach((fact, index) => {
    switch (fact.kind) {
      case "page": {
        const { id, title, kind, isPostQuote, quoteTypes } = fact.data;
        triggers = undefined;
        start(lists.pages, fact.source, [
          heading(3, `Page: ${title || "No title"}`),
          ...bullets([...line("Id", id ?? "None"), ...line("Kind", kind), ...line("After the quote", yesOnly(isPostQuote)), ...line("Shows only for", quoteTypes && (quoteTypes.join(", ") || "no quote type"))]),
        ]);
        break;
      }
      case "question":
        start(lists.pages, fact.source, questionBlocks(fact));
        break;
      case "trigger":
        if (fact.data.targetKind === "page") lists["page-triggers"].push({ source: fact.source, blocks: bullets([triggerText(fact, names)]) });
        else {
          if (!triggers) lists.pages.push((triggers = { blocks: [heading(4, `Triggers of the page ${named(fact.data.page ?? null, names.pages)}`)] }));
          addTo(triggers, triggerText(fact, names));
        }
        break;
      case "risk-group":
        start(lists["risk-groups"], fact.source, [heading(3, fact.data.name?.trim() || "Risk group with no name"), ...bullets([...line("Name in reports", fact.data.reportName), ...line("Add-on", yesNo(fact.data.isAddOn))])]);
        break;
      case "default-insurer":
        if (current) addTo(current, line("Default insurer", fact.data.insurer)[0]!);
        break;
      case "charge":
        if (current) addTo(current, chargeText(fact.data), "Charges, discounts, and loads");
        break;
      case "rule":
        start(lists.rules, fact.source, ruleBlocks(fact));
        break;
      case "endorsement": {
        const { code, title, id, type, insurer, body } = fact.data;
        start(lists.endorsements, fact.source, [heading(3, joined([code ?? "No code", title ?? "No title"]).replace("; ", ": ")), ...bullets([...line("Id", id), ...line("Type", type), ...line("Insurer", insurer ?? "Not known"), ...line("Wording", body || "None")])]);
        break;
      }
      case "rating":
        start(lists.ratings, fact.source, ratingBlocks(fact));
        break;
      case "rating-values": {
        const rows = fact.data.rows.map(({ table, row, conditions, actions }) => [String(table), String(row), conditions.map(ratingItemText).join("\n"), actions.map(ratingItemText).join("\n")]);
        lists.ratings.push(...tableEntries(["Table", "Row", "Conditions", "Actions"], rows, [1, 1, 4, 4], fact.source).map((entry) => ({ ...entry, blocks: [...entry.blocks] })));
        break;
      }
      case "note":
        if (!isNoteOf(fact, facts.facts[index - 1])) lists.notes.push({ source: fact.source, blocks: noteBlocks(fact.data, fact.source) });
        else if (current && facts.facts[index - 1]!.kind !== "scheme") current.blocks.push(...noteBlocks(fact.data));
        break;
      // The tables below have these, and the first section has the scheme.
      case "scheme":
      case "insurer":
      case "document":
      case "lookup":
        break;
    }
  });

  const part = (id: SectionId, title: string, name: PartName, entries: readonly SpecEntry[]): SpecSection => {
    const count = counts[name];
    const lead = count === null ? "Assist did not read this part in full. See “Gaps”." : entries.length === 0 ? "SchemeServe gave no item." : undefined;
    return { id, title, layer: "fact", count, ...(lead === undefined ? {} : { lead }), entries };
  };
  const sections: SpecSection[] = [
    schemeSection(facts, made),
    gapsSection(facts),
    part("insurers", "Insurers", "insurers", tableEntries(["Id", "Name", "On the scheme"], ofKind("insurer").map(({ data }) => [String(data.insurerId), orId(data.name, data.insurerId), yesNo(data.onScheme)]), [1, 4, 1])),
    part("pages", "Pages and questions", "questions", lists.pages),
    { id: "page-triggers", title: "Triggers of pages", layer: "fact", ...(counts.triggers === null ? { lead: "Assist did not read this part in full. See “Gaps”." } : lists["page-triggers"].length === 0 ? { lead: "SchemeServe gave no item." } : {}), entries: lists["page-triggers"] },
    part("risk-groups", "Risk groups", "riskGroups", lists["risk-groups"]),
    part("rules", "Rules", "rules", lists.rules),
    part("endorsements", "Endorsements", "endorsements", lists.endorsements),
    part("documents", "Document templates", "documents", tableEntries(["Id", "Name", "Insurer"], ofKind("document").map(({ data }) => [String(data.id), orId(data.name, data.id), data.insurer]), [1, 4, 3])),
    part("lookups", "Lookups", "lookups", tableEntries(["Id", "Name"], ofKind("lookup").map(({ data }) => [String(data.id), orId(data.name, data.id)]), [1, 5])),
    part("ratings", "Ratings", "ratings", lists.ratings),
    ...(lists.notes.length === 0 ? [] : [{ id: "notes", title: "Notes on items that Assist did not find", layer: "note", count: lists.notes.length, entries: lists.notes } satisfies SpecSection]),
  ];
  return { facts, made, title: `Product specification: ${scheme.name || `scheme ${scheme.schemeId}`}`, sections };
}

// The files

function documentBlocks({ title, sections }: Specification): MarkdownBlock[] {
  return [
    { kind: "heading", level: 1, text: title },
    ...sections.flatMap(({ title: name, layer, lead, entries }): MarkdownBlock[] => [
      { kind: "heading", level: 2, text: name },
      { kind: "paragraph", text: [{ text: `${LAYER_TEXT[layer].name}. `, bold: true }, LAYER_TEXT[layer].what] },
      ...(lead === undefined ? [] : [paragraph(lead)]),
      ...entries.flatMap(({ blocks }) => blocks),
    ]),
  ];
}

export const specificationMarkdown = (document: Specification): string => markdownLayout(documentBlocks(document));

// It throws when the writer cannot write a block in full (domain/office/docx.ts).
export function specificationDocx(document: Specification): Uint8Array<ArrayBuffer> {
  const { scheme, environment, readAt } = document.facts;
  return writeDocx({
    title: document.title,
    date: document.made,
    header: `Internal. Scheme ${scheme.schemeId}, ${environment}, ${VERSION_TEXT[scheme.version]}, facts read ${timeWords(readAt)}`,
    blocks: documentBlocks(document).map((block) => (block.kind === "quote" ? quoteTable(block) : block)),
  });
}

export const specificationFileName = ({ facts: { scheme, environment, readAt } }: Specification, extension: "md" | "docx"): string =>
  `product-specification-internal-${environment}-${scheme.schemeId}-${scheme.version}-${readAt.slice(0, 10)}.${extension}`;

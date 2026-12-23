import { unzipSync } from "fflate";
import type { RatingItem } from "../bundle/rating-lookups";
import type { RatingRead } from "./rating-names";
import { QUESTION_PARAMETER } from "../bundle/question-parameter";
import { isMultiRow } from "../question-set/control-types";
import { buildNameIndex, type NameEntry } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import type { Rule, RuleParameter } from "../rules/types";
import { modifierNames } from "./one-change";

// The reference finder of slice 15 Task 3. Spec: docs/specs/doing/slice-15-system-id-change.md, "References".
// Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 3, the "Tokens" decision, and "One reference finder".
// One pure function finds each reference to each old system id in the places outside the question set: the rules, the
// ratings and draft ratings, the endorsements, the email templates, and the document templates. It gives
// each reference by place, with its record id and its field. The caller reads the places. This module sends no request.
//
// The finder takes a list of old system ids, so it serves one change and a list of changes. A system id is a question
// form name or a column name <Question>_<Column>. Each name below belongs to the item of the old system id:
// - the system id, and each name of the item in the name index: the composite parts and the column names with their
//   parts (question-set/names.ts).
// - <Name>_RowCount and <Name>_DeletedRowCount of a multi-row question.
// - a name of the item with a known suffix: _Value, _DateValue, _Cover, _Result, _Rate, _Fee, _CoverBefore,
//   _RowCount, _DeletedRowCount, _Row#n, _Row#n_<Column>, _<Charge>_Rate, _<Charge>_Result
//   (ImportsApi/BLL/ImportsTemplateService.cs:465-485), _RISKGROUP_ID_<id>_SubTotal, and _RISKGROUP_ID_<id>_Total_Row#n
//   (QuoteApi/BLL/CaseRecordCreationService.cs:1916-1921).
// - the row cell <Question>_Row#n_<Column> also belongs to the column <Question>_<Column>.
// A name that another item of the set has is never a reference, as in system-id-apply.ts. The risk group modifier names
// are such names (QSA/DAL/QuestionSetsData.cs:683-685).
//
// Matching:
// - A name field holds a name: QuestionName, QuestionName1, QuestionName2, and ColumnName of a rule, and the parameter
//   parts and the name of a rating item. The match ignores case, because the rating check and the answer match of Core
//   ignore case (docs/core-contract-questions.md:270, :195).
// - The other rule parameters and the test value of a condition can hold a name or tokens "[<name>]". Each part of a
//   rating item can hold tokens. The match ignores case for the same reason.
// - A text holds tokens "[<name>]": endorsements, email templates, and document templates, as the "Tokens" decision
//   says. The match ignores case (Nic, 2026-12-16). A fill-in token such as [Amount] is not a system id, so the finder
//   ignores it. Endorsement and email bodies are HTML, and a DOCX part is XML. So the finder reads the text as it is, and
//   the text with no tags and with the entities decoded. A token that a tag splits, or that an entity writes, is found.
// The finder gives a reference that can be wrong rather than miss one, because a reference blocks the save or gives a
// warning.
// Rates are not a place: Core makes a rate only for IPT, PolicyFee, the risk group totals, and the risk group modifiers,
// never for an ordinary question (QSA/DAL/QuestionSetsData.cs:573-800). Slice 15 Task 10 adds a name check.

export type OutsidePlace = "rules" | "ratings" | "endorsements" | "email-templates" | "document-templates";

export const OUTSIDE_PLACES: readonly OutsidePlace[] = ["rules", "ratings", "endorsements", "email-templates", "document-templates"];

// The places where a reference blocks the save. A document template reference never blocks, because Assist does not
// write templates (slice 15 Task 11). The proposal shows it as a warning.
export type BlockingPlace = Exclude<OutsidePlace, "document-templates">;

// The slice 15 task that removes the block of each place that blocks. Task 6 writes the rule test values. A rule
// parameter still blocks until Core issue R2 ships (Task 16), so the rules have no task here. Task 8 writes the ratings.
// A rating that Assist cannot rebuild exactly still blocks (rating-names.ts), so the ratings have no task here. Task 9
// writes the tokens of the endorsements and the email templates, so they have no task here.
export const REMOVED_BY_TASK: Readonly<Partial<Record<BlockingPlace, number>>> = {
};

// One rating or draft rating, with its conditions and actions (ratingItemsOf in bundle/rating-lookups.ts). read is the
// full read of a live rating, for the ratings step of slice 15 Task 8 (rating-names.ts). It is absent for a draft rating
// and for a rating that Assist could not read in full.
export type RatingRecord = { ratingId: number; draft: boolean; items: readonly RatingItem[]; read?: RatingRead };
export type EndorsementRecord = { endorsementLibId: number; title: string | null; body: string | null };
// systemTemplate is true for a default email template of SchemeServe (MasterAccountId 0). A change of it makes a new
// template of the account (EmailsApi/BLL/EmailTemplatesService.cs:99-104), so Assist does not write it (slice 15 Task 9).
export type EmailTemplateRecord = { emailTemplateId: number; subject: string | null; body: string | null; bodyJson: string | null; systemTemplate?: boolean };
// One document template, with the text of each part of its file (templateFileTexts). The text of a DOCX part is its XML.
export type DocumentTemplateRecord = { documentTemplateId: number; name: string | null; texts: readonly FileText[] };
export type FileText = { part: string; text: string };

// The read of one place. A read place can hold records that Assist could not read, each with the reason, and the name
// of the record when the read has it.
export type RecordNotRead = { recordId: number; name?: string | null; reason: string };
export type PlaceRead<T> =
  | { status: "read"; records: readonly T[]; notRead?: readonly RecordNotRead[] }
  | { status: "not-read"; reason: string };

export type OutsideReads = {
  rules: PlaceRead<Rule>;
  ratings: PlaceRead<RatingRecord>;
  endorsements: PlaceRead<EndorsementRecord>;
  emailTemplates: PlaceRead<EmailTemplateRecord>;
  documentTemplates: PlaceRead<DocumentTemplateRecord>;
};

// One reference. systemId is the old system id that the reference names. text is the name or the token as the record
// holds it. field names the part of the record.
export type SystemIdReference = { place: OutsidePlace; recordId: number; field: string; systemId: string; text: string };

// A place, or a record of a place, that Assist could not read. Assist cannot check it.
export type PlaceNotRead = { place: OutsidePlace; recordId?: number; name?: string | null; reason: string };

// records is the count of records read in each place, or null for a place that Assist did not read.
export type SystemIdReferences = {
  references: SystemIdReference[];
  notRead: PlaceNotRead[];
  records: Record<OutsidePlace, number | null>;
};

// A key for a match with no case.
function caseKey(name: string): string {
  return name.toUpperCase();
}

// The suffixes after a name of an item. Each one is a whole suffix.
const SUFFIX =
  /^_(?:Value|DateValue|Cover|Result|Rate|Fee|CoverBefore|RowCount|DeletedRowCount|Row#\d+(?:_.+)?|.+_(?:Rate|Result)|RISKGROUP_ID_\d+_SubTotal|RISKGROUP_ID_\d+_Total_Row#\d+)$/;
export const SUFFIX_NO_CASE = new RegExp(SUFFIX.source, "i");
const ROW_CELL = /^_Row#\d+_(.+)$/;
const ROW_CELL_NO_CASE = new RegExp(ROW_CELL.source, "i");

// The names of the set and the old system ids that own each name. A name with no owner belongs to another item.
type Owners = { exact: Map<string, Set<string>>; noCase: Map<string, Set<string>>; columns: { systemId: string; column: string }[] };

function ownersOf(set: QuestionSet, systemIds: readonly string[]): Owners {
  const index = buildNameIndex(set);
  const exact = new Map<string, Set<string>>();
  const noCase = new Map<string, Set<string>>();
  const add = (name: string, owner: string | null) => {
    for (const [map, key] of [[exact, name], [noCase, caseKey(name)]] as const) {
      const owners = map.get(key) ?? new Set<string>();
      if (owner !== null) owners.add(owner);
      map.set(key, owners);
    }
  };
  for (const entry of [...index.entries, ...index.addedByCore]) add(entry.name, null);
  for (const name of modifierNames(set)) add(name, null);
  const columns: Owners["columns"] = [];
  for (const systemId of systemIds) {
    const head = index.byName.get(systemId)?.find((entry) => entry.kind === "question" || entry.kind === "column");
    const owned = head === undefined ? [] : index.entries.filter((entry) => ownedBy(entry, head));
    for (const entry of owned) add(entry.name, systemId);
    // A system id that is not in the set owns its own name only. The checks of the change report it.
    if (owned.length === 0) add(systemId, systemId);
    if (head?.kind === "question" && head.multiRow) {
      for (const suffix of ["RowCount", "DeletedRowCount"]) add(`${systemId}_${suffix}`, systemId);
    }
    if (head?.kind === "column") {
      const question = set.questionPages[head.pageIndex].questions[head.questionIndex];
      const column = question.columns[head.columnIndex ?? -1]?.formName;
      if (column && isMultiRow(question.controlType)) columns.push({ systemId, column });
    }
  }
  return { exact, noCase, columns };
}

// True when the entry belongs to the item of head: the question and all its names, or the column and its part names.
function ownedBy(entry: NameEntry, head: NameEntry): boolean {
  if (entry.pageIndex !== head.pageIndex || entry.questionIndex !== head.questionIndex) return false;
  return head.kind === "question" || entry.columnIndex === head.columnIndex;
}

// The old system ids that a name or a token text names, in the order of the list.
function namedBy(text: string, owners: Owners, ignoreCase: boolean, systemIds: readonly string[]): string[] {
  const map = ignoreCase ? owners.noCase : owners.exact;
  const key = (name: string) => (ignoreCase ? caseKey(name) : name);
  const exact = map.get(key(text));
  // A name of the set names its item only.
  if (exact !== undefined) return systemIds.filter((id) => exact.has(id));
  const found = new Set<string>();
  const suffix = ignoreCase ? SUFFIX_NO_CASE : SUFFIX;
  const rowCell = ignoreCase ? ROW_CELL_NO_CASE : ROW_CELL;
  for (let at = text.indexOf("_"); at > 0; at = text.indexOf("_", at + 1)) {
    const base = text.slice(0, at);
    const rest = text.slice(at);
    const baseOwners = map.get(key(base));
    if (baseOwners === undefined || !suffix.test(rest)) continue;
    for (const owner of baseOwners) found.add(owner);
    // The row cell <Question>_Row#n_<Column> names the column <Question>_<Column>.
    const cell = rowCell.exec(rest);
    if (cell) for (const owner of map.get(key(`${base}_${cell[1]}`)) ?? []) found.add(owner);
  }
  return systemIds.filter((id) => found.has(id));
}

const TOKEN = /\[([^[\]]+)\]/g;

type Found = { systemId: string; text: string };

function tokensIn(text: string | null, owners: Owners, ignoreCase: boolean, systemIds: readonly string[]): Found[] {
  if (!text) return [];
  const found: Found[] = [];
  for (const match of text.matchAll(TOKEN)) {
    for (const systemId of namedBy(match[1], owners, ignoreCase, systemIds)) found.push({ systemId, text: match[0] });
  }
  return found;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", lsqb: "[", rsqb: "]", lbrack: "[", rbrack: "]" };

function codePoint(value: number): string {
  return Number.isInteger(value) && value >= 0 && value <= 0x10ffff ? String.fromCodePoint(value) : "";
}

// The text of HTML or XML with no tags and with the entities decoded. A paragraph end and a line break give a line
// break. The token match can still join a token across two paragraphs. That gives only a wrong extra match, which blocks.
export function plainText(markup: string): string {
  return decodeEntities(markup.replace(/<\/(?:w:)?p>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""));
}

// The text with its entities decoded one time. The tags stay.
export function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (all: string, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) return codePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith("#")) return codePoint(Number.parseInt(name.slice(1), 10));
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

// The tokens of a text: the text as it is, then the text with no tags. The match ignores case.
function textTokensIn(text: string | null, owners: Owners, systemIds: readonly string[]): Found[] {
  if (!text) return [];
  return [...tokensIn(text, owners, true, systemIds), ...tokensIn(plainText(text), owners, true, systemIds)];
}

// The tokens "[<name>]" of a text as it is, each with its position, that name an old system id (slice 15 Task 9). The
// match ignores case. The text with no tags is not read here, so a token that a tag splits or that an entity writes is
// not in the list. The endorsement and email template steps change the token text at these positions only.
export function textTokenPositions(set: QuestionSet, systemIds: readonly string[], text: string): { at: number; text: string; systemIds: string[] }[] {
  const ids = [...new Set(systemIds)];
  const owners = ownersOf(set, ids);
  const found: { at: number; text: string; systemIds: string[] }[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const named = namedBy(match[1], owners, true, ids);
    if (named.length > 0) found.push({ at: match.index ?? 0, text: match[0], systemIds: named });
  }
  return found;
}

// Each found name once for each field, in the order of first find.
function unique(found: readonly Found[]): Found[] {
  const seen = new Set<string>();
  return found.filter((item) => {
    const key = JSON.stringify([item.systemId, item.text]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function nameIn(name: string | null, owners: Owners, systemIds: readonly string[]): Found[] {
  if (!name) return [];
  return namedBy(name, owners, true, systemIds).map((systemId) => ({ systemId, text: name }));
}

// The plain ColumnName of a rule part. With a QuestionName, the column is <QuestionName>_<ColumnName>. Without one, a
// column of the list with that form name matches.
function columnIn(column: string, question: string | undefined, owners: Owners, systemIds: readonly string[]): Found[] {
  if (question) return namedBy(`${question}_${column}`, owners, true, systemIds).map((systemId) => ({ systemId, text: column }));
  const ids = new Set(owners.columns.filter((item) => caseKey(item.column) === caseKey(column)).map((item) => item.systemId));
  return systemIds.filter((id) => ids.has(id)).map((systemId) => ({ systemId, text: column }));
}

// The field of a reference in the test value of a rule condition. The rules step of slice 15 Task 6 writes this field.
export function ruleTestValueField(conditionId: number): string {
  return `condition ${conditionId}, test value`;
}

// True when the field of a rule reference is the test value of a condition.
export function isRuleTestValueField(field: string): boolean {
  return /^condition \d+, test value$/.test(field);
}

function ruleParts(rule: Rule, owners: Owners, systemIds: readonly string[]): { field: string; found: Found[] }[] {
  const parts: { field: string; found: Found[] }[] = [];
  const parametersOf = (label: string, parameters: readonly RuleParameter[]) => {
    const question = parameters.find((item) => item.name === "QuestionName")?.value ?? undefined;
    for (const parameter of parameters) {
      const { name, value } = parameter;
      if (value === null || value === "") continue;
      const field = `${label}, ${name ?? "parameter"}`;
      if (name !== null && QUESTION_PARAMETER.test(name)) parts.push({ field, found: nameIn(value, owners, systemIds) });
      else if (name === "ColumnName") parts.push({ field, found: columnIn(value, question, owners, systemIds) });
      else parts.push({ field, found: [...nameIn(value, owners, systemIds), ...tokensIn(value, owners, true, systemIds)] });
    }
  };
  for (const condition of rule.conditions) {
    parametersOf(`condition ${condition.conditionId}`, condition.parameters);
    const { testValue } = condition;
    parts.push({ field: ruleTestValueField(condition.conditionId), found: [...nameIn(testValue, owners, systemIds), ...tokensIn(testValue, owners, true, systemIds)] });
  }
  for (const action of rule.actions) parametersOf(`action ${action.actionId}`, action.parameters);
  return parts;
}

// The lookup actions that name the question to set in the value, before the first "|" (RatingsApi/BLL/
// RatingsService.cs:502-516). The match ignores case, so that the finder finds more rather than less.
const LOOKUP_VALUE_ACTIONS: ReadonlySet<string> = new Set(
  [
    "SetFeeFromLookup",
    "SetResultFromLookup",
    "SetRateFromLookup",
    "SetCoverFromLookup",
    "SetNextValueFromLookupAndDelete",
    "SetHighestRateFromLookup",
    "SetHighestCoverFromLookup",
    "SetHighestFeeFromLookup",
    "SetLowestRateFromLookup",
    "SetLowestCoverFromLookup",
    "SetLowestFeeFromLookup",
  ].map(caseKey),
);

// True when the item name, before the first ":", is a lookup action that names a question in its value.
export function isLookupValueAction(name: string): boolean {
  return LOOKUP_VALUE_ACTIONS.has(caseKey(name.split(":")[0]));
}

// A rating item: the parts of the parameter, split on "|" with the column "[...]" cut off, and the name after the first
// ":", are names. Each part of the item can hold a "[<name>]" placeholder. The engine does not trim the parts.
function ratingParts(rating: RatingRecord, owners: Owners, systemIds: readonly string[]): { field: string; found: Found[] }[] {
  const parts: { field: string; found: Found[] }[] = [];
  rating.items.forEach((item, index) => {
    const label = `${rating.draft ? "draft, " : ""}item ${index + 1} (${item.name})`;
    const colon = item.name.indexOf(":");
    const names = colon < 0 ? [] : item.name.slice(colon + 1).split(":");
    parts.push({ field: `${label}, name`, found: [...names.flatMap((name) => nameIn(name, owners, systemIds)), ...tokensIn(item.name, owners, true, systemIds)] });
    const parameter = item.parameter ?? "";
    const parameterNames = parameter === "" ? [] : parameter.split("|").map((part) => part.split("[")[0]);
    parts.push({ field: `${label}, parameter`, found: [...parameterNames.flatMap((name) => nameIn(name, owners, systemIds)), ...tokensIn(item.parameter, owners, true, systemIds)] });
    const lookupValue = isLookupValueAction(item.name) && item.value ? nameIn(item.value.split("|")[0], owners, systemIds) : [];
    parts.push({ field: `${label}, value`, found: [...lookupValue, ...tokensIn(item.value, owners, true, systemIds)] });
  });
  return parts;
}

type Part = { field: string; found: Found[] };

// Each place with its records: the record id and the parts of each record.
function placeParts(reads: OutsideReads, owners: Owners, systemIds: readonly string[]): { place: OutsidePlace; read: PlaceRead<unknown>; records: () => { recordId: number; parts: Part[] }[] }[] {
  const text = (value: string | null) => textTokensIn(value, owners, systemIds);
  const records = <T>(read: PlaceRead<T>, of: (record: T) => { recordId: number; parts: Part[] }) => () => (read.status === "read" ? read.records.map(of) : []);
  return [
    { place: "rules", read: reads.rules, records: records(reads.rules, (rule) => ({ recordId: rule.ruleId, parts: ruleParts(rule, owners, systemIds) })) },
    { place: "ratings", read: reads.ratings, records: records(reads.ratings, (rating) => ({ recordId: rating.ratingId, parts: ratingParts(rating, owners, systemIds) })) },
    {
      place: "endorsements",
      read: reads.endorsements,
      records: records(reads.endorsements, (item) => ({ recordId: item.endorsementLibId, parts: [{ field: "title", found: text(item.title) }, { field: "body", found: text(item.body) }] })),
    },
    {
      place: "email-templates",
      read: reads.emailTemplates,
      records: records(reads.emailTemplates, (item) => ({
        recordId: item.emailTemplateId,
        parts: [
          { field: "subject", found: text(item.subject) },
          { field: "body", found: text(item.body) },
          { field: "body JSON", found: text(item.bodyJson) },
        ],
      })),
    },
    {
      place: "document-templates",
      read: reads.documentTemplates,
      records: records(reads.documentTemplates, (item) => ({ recordId: item.documentTemplateId, parts: item.texts.map((part) => ({ field: part.part || "file", found: text(part.text) })) })),
    },
  ];
}

// Find each reference to each old system id in the places outside the set. set is the set before the changes.
// systemIds holds each old system id once. The references come in the order of the places, the records, the fields, and
// the text.
export function findSystemIdReferences(set: QuestionSet, systemIds: readonly string[], reads: OutsideReads): SystemIdReferences {
  const ids = [...new Set(systemIds)];
  const owners = ownersOf(set, ids);
  const references: SystemIdReference[] = [];
  const notRead: PlaceNotRead[] = [];
  const counts = {} as Record<OutsidePlace, number | null>;
  for (const { place, read, records } of placeParts(reads, owners, ids)) {
    if (read.status === "not-read") {
      notRead.push({ place, reason: read.reason });
      counts[place] = null;
      continue;
    }
    counts[place] = read.records.length;
    for (const record of read.notRead ?? []) {
      notRead.push({ place, recordId: record.recordId, ...(record.name === undefined ? {} : { name: record.name }), reason: record.reason });
    }
    for (const { recordId, parts } of records()) {
      for (const { field, found } of parts) {
        for (const item of unique(found)) references.push({ place, recordId, field, systemId: item.systemId, text: item.text });
      }
    }
  }
  return { references, notRead, records: counts };
}

// Fixed text from code for a template file that Assist does not read.
export const TEMPLATE_FILE_TEXT = {
  notRead: (extension: string) => `Assist does not read a file of the type ${extension}.`,
  notZip: "The file is not a DOCX file that Assist can open.",
  notText: "A part of the file is not UTF-8 text.",
} as const;

const XML_PART = /\.(?:xml|rels)$/i;
function decode(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

// The text of each part of a template file: the XML of each XML part of a DOCX file, or the whole text of a QSD file (as
// bundle/template-ids.ts reads them). The finder reads the XML as it is, so a token in an attribute, such as the
// instruction of a w:fldSimple field, is found. It also reads the XML with no tags, so a token that Word split across
// text runs is found. Assist does not read a DOC or a PDF file.
export function templateFileTexts(extension: string, bytes: Uint8Array): { ok: true; texts: FileText[] } | { ok: false; reason: string } {
  const kind = extension.toLowerCase();
  if (kind === "qsd") {
    const text = decode(bytes);
    return text === undefined ? { ok: false, reason: TEMPLATE_FILE_TEXT.notText } : { ok: true, texts: [{ part: "", text }] };
  }
  if (kind !== "docx") return { ok: false, reason: TEMPLATE_FILE_TEXT.notRead(extension) };
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, { filter: ({ name }) => XML_PART.test(name) });
  } catch {
    return { ok: false, reason: TEMPLATE_FILE_TEXT.notZip };
  }
  const texts: FileText[] = [];
  for (const [part, data] of Object.entries(entries)) {
    const text = decode(data);
    if (text === undefined) return { ok: false, reason: TEMPLATE_FILE_TEXT.notText };
    texts.push({ part, text });
  }
  return { ok: true, texts };
}

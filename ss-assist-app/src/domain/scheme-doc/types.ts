import type { RatingEntry } from "../bundle/rating-lookups";
import type { RiskGroupRecord, SchemeInsurer } from "../change/insurers";
import type { DataLookup } from "../change/lookups";
import type { ratingRows } from "../chat/tools/library";
import type { questionPages } from "../chat/tools/question-set";
import type { rulePartsOf } from "../chat/tools/rules";
import type { CountedRecords, OpenScheme, ReadResult, ToolFailure } from "../chat/tool";
import type { EnvironmentName } from "../environments";
import type { NoteState } from "../notes/items";
import type { DocumentTemplateItem } from "../rules/library";

// The facts of a scheme (slice 13 Task 30). Spec: docs/specs/doing/slice-13-chat-and-generation.md, "The product
// specification", layer Facts, and "Scheme tables". The specification and the tables read the same facts.
// Each name, text, and value is source text: show it as plain text, and give it to a model through sourceText only.

// Why a fact is only for the internal reader.
// - commercial: rates, fees, commission, and rating values. Task 34 can show those of its insurer when the person asks.
// - note: a note of an author. The person picks each note.
// - withheld: code held back a part of the item, because the part can hold a credential.
// - unknown: Assist does not know what the item does, or which insurer it belongs to.
export type InternalReason = "commercial" | "note" | "withheld" | "unknown";

// Who may see a fact. insurer is the id of the one insurer that the fact belongs to, or "any" for a fact of the whole
// scheme. With "unknown", internal is always there. A mark says nothing about the names in a text of the fact.
export type Mark = Readonly<{ insurer: number | "any" | "unknown"; internal?: InternalReason }>;

export type ItemKind = "scheme" | "insurer" | "page" | "question" | "trigger" | "risk-group" | "rule" | "endorsement" | "document" | "lookup" | "rating";

// The item of SchemeServe that a fact comes from. An item with no id has its place, such as "#2". A trigger has no id in
// SchemeServe, so its id is the page and its place on it. A question on two pages gives two facts with the same source.
export type FactSource = Readonly<{ kind: ItemKind; id: string }>;

// The key of an item, in the form of the key of a note (itemKey).
export const sourceKey = ({ kind, id }: FactSource): string => `${kind}:${id}`;

type PageItem = ReturnType<typeof questionPages>[number];
type QuestionItem = PageItem["questions"][number];

export type TriggerCondition = Readonly<{ question: string | null; comparison: string; value: string | null; valueType: string; parameter?: string; column?: number; withheld?: true }>;
export type RatingFactor = Readonly<{ kind: "condition" | "action"; name: string; questions: readonly string[]; withheld?: true }>;

type FactData = {
  // questionSetId is the id of the version, when SchemeServe gave one.
  scheme: { schemeId: number; name: string; version: OpenScheme["version"]; questionSetId?: number };
  // onScheme is null when Assist does not know the insurers of the scheme.
  insurer: { insurerId: number; name: string | null; onScheme: boolean | null };
  page: Omit<PageItem, "questions">;
  // page is the id of the source of the page.
  question: QuestionItem & { page: string; riskGroup?: string };
  // The condition that shows or hides a question, a column, or a page. With hidden, the Mono editor made the trigger to
  // hide the target at all times (HIDDEN_TRIGGER_VALUE).
  trigger: { action: string; targetKind: "question" | "page"; target: string | null; page?: string; conditions: readonly TriggerCondition[]; hidden?: true };
  "risk-group": { name: string | null; reportName?: string; isAddOn: boolean };
  "default-insurer": { insurerId: number; insurer: string };
  // A rate, a fee, a load, or a discount of a risk group or a question. insurer and value are there for the value of one
  // insurer. A charge of a question has its default value. coverColumn is the column of the table that gives the cover.
  charge: { name: string | null; systemId: string | null; type?: string; basis: string; riskGroup?: string; coverColumn?: string; insurer?: string; value?: number };
  // words is null when code has no words for a part, or when code held back a part. position is the place in the run
  // order at the status, or null when the rule does not run.
  rule: { ruleId: number; words: string | null; insurer: string; recordType: string | null; status: string | null; priority: number; on: boolean; position: number | null; withheld?: true } & ReturnType<typeof rulePartsOf>;
  endorsement: { id: number; code?: string; title?: string; type?: string; insurer?: string; body: string };
  document: { id: number; name: string | null; insurer: string };
  lookup: { id: number; name: string | null };
  // The factors have names only, with no figure. factors is null when Assist did not read the rating.
  rating: { ratingId: number; insurer?: string; riskGroup: string; recordTypes: readonly string[]; from?: string; to?: string; factors: readonly RatingFactor[] | null };
  "rating-values": { ratingId: number; rows: ReturnType<typeof ratingRows> };
  // state is the match of the note to its item. The source of a note that matches is its item.
  note: { state: NoteState; name: string; text: string; author: string; savedAt: string };
};

export type FactKind = keyof FactData;
export type FactOf<Kind extends FactKind> = Readonly<{ [K in Kind]: { kind: K; source: FactSource; mark: Mark; data: FactData[K] } }[Kind]>;
export type Fact = FactOf<FactKind>;

export type PartName =
  | "insurers"
  | "pages"
  | "questions"
  | "triggers"
  | "riskGroups"
  | "rules"
  | "endorsements"
  | "documents"
  | "lookups"
  | "ratings"
  | "notes";

// A part that Assist did not read, or did not read in full. text names it. source is there for a gap of one item.
export type Gap = Readonly<{ part: PartName; text: string; source?: FactSource; details?: readonly string[] }>;

// Something that the facts leave out on purpose. count is the number of items, or null when Assist did not count them.
// items has the source of each item that lost a part, when Assist knows them.
export type LeftOut = Readonly<{ part: PartName | "scheme"; what: string; count: number | null; reason: string; items?: readonly FactSource[] }>;

// What a reader must know about a part that Assist did read. It is about the whole part, so it has no source of one item.
export type Caution = Readonly<{ part: PartName | "scheme"; text: string }>;

export type SchemeFacts = Readonly<{
  scheme: OpenScheme;
  environment: EnvironmentName;
  // The start of the read, in ISO form.
  readAt: string;
  // In the order of the scheme. A note follows its item. A note with no item that Assist found comes at the end.
  facts: readonly Fact[];
  // The number of items of each part. 0 is a list that Assist read and that is empty. null is a list that Assist did not read,
  // or did not read in full: the gap then gives the numbers, and the facts keep the items that Assist read. insurers counts
  // those of the scheme. The facts can also have an insurer that only an item names.
  counts: Readonly<Record<PartName, number | null>>;
  gaps: readonly Gap[];
  leftOut: readonly LeftOut[];
  cautions: readonly Caution[];
}>;

// The notes lookup of a scheme. lookup is null when the scheme has none. columns and rows are as Core sent them, and the
// facts check them. warning is for the person, such as two lookups with the name.
// text says in full why the read failed.
export type NotesRead =
  | Readonly<{ ok: true; data: Readonly<{ lookup: Readonly<{ columns: unknown; rows: unknown }> | null; warning?: string }> }>
  | (Readonly<{ ok: false; text?: string }> & ToolFailure);

// The answers of SchemeServe that the facts come from. src/ui/scheme-doc/read-facts.ts makes them.
export type FactReads = Readonly<{
  scheme: OpenScheme;
  environment: EnvironmentName;
  readAt: string;
  // The question set in the version of the scheme, and the Published one for the words of the rules.
  questionSet: ReadResult<unknown>;
  publishedSet: ReadResult<unknown>;
  // The list as Core sent it.
  rules: ReadResult<unknown>;
  insurers: ReadResult<readonly SchemeInsurer[]>;
  // The name of each insurer that an item names and that is not in insurers (insurersToRead).
  otherInsurers: ReadonlyMap<number, ReadResult<string>>;
  endorsements: ReadResult<CountedRecords>;
  documents: ReadResult<Readonly<{ items: readonly DocumentTemplateItem[]; reported: number }>>;
  lookups: ReadResult<readonly DataLookup[]>;
  ratings: ReadResult<readonly RatingEntry[]>;
  // Each rating of the list, by its id.
  ratingRecords: ReadonlyMap<number, ReadResult<unknown>>;
  riskGroups: ReadResult<readonly RiskGroupRecord[]>;
  notes: NotesRead;
}>;


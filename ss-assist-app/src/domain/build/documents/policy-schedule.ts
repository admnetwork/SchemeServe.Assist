import type { ControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { brokerRows } from "./broker";
import { answerKey, pointingText, toWrite, type Block, type DocumentLayout, type Row } from "./layout";
import { NO_PROMPTS, pageSection, type PromptNames } from "./statement-of-fact";
import { hasWords, wordsOf } from "./words";

// The Policy Schedule of a question set. Code makes all of it, from the questions and from the things that the specification names.

// covers has the covers that the specification lists. It is empty when the specification lists none, and code then takes each question
// that asks if a cover is required.
export type ScheduleNeeds = { covers: readonly string[]; excesses: readonly { cover: string; excess: string }[]; hasSpecialExcesses: boolean; notices: readonly string[] };

export const STANDARD_EXCESSES = "Standard excesses";
export const SPECIAL_EXCESSES = "Special excesses";
export const PROPERTY_SECTION = "Property schedule";
export const LIMITS = "Policy and section limits";

// What the premium of this record is on an adjustment. The token test on dev shows which one is right. Change this constant only.
export const PREMIUM_BASIS: "change" | "whole" = "change";
const BASIS_TEXT = { change: "These figures are the change in premium for this adjustment.", whole: "These figures are the premium of the whole policy after this adjustment." } as const;
const PREMIUM_ROWS: readonly Row[] = [
  { label: "Net premium", value: { kind: "case", item: "net-premium" } },
  { label: "Policy fee", value: { kind: "case", item: "fee" } },
  // The client gets this document, so the commission is off until a person switches it on.
  { label: "Commission", isOff: true, value: { kind: "case", item: "commission" } },
  { label: "Insurance Premium Tax", value: { kind: "case", item: "tax" } },
  { label: "Total premium", value: { kind: "case", item: "total-premium" } },
];

const POLICY_ROWS: readonly Row[] = [
  { label: "Scheme", value: { kind: "case", item: "scheme" } },
  { label: "Policy number", value: { kind: "case", item: "reference" } },
  { label: "Insurer", value: { kind: "case", item: "insurer" } },
  { label: "Cover starts", value: { kind: "case", item: "start" } },
  { label: "Cover ends", value: { kind: "case", item: "end" } },
  { label: "Date of this change", onAdjustment: true, value: { kind: "case", item: "effective" } },
];

// The sections in their order.
export const SCHEDULE_SECTIONS: readonly string[] = ["Policy", "Insured", "Broker", "Property schedule", "Cover summary", "Limits", "Excesses", "Premium", "Endorsements", "Important notices"];

const CHOICES: readonly ControlType[] = ["YesNo", "YesNoDropDown", "Radio", "DropDown", "CheckBox"];
const ADDRESSES: readonly ControlType[] = ["Address", "AddressNoPostCode"];
const AMOUNT_OF_COVER = /\b(?:sums? insured|indemnity)\b/i;
const ASKS_FOR_COVER = /\bcover\b|\b(?:required|insured)\?\s*$|\b(?:want|need|require|include)\b/i;
// A question about another policy or about the past is no cover of this policy.
const OTHER_POLICY = /\b(?:refused?|declined?|cancell?ed|previous(?:ly)?|existing|current(?:ly)?|another|last|before|credit)\b/i;

const typeOf = ({ value }: Row): ControlType | null => (value.kind === "answer" ? value.controlType : null);
const isType = (row: Row, types: readonly ControlType[]) => types.some((type) => type === typeOf(row));

// A declaration can name a cover too, such as "The sums insured are adequate". It is no cover. This choice can be wrong, so the review shows
// it, and the person can add or remove a question.
function isCover(row: Row, covers: readonly string[]): boolean {
  if (row.isPrompt || OTHER_POLICY.test(row.label)) return false;
  const isListed = covers.some((cover) => hasWords(row.label, wordsOf(cover)));
  if (typeOf(row) === "Money") return AMOUNT_OF_COVER.test(row.label) || (/\blimit\b/i.test(row.label) && (isListed || /\bcover\b/i.test(row.label)));
  if (!isType(row, CHOICES)) return false;
  return covers.length === 0 ? /\brequired\?\s*$/i.test(row.label) : ASKS_FOR_COVER.test(row.label) && isListed;
}

// The name, the address, and the contact details of the client. An address counts only on the page of the client.
function insuredRows(rows: readonly Row[]): Row[] {
  const isClient = (row: Row) => typeOf(row)?.startsWith("Client.") ?? false;
  if (!rows.some(isClient)) return [];
  return rows.filter((row) => isClient(row) || isType(row, [...ADDRESSES, "Standard.ContactName"]));
}

// empty has the heading of each section that the build cannot fill. For example, no question has the type of a client name.
export type PolicySchedule = { layout: DocumentLayout; empty: string[] };

export function policySchedule(set: QuestionSet, { covers, excesses, hasSpecialExcesses, notices }: ScheduleNeeds, prompts: PromptNames = NO_PROMPTS): PolicySchedule {
  const pages = set.questionPages.map((page) => pageSection(set, page, prompts).section.blocks);
  const rowsOf = (blocks: readonly Block[]) => blocks.flatMap((block) => (block.kind === "rows" ? block.rows : []));
  const tables = pages.flat().flatMap((block) => (block.kind === "each" ? [block] : []));
  const keys = new Map(set.questionPages.flatMap(({ questions }) => questions.map(({ formName, columns }) => [formName, columns.find(({ key }) => key)?.formName ?? null] as const)));
  const isKey = (row: Row, table: string) => row.value.kind === "answer" && row.value.name === keys.get(table);

  const properties = tables.flatMap((block): Block[] => {
    const rows = block.rows.filter((row) => isType(row, ADDRESSES) || isCover(row, covers));
    return rows.length === 0 ? [] : [{ ...block, rows }];
  });
  const rowBlocks = (rows: Row[]): Block[] => (rows.length === 0 ? [] : [{ kind: "rows", rows }]);
  // Each table with a key column, also one that has no cover. An endorsement can be on a row of each.
  const ownEndorsements = tables.filter(({ table }) => (keys.get(table) ?? null) !== null).map((block): Block => ({ ...block, rows: block.rows.filter((row) => isKey(row, block.table)), withEndorsements: true }));

  const ofProperties = properties.flatMap((block) => (block.kind === "each" ? block.rows : [])).flatMap((row) => (row.value.kind === "answer" && isCover(row, covers) ? [answerKey(row.value.table, row.value.name)] : []));
  const coverLine: Block[] = ofProperties.length === 0 ? [] : [{ kind: "text", text: pointingText(PROPERTY_SECTION), needsWording: false, pointsTo: ofProperties }];
  const broker = brokerRows(pages.flatMap(rowsOf));
  const sections = [
    { heading: "Policy", blocks: rowBlocks([...POLICY_ROWS]) },
    { heading: "Insured", blocks: rowBlocks(pages.flatMap((blocks) => insuredRows(rowsOf(blocks)))) },
    { heading: "Broker", blocks: rowBlocks([...broker.answers, ...broker.account]) },
    { heading: PROPERTY_SECTION, blocks: properties },
    { heading: "Cover summary", blocks: [...rowBlocks(pages.flatMap(rowsOf).filter((row) => isCover(row, covers))), ...coverLine] },
    { heading: "Limits", blocks: [toWrite(LIMITS)] },
    {
      heading: "Excesses",
      blocks: [
        ...(excesses.length === 0 ? [toWrite(STANDARD_EXCESSES)] : rowBlocks(excesses.map(({ cover, excess }) => ({ label: cover, value: { kind: "text", text: excess } })))),
        ...(hasSpecialExcesses ? [toWrite(SPECIAL_EXCESSES)] : []),
      ],
    },
    { heading: "Premium", blocks: [...rowBlocks([...PREMIUM_ROWS]), { kind: "text" as const, text: BASIS_TEXT[PREMIUM_BASIS], needsWording: false, onAdjustment: true }] },
    { heading: "Endorsements", blocks: [{ kind: "case" as const, item: "policy-endorsements" as const }, ...ownEndorsements] },
    { heading: "Important notices", blocks: notices.map(toWrite) },
  ];
  return {
    layout: { title: "Policy Schedule", sections: sections.filter(({ blocks }) => blocks.length > 0) },
    empty: sections.filter(({ blocks }) => blocks.length === 0).map(({ heading }) => heading),
  };
}

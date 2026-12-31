import type { ParseIssue } from "../../question-set/parse";
import type { SetPage } from "../spec-suggest";
import type { ShownWhen } from "../rules/shown-when";

// The input and the reply of the call that reads the rate tables of a specification (slice 12 Part B Task 19). The browser, the
// act route, and the evaluation use them.
//
// The reply names units, questions, and answers, and it gives each number as the specification writes it. It has no action name
// of SchemeServe, no id of SchemeServe, and no converted rate. read-item.ts makes the rating items from it and checks them.

export const GIVEN_BASES = ["rate-per-1000", "percent-of-sum-insured", "percent-of-premium", "flat-premium", "loading", "minimum", "fee", "commission", "tax"] as const;
export const QUOTE_TYPES = ["new-business", "adjustment", "renewal"] as const;
export const GIVEN_TARGETS = ["cover", "property", "policy"] as const;
export const CELL_RESULTS = ["number", "refer", "no-change", "not-decided"] as const;
// The closed list of the reasons why a unit gives no rate.
export const NO_RATE_REASONS = ["question", "rule", "document", "test-case", "open-point", "summary", "method", "other-subject"] as const;

export type GivenCover = { name: string; sumInsured: string | null; chosenBy: { question: string; answer: string } | null };
// All three null: each answer matches.
export type GivenMatch = { answers: string[] | null; from: string | null; to: string | null };
export type GivenCell = {
  unitId: string;
  label: string;
  when: GivenMatch[];
  result: (typeof CELL_RESULTS)[number];
  value: string | null;
  isDiscount: boolean;
  alsoRefers: boolean;
  reason: string | null;
};
export type GivenItem = {
  label: string;
  basis: (typeof GIVEN_BASES)[number];
  appliesTo: (typeof QUOTE_TYPES)[number];
  target: (typeof GIVEN_TARGETS)[number];
  cover: string | null;
  // For a loading: the covers that it changes, or the words of the text that describe them with no name.
  covers: string[] | null;
  coverWords: string | null;
  // question is null when no question of the set asks the fact.
  factors: { question: string | null; fact: string }[];
  cells: GivenCell[];
  // The other units that give a part of the item, such as the line above a table.
  alsoFrom: string[];
};
export type NoRate = { unitId: string; reason: (typeof NO_RATE_REASONS)[number] };
// An item with a wrong form is null. The units that it had then have no item, so the next call has them again.
export type RatingsReply = { covers: GivenCover[]; items: (GivenItem | null)[]; noRate: NoRate[] };

// One unit in the input of a call, as in the match call of slice 18 (rules/match-reply.ts).
export type RateUnitInput = { id: string; sectionTitle: string; above: string[]; before: string; header: string[]; text: string };
// earlier: what the model gave before for the group. done has the labels of the good items, and wrong has the items to correct.
export type EarlierItems = { covers: GivenCover[]; done: string[]; wrong: { item: GivenItem; faults: string[] }[] };
export type RatingsInput = { units: RateUnitInput[]; pages: SetPage[]; shownWhen: ShownWhen[]; earlier?: EarlierItems };

const TEXT = { type: "string", minLength: 1 };
const OR_NULL = { type: ["string", "null"] };
const listOf = (items: object, description?: string) => ({ type: "array", items, ...(description === undefined ? {} : { description }) });
const object = (properties: Record<string, unknown>) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const orNull = (schema: object) => ({ anyOf: [schema, { type: "null" }] });

// The schema of the reply of one call. unitIds are the units of the call.
export function ratingsReplySchema(unitIds: readonly string[]): Record<string, unknown> {
  const unitId = { type: "string", enum: [...unitIds] };
  const match = object({ answers: orNull(listOf(TEXT)), from: OR_NULL, to: OR_NULL });
  const cell = object({
    unitId: { ...unitId, description: "The unit that gives the result of this cell." },
    label: TEXT,
    when: listOf(match, "One entry for each factor of the item, in the same order."),
    result: { type: "string", enum: [...CELL_RESULTS] },
    value: { ...OR_NULL, description: "The number exactly as the unit writes it, with no sign and no comma. Null when the result is not a number." },
    isDiscount: { type: "boolean" },
    alsoRefers: { type: "boolean" },
    reason: OR_NULL,
  });
  const item = object({
    label: TEXT,
    basis: { type: "string", enum: [...GIVEN_BASES] },
    appliesTo: { type: "string", enum: [...QUOTE_TYPES] },
    target: { type: "string", enum: [...GIVEN_TARGETS] },
    cover: OR_NULL,
    covers: orNull(listOf(TEXT)),
    coverWords: OR_NULL,
    factors: listOf(object({ question: OR_NULL, fact: TEXT })),
    cells: { ...listOf(cell), minItems: 1 },
    alsoFrom: listOf(unitId),
  });
  const cover = object({ name: TEXT, sumInsured: OR_NULL, chosenBy: orNull(object({ question: TEXT, answer: TEXT })) });
  return object({
    covers: listOf(cover, "Each cover that an item names, one time."),
    items: listOf(item, "One item for each table or sentence that gives a rate."),
    noRate: listOf(object({ unitId, reason: { type: "string", enum: [...NO_RATE_REASONS] } }), "Each unit that is in no item."),
  });
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const has = (value: unknown, keys: readonly string[]): value is Json => isObject(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const isOneOf = (list: readonly string[], value: unknown) => typeof value === "string" && list.includes(value);

export const isGivenCover = (value: unknown): value is GivenCover =>
  has(value, ["name", "sumInsured", "chosenBy"]) && isText(value.name) && isTextOrNull(value.sumInsured) && (value.chosenBy === null || (has(value.chosenBy, ["question", "answer"]) && isText(value.chosenBy.question) && isText(value.chosenBy.answer)));

const isMatch = (value: unknown) => has(value, ["answers", "from", "to"]) && (value.answers === null || isTexts(value.answers)) && isTextOrNull(value.from) && isTextOrNull(value.to);

const isCell = (value: unknown) =>
  has(value, ["unitId", "label", "when", "result", "value", "isDiscount", "alsoRefers", "reason"]) &&
  isText(value.unitId) && isText(value.label) && Array.isArray(value.when) && value.when.every(isMatch) && isOneOf(CELL_RESULTS, value.result) &&
  isTextOrNull(value.value) && typeof value.isDiscount === "boolean" && typeof value.alsoRefers === "boolean" && isTextOrNull(value.reason);

export const isGivenItem = (value: unknown): value is GivenItem =>
  has(value, ["label", "basis", "appliesTo", "target", "cover", "covers", "coverWords", "factors", "cells", "alsoFrom"]) &&
  isText(value.label) && isOneOf(GIVEN_BASES, value.basis) && isOneOf(QUOTE_TYPES, value.appliesTo) && isOneOf(GIVEN_TARGETS, value.target) &&
  isTextOrNull(value.cover) && (value.covers === null || isTexts(value.covers)) && isTextOrNull(value.coverWords) &&
  Array.isArray(value.factors) && value.factors.every((one) => has(one, ["question", "fact"]) && isTextOrNull(one.question) && isText(one.fact)) &&
  Array.isArray(value.cells) && value.cells.length > 0 && value.cells.every(isCell) && isTexts(value.alsoFrom);

const isNoRate = (value: unknown): value is NoRate => has(value, ["unitId", "reason"]) && isText(value.unitId) && isOneOf(NO_RATE_REASONS, value.reason);

// Read the form of a reply. An entry with a wrong form does not lose the others. The function reads its own output to the same value,
// because the Worker and the browser both read the reply.
export function parseRatingsReply(value: unknown): { ok: true; reply: RatingsReply } | { ok: false; issues: ParseIssue[] } {
  if (!has(value, ["covers", "items", "noRate"]) || !Array.isArray(value.covers) || !Array.isArray(value.items) || !Array.isArray(value.noRate)) {
    return { ok: false, issues: [{ path: "$", message: "expected an object with only the lists covers, items, and noRate" }] };
  }
  return { ok: true, reply: { covers: value.covers.filter(isGivenCover), items: value.items.map((item) => (isGivenItem(item) ? item : null)), noRate: value.noRate.filter(isNoRate) } };
}

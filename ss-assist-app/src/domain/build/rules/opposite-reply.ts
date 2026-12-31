import type { RiskAction } from "./review-choice";

// The call that compares the rules with the whole specification (slice 18, opposite.ts): what the model gets, and what it gives.

// - opposite: the text gives another outcome for a case of the rule.
// - other-amount: the text gives another amount for the limit of the rule.
export const OPPOSITE_KINDS = ["opposite", "other-amount"] as const;
export type OppositeKind = (typeof OPPOSITE_KINDS)[number];

// sections: the titles of the sections of the quotes. quotes: the words that the rule was made from.
export type OppositeInput = {
  rules: { id: string; action: RiskAction; sections: string[]; quotes: string[] }[];
  sections: { id: string; title: string; text: string }[];
};
export type OppositeReply = { rules: { id: string; against: { kind: OppositeKind; quote: string }[] }[] };

const listOf = (properties: Record<string, unknown>) => ({ type: "array", items: { type: "object", additionalProperties: false, required: Object.keys(properties), properties } });
export const OPPOSITE_REPLY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["rules"],
  properties: { rules: listOf({ id: { type: "string" }, against: listOf({ kind: { type: "string", enum: [...OPPOSITE_KINDS] }, quote: { type: "string" } }) }) },
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isAgainst = (value: unknown): value is OppositeReply["rules"][number]["against"][number] => isObject(value) && OPPOSITE_KINDS.some((kind) => kind === value.kind) && typeof value.quote === "string";

// Null for a reply of another shape. An entry of another shape goes out, so its rule has no answer and the next call has it.
export function readOppositeReply(value: unknown): OppositeReply | null {
  if (!isObject(value) || !Array.isArray(value.rules)) return null;
  return { rules: value.rules.flatMap((one: unknown) => (isObject(one) && typeof one.id === "string" && Array.isArray(one.against) && one.against.every(isAgainst) ? [{ id: one.id, against: one.against }] : [])) };
}

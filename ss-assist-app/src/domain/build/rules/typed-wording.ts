import { isBlank } from "../../question-set/blank";
import { ENDORSEMENT_ROW_TEXT, SPLITS, writtenEndorsement, type BuiltEndorsement } from "./endorsement-record";
import { checkBodyHtml, markdownToHtml } from "../endorsements/markdown";
import { checkIdentifier, checkTitle, READ_TEXT } from "../endorsements/file";
import type { SpecUnit } from "./units";

// The wording of an endorsement that the specification names and does not give (slice 18). Only the person writes it. No model and no code
// makes a wording, and code saves nothing without one.

export type TypedWording = { identifier: string; title: string; text: string };
// By the name of the endorsement in the specification (wordingKey), so one wording is for each rule that has this name.
export type TypedWordings = ReadonlyMap<string, TypedWording>;
export const wordingKey = (name: string) => name.trim().toLowerCase();

export const TYPED_WORDING_TEXT = {
  noText: "The endorsement has no wording. SchemeServe does not save an endorsement with no text.",
  taken: (identifier: string) => `Another endorsement has the identifier "${identifier}". Each endorsement needs its own identifier.`,
} as const;

// Each reason why Assist cannot save the wording, by the field that the person must change. others: the identifiers of the other endorsements.
export function typedWordingFaults({ identifier, title, text }: TypedWording, others: readonly string[]): { field: keyof TypedWording; reason: string }[] {
  const { unsafe } = checkBodyHtml(markdownToHtml(text));
  const { unsafe: inNames } = checkBodyHtml(`${identifier} ${title}`);
  const faults: [keyof TypedWording, string | undefined][] = [
    ["identifier", checkIdentifier(identifier.trim())],
    ["identifier", SPLITS.test(identifier) ? ENDORSEMENT_ROW_TEXT.split(identifier.trim()) : undefined],
    ["identifier", others.some((other) => wordingKey(other) === wordingKey(identifier)) ? TYPED_WORDING_TEXT.taken(identifier.trim()) : undefined],
    ["title", checkTitle(title.trim())],
    ["title", inNames.length > 0 ? ENDORSEMENT_ROW_TEXT.unsafe(inNames) : undefined],
    ["text", isBlank(text) ? TYPED_WORDING_TEXT.noText : unsafe.length > 0 ? READ_TEXT.unsafe(unsafe) : undefined],
  ];
  return faults.flatMap(([field, reason]) => (reason === undefined ? [] : [{ field, reason }]));
}
export const typedWordingReasons = (typed: TypedWording, others: readonly string[]): string[] => typedWordingFaults(typed, others).map(({ reason }) => reason);

// The record of a wording. unit is the text that names the endorsement.
export const typedEndorsement = (unit: SpecUnit, { identifier, title, text }: TypedWording, id: number): BuiltEndorsement =>
  writtenEndorsement({ unit, identifier: identifier.trim(), title: title.trim(), text }, id);

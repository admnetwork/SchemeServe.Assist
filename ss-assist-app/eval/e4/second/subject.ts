// What the shared judge and the shared form need from the key of the second specification. The five pass marks are PLAIN_MARKS, with no
// change. The lead set them for this specification on 2026-12-26, before the first run. Do not lower them after a run.

import { conditionAsked, type Trace } from "../plain-form";
import type { MarkSubject } from "../plain-marks";
import { ANSWER_KEY, GROUPS, KEY_APPROVAL } from "./answer-key";
import { LIST_REF, LIST_TEXT } from "./score";
import { ACCEPTED, MORE_WORDS } from "./words";

const LIST = GROUPS.find(({ place }) => place === "vehicle")!;
const LIST_ITEM = { ref: LIST_REF, text: LIST_TEXT, words: [["vehicles"], ["list", "own", "owns", "owned"]] };

// A page of the PDF ends inside this quote. The quote check does not find one piece across the "Page N" line.
const PIECES: Readonly<Record<string, readonly string[]>> = {
  V6: ["Ask whether the vehicle has been", "modified from the maker's specification"],
};

export const SECOND_TRACE: Trace = { quotes: { ...Object.fromEntries(ANSWER_KEY.map(({ ref, quote }) => [ref, PIECES[ref] ?? quote])), [LIST_REF]: LIST.quote }, words: MORE_WORDS, accepted: ACCEPTED };

const itemOf = new Map(ANSWER_KEY.map((item) => [item.ref, item]));

export const SECOND_SUBJECT: MarkSubject = {
  items: ANSWER_KEY.map(({ ref, text, showWhen, showWhenAll }) => {
    const controls = [...(showWhen ?? []), ...(showWhenAll ?? [])].map((control) => control.ref);
    return { ref, text, ...(controls.length === 0 ? {} : { controls }) };
  }),
  isBasic: (ref) => itemOf.get(ref)?.basic ?? false,
  whyBasic: (ref) => itemOf.get(ref)!.why,
  askedOf: (ref) => itemOf.get(ref)!.quote,
  conditionAsked: (ref, sections) => conditionAsked(itemOf.get(ref) ?? LIST_ITEM, sections, MORE_WORDS),
  claimsTables: ["H2"],
  approval: KEY_APPROVAL === null ? "a draft. No expert approved the key of this specification." : `approved by ${KEY_APPROVAL.by} on ${KEY_APPROVAL.date}.`,
};

import { useId } from "react";
import { endorsementsByHand, leftOutRules, unbuiltDeclines, type EndorsementByHand, type LeftOutKind, type LeftOutRule, type QuotedText } from "../../domain/build/rules/decision-groups";
import type { Review } from "../../domain/build/rules/review";
import { plural } from "../text";
import { RULES_TEXT } from "./rules-review-text";

// The last look at the rules before the import (slice 18): what the bundle does not have, and what an underwriter must do by hand. The
// declines come first, because SchemeServe can then give a price for a case that the specification declines.

const KINDS = {
  decline: "Decline",
  refer: "Referral",
  warning: "Warning",
  "endorsement-trigger": "Rule that adds an endorsement",
  endorsement: "Endorsement",
  none: "Text with no rule",
  unread: "Text that Assist did not read",
} satisfies Record<LeftOutKind, string>;
const ORDER = Object.keys(KINDS);

export const LAST_LOOK_TEXT = {
  leftOut: (count: number) => `You left out ${plural(count, "item", "items")} of the rules. The new scheme does not get ${count === 1 ? "it" : "them"}:`,
  declines: (count: number) => `${plural(count, "of these is a decline", "of these are declines")}. SchemeServe can give a price for a case that the specification declines.`,
  unbuilt: (count: number) => `Assist cannot build ${plural(count, "decline", "declines")}. Add ${count === 1 ? "it" : "each one"} in SchemeServe after the import, because SchemeServe can give a price for such a case before that:`,
  lostPair: "You kept the other rule of the pair.",
} as const;

const textOf = ({ quote, sectionTitle, reference }: QuotedText) => `“${quote}” (${[sectionTitle, reference ?? ""].filter((one) => one !== "").join(", ")})`;
const textsOf = (texts: readonly QuotedText[]) => texts.map(textOf).join("; ");

type Insurers = readonly { id: number; name: string }[];
type Props = { leftOut: readonly LeftOutRule[]; unbuilt: readonly { itemId: string; texts: readonly QuotedText[] }[]; byHand: readonly EndorsementByHand[]; insurers: Insurers };

export const RulesLastLook = ({ review, insurers }: { review: Pick<Review, "items">; insurers: Insurers }) => (
  <LastLook leftOut={leftOutRules(review)} unbuilt={unbuiltDeclines(review)} byHand={endorsementsByHand(review)} insurers={insurers} />
);

export function LastLook({ leftOut, unbuilt, byHand, insurers }: Props) {
  const id = useId();
  const insurerName = (one: number) => insurers.find((other) => other.id === one)?.name ?? String(one);
  const inOrder = [...leftOut].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const declines = leftOut.filter(({ kind }) => kind === "decline").length;
  return (
    <>
      {leftOut.length > 0 && (
        <div>
          <p id={`${id}-out`} className="build-limits__lead">
            {LAST_LOOK_TEXT.leftOut(leftOut.length)}
          </p>
          {declines > 0 && <p className="compare__note">{LAST_LOOK_TEXT.declines(declines)}</p>}
          <ul className="build-limits" aria-labelledby={`${id}-out`}>
            {inOrder.map(({ itemId, kind, texts, isLostPair }) => (
              <li key={itemId}>{`${KINDS[kind]}: ${textsOf(texts)}${isLostPair ? `. ${LAST_LOOK_TEXT.lostPair}` : ""}`}</li>
            ))}
          </ul>
        </div>
      )}
      {unbuilt.length > 0 && (
        <div>
          <p id={`${id}-unbuilt`} className="build-limits__lead">
            {LAST_LOOK_TEXT.unbuilt(unbuilt.length)}
          </p>
          <ul className="build-limits" aria-labelledby={`${id}-unbuilt`}>
            {unbuilt.map(({ itemId, texts }) => (
              <li key={itemId}>{textsOf(texts)}</li>
            ))}
          </ul>
        </div>
      )}
      {byHand.length > 0 && (
        <div>
          <p id={`${id}-hand`} className="build-limits__lead">
            {RULES_TEXT.byHand(byHand.length)}
          </p>
          <ul className="build-limits" aria-labelledby={`${id}-hand`}>
            {byHand.map((one, index) => (
              <li key={`${one.identifier} ${index}`}>{byHandLine(one, insurerName)}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// The review and the last look use the same line.
export const byHandLine = ({ identifier, title, isRuleLeftOut, onlyFor, when }: EndorsementByHand, insurerName: (id: number) => string) =>
  when !== undefined
    ? `${identifier === "" ? RULES_TEXT.byHandNoName : RULES_TEXT.endorsement(identifier, title)}. ${RULES_TEXT.byHandNoWording(when)}`
    : `${RULES_TEXT.endorsement(identifier, title)}. ${onlyFor !== undefined ? RULES_TEXT.byHandFor(onlyFor.map(insurerName)) : RULES_TEXT.byHandWhy[isRuleLeftOut ? "leftOut" : "none"]}`;

import { withoutMarkup, specQuotePlaces } from "../spec-quote";
import type { SpecSection } from "../spec-sections";
import type { QuestionSet } from "../../question-set/types";
import type { MatchedUnit } from "./match";
import type { OppositeInput, OppositeKind, OppositeReply } from "./opposite-reply";
import { numbersIn } from "./quote-numbers";
import { NO_CHOICES, type RiskAction } from "./review-choice";
import { draftsOf, type Draft, type ReviewSource } from "./review-items";

// The places where a specification disagrees with one of its rules (slice 18). The match reads the specification in small groups, so no call of
// it sees two sections together. One more call gets the declines and the referrals with the whole text. Code checks each quote of the reply, and
// the review then asks the person. The call changes no rule, and it is not a gate: the person can work and import without it.

// On since the real runs found the planted places with no false one (eval/e4/README.md, "The texts that disagree"). When it is off, no call starts, and the
// review has nothing of this check.
export const CHECKS_OPPOSITES: boolean = true;

// The state of the check for the page and for the hand over. Undefined before the reading ends, and while the check is off.
export type OppositeCheck = "running" | "failed" | "done";

// start and end are places in the text of all the sections, as in SpecUnit.
type Place = { start: number; end: number };
// The rules of one quote with one action are one rule here, for example when the match gave one rule for each answer.
export type ComparedRule = { key: string; action: RiskAction; sections: string[]; quotes: string[]; places: Place[] };
// text: the words of the specification, never those of the reply. id is the same after another call with the same result.
export type Opposite = { id: string; kind: OppositeKind; action: RiskAction; own: Place[]; place: Place; sectionTitle: string; text: string };
// Why code refused an entry of the reply.
// - unknown: no such rule in the call. not-found: the words are not in the specification. own: they are the words of the rule itself.
// - no-amount: an other amount with no number that the rule does not have. again: the same place a second time.
export const DROP_REASONS = ["unknown", "not-found", "own", "no-amount", "again"] as const;
export type Dropped = { ruleKey: string | null; why: (typeof DROP_REASONS)[number]; quote: string };

const unique = <T>(items: readonly T[]): T[] => [...new Set(items)];
const overlaps = (a: Place, b: Place) => a.start < b.end && b.start < a.end;
const placeOf = ({ unit, quote }: ReviewSource): Place => ({ start: unit.start + (quote?.start ?? 0), end: unit.start + (quote?.end ?? unit.text.length) });

// The action that the text gives. An action of the person does not change it, so the person can choose while a call runs.
function actionOf({ rule }: Pick<Draft, "rule">, { lacksAction, isOneCover }: ReviewSource): RiskAction | null {
  const kind = lacksAction ? "refer" : isOneCover ? "decline" : rule?.result.kind;
  return kind === "refer" || kind === "decline" ? kind : null;
}
// A covered rule has its own text, and the specification can disagree with itself there. So its text is not a text of the rule.
const ownSources = ({ kind, sources }: Pick<Draft, "kind" | "sources">) => (kind === "rule" ? sources.filter(({ decides, isCovered, quote }) => decides && !isCovered && quote !== null) : []);

// The declines and the referrals with a condition, in the order of the specification.
export function comparedRules(units: readonly MatchedUnit[], set: QuestionSet, sections: readonly SpecSection[]): ComparedRule[] {
  const { drafts } = draftsOf({ units, set, sections, endorsements: { built: [], refused: [], unread: [] }, pictures: [], toPlain: (html) => html }, NO_CHOICES);
  const rules = new Map<string, ComparedRule>();
  for (const draft of drafts) {
    const sources = ownSources(draft).sort((a, b) => placeOf(a).start - placeOf(b).start);
    const action = sources[0] === undefined ? null : actionOf(draft, sources[0]);
    if (action === null || draft.rule!.result.rules.length === 0) continue;
    const key = `${action} ${unique(sources.map((source) => `${placeOf(source).start}-${placeOf(source).end}`)).join(" ")}`;
    const places = key.split(" ").slice(1).map((one) => one.split("-").map(Number)).map(([start, end]) => ({ start: start!, end: end! }));
    rules.set(key, { key, action, places, sections: unique(sources.map(({ unit }) => unit.sectionTitle)), quotes: unique(sources.map(({ unit, quote }) => unit.text.slice(quote!.start, quote!.end))) });
  }
  return [...rules.values()].sort((a, b) => a.places[0]!.start - b.places[0]!.start);
}

// A longer text goes in parts of whole sections, each one with all the rules. The four long specifications that we have need one part.
export const PART_CHARACTERS = 40_000;
export function specParts(sections: readonly SpecSection[], most = PART_CHARACTERS): SpecSection[][] {
  const parts: SpecSection[][] = [];
  let size = 0;
  for (const section of sections.filter(({ text }) => text.trim() !== "")) {
    if (parts.length === 0 || size + section.text.length > most) {
      parts.push([]);
      size = 0;
    }
    parts.at(-1)!.push(section);
    size += section.text.length;
  }
  return parts;
}

export const oppositeInput = (rules: readonly ComparedRule[], part: readonly SpecSection[]): OppositeInput => ({
  rules: rules.map(({ action, sections, quotes }, index) => ({ id: `rule-${index + 1}`, action, sections, quotes })),
  sections: part.map(({ id, title, text }) => ({ id, title, text })),
});

// The words of a place for the page. A row of a table has a comma between its cells.
const wordsAt = (text: string) => withoutMarkup(text).split("|").map((cell) => cell.trim()).filter((cell) => cell !== "").join(", ");

// The checks in code. rules are those of the call, in its order. missing has the ones with no entry in the reply.
export function checkOpposites(rules: readonly ComparedRule[], sections: readonly SpecSection[], { rules: entries }: OppositeReply): { found: Opposite[]; dropped: Dropped[]; missing: ComparedRule[] } {
  const all = sections.map(({ text }) => text).join("");
  const places = specQuotePlaces(all);
  const starts = sections.map((_, index) => sections.slice(0, index).reduce((sum, { text }) => sum + text.length, 0));
  const sectionAt = ({ start }: Place) => sections[starts.filter((from) => from <= start).length - 1]!;
  const byId = new Map(rules.map((rule, index) => [`rule-${index + 1}`, rule]));
  const found = new Map<string, Opposite>();
  const dropped: Dropped[] = [];
  for (const { id, against } of entries) {
    const rule = byId.get(id);
    for (const { kind, quote } of against) {
      const drop = (why: Dropped["why"]) => void dropped.push({ ruleKey: rule?.key ?? null, why, quote });
      if (rule === undefined) {
        drop("unknown");
        continue;
      }
      const at = places(quote);
      const place = at.find((one) => !rule.places.some((own) => overlaps(own, one)));
      if (place === undefined) {
        drop(at.length === 0 ? "not-found" : "own");
        continue;
      }
      const ownNumbers = rule.quotes.flatMap((text) => numbersIn(text).flatMap(({ values }) => values));
      if (kind === "other-amount" && !numbersIn(all.slice(place.start, place.end)).some(({ values }) => !values.some((value) => ownNumbers.includes(value)))) {
        drop("no-amount");
        continue;
      }
      const key = `opposite: ${rule.key} / ${place.start}-${place.end}`;
      if (found.has(key)) drop("again");
      else found.set(key, { id: key, kind, action: rule.action, own: rule.places, place, sectionTitle: sectionAt(place).title, text: wordsAt(all.slice(place.start, place.end)) });
    }
  }
  const answered = new Set(entries.map(({ id }) => id));
  return { found: [...found.values()], dropped, missing: rules.filter((_, index) => !answered.has(`rule-${index + 1}`)) };
}

// True when each one is the other side of the other one, so one question is sufficient.
export const isOtherSide = (a: Opposite, b: Opposite) => a.own.some((place) => overlaps(place, b.place)) && b.own.some((place) => overlaps(place, a.place));

type Item = Pick<Draft, "id" | "kind" | "rule" | "sources">;
// isWider is true for a rule that covers the one of the other text.
export type OtherRule = { id: string; isWider: boolean };
type AskedOpposite = Opposite & { ruleIds: OtherRule[] };
// The texts to ask about, by the id of the item. ruleIds has the items of the rules that the other text gave, without those that the person left
// out. A text asks at one item only. It does not ask in these cases:
// - The person left out the rule, or each rule of the other text.
// - The other text is in the same rule, or a pair already asks about the two rules.
export function oppositesByItem<T extends Item>(items: readonly T[], found: readonly Opposite[], pairs: readonly { itemIds: readonly string[] }[], isOut: (item: T) => boolean): Map<string, AskedOpposite[]> {
  const byItem = new Map<string, AskedOpposite[]>();
  if (found.length === 0) return byItem;
  const sides = items.flatMap((item) => ownSources(item).map((source) => ({ item, action: actionOf(item, source), place: placeOf(source) })));
  const asked: Opposite[] = [];
  for (const one of [...found].sort((a, b) => a.own[0]!.start - b.own[0]!.start || a.place.start - b.place.start)) {
    const own = sides.find(({ item, action, place }) => action === one.action && one.own.some(({ start, end }) => start === place.start && end === place.end) && !isOut(item))?.item;
    const others = unique(sides.filter(({ place }) => overlaps(place, one.place)).map(({ item }) => item));
    const wider = items.filter((item) => item !== own && !others.includes(item) && !isOut(item) && item.kind === "rule" && item.sources.some((source) => source.isCovered && overlaps(placeOf(source), one.place)));
    if (own === undefined || others.includes(own) || (others.length > 0 && others.every(isOut) && wider.length === 0) || asked.some((other) => isOtherSide(one, other))) continue;
    if (pairs.some(({ itemIds }) => itemIds.includes(own.id) && others.some((other) => itemIds.includes(other.id)))) continue;
    asked.push(one);
    byItem.set(own.id, [...(byItem.get(own.id) ?? []), { ...one, ruleIds: [...others.filter((item) => !isOut(item)).map(({ id }) => ({ id, isWider: false })), ...wider.map(({ id }) => ({ id, isWider: true }))] }]);
  }
  return byItem;
}

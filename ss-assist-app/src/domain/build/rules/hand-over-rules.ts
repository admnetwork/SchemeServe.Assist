import { endorsementIdentifiers } from "../../bundle/rules";
import { REMOVED_TEXT, removedIdentifiers } from "../../bundle/removed-endorsements";
import { printedNames } from "../../bundle/template-text";
import { withWordingMark } from "../../bundle/wording-needed";
import { NO_RULES_TEXT } from "../../bundle/origin";
import type { QuestionSet } from "../../question-set/types";
import type { AddPart } from "../built-parts";
import type { AcceptedQuestion } from "../spec-suggest";
import { decisionQuestions, type RequiredChoices } from "./decision-questions";
import type { OppositeCheck } from "./opposite";
import { bundleRules, type RuleSource } from "./record";
import type { Review } from "./review";
import { withWarnings } from "./warning-questions";

// What the review gives to the hand over (slice 18 Task 9): the questions of the warnings, the records of the bundle, and each reason
// that blocks. Only `accepted` goes in, so an item that is open, left out, or not built never does.
//
// The first rules remove each endorsement that a trigger adds, so that a changed answer takes it off (bundleRules in record.ts, Task 11). A
// note names these endorsements, because a quote can also remove one that an underwriter added by hand.

type Place = { title: string; count: number };
const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
const titleText = (title: string) => (title.trim() === "" ? "a part with no title" : `"${title}"`);
const placesText = (places: readonly Place[]) => places.map(({ title, count }) => `${titleText(title)} (${count})`).join(", ");

export const RULES_HAND_OVER_TEXT = {
  notRead: "Assist did not read the rules yet. Read the rules, or choose to import with no rules.",
  // count is the one that the review shows. One decision can be about more than one text, so the sections have no count.
  decisions: (count: number, titles: readonly string[]) => `${many(count, "decision about the rules is", "decisions about the rules are")} open. ${count === 1 ? "It is" : "They are"} in: ${titles.map(titleText).join(", ")}. Answer each one in the list of the rules.`,
  waiting: (count: number, places: readonly Place[]) => `Assist did not read the rules of ${many(count, "part", "parts")} of the specification yet: ${placesText(places)}. ${count === 1 ? "It waits" : "They wait"} for a call. Press "Go on with the reading".`,
  failed: (count: number, places: readonly Place[]) => `The call for the rules failed for ${many(count, "part", "parts")} of the specification: ${placesText(places)}. Run ${count === 1 ? "it" : "them"} again, or leave ${count === 1 ? "it" : "them"} out.`,
  notBuilt: (count: number, places: readonly Place[]) => `${many(count, "item of the rules is", "items of the rules are")} not in the bundle, because Assist cannot build ${count === 1 ? "it" : "them"}: ${placesText(places)}. The list of the rules gives the reason. Add ${count === 1 ? "it" : "them"} in SchemeServe after the import.`,
  warningOut: (warning: string, reason: string) => `Assist cannot add the question of the warning "${warning}". ${reason} Leave out the warning to go on.`,
  warnings: (count: number) => `The bundle has ${many(count, "question", "questions")} for the warnings of the specification.`,
  // The check against the whole specification (opposite.ts). It is an extra check, so these notes block nothing.
  opposites: {
    running: "Assist still compares the rules with the whole specification. The import does not wait for this check, and Assist can still find a text that does not agree with a rule. After the import, you must correct such a rule by hand in SchemeServe.",
    failed: "Assist did not compare the rules with the whole specification, because the call failed. You can import without this check, or press \"Compare again\" in the list of the rules.",
  },
  // names: each question that the person took out, with the one that stays. Assist does not change a wording.
  goneInWording: (identifiers: readonly string[], names: readonly (readonly [string, string])[]) => `The wording of ${identifiers.join(", ")} has the name of a question that you took out of the build. Change the name in the wording before you use the scheme: ${names.map(([gone, kept]) => `${gone} to ${kept}`).join(", ")}.`,
  // removals: the rules that Assist adds, so they do not come from the specification.
  built: (rules: number, removals: number, endorsements: number) => {
    const own = [...(rules === 0 ? [] : [many(rules, "rule", "rules")]), ...(endorsements === 0 ? [] : [many(endorsements, "endorsement", "endorsements")])].join(" and ");
    return `The bundle has ${own} from the specification${removals === 0 ? "" : `, and ${many(removals, "rule that removes", "rules that remove")} an endorsement before a trigger adds it again`}.`;
  },
} as const;

// toMake is the count of the choices to make (decision-groups.ts). oppositeCheck is the state of the check of opposite.ts.
export type ReviewForHandOver = Pick<Review, "items" | "open" | "units" | "accepted"> & { toMake: number; oppositeCheck?: OppositeCheck };

const NO_REQUIRED: RequiredChoices = new Map();

const NO_GONE: ReadonlyMap<string, string> = new Map();

// The two parts of the rules for withParts. withoutRules is the choice of the person to import with no rules. It drops the warnings too, and
// it needs no decision. suggested: the suggested questions that the person accepted. required: the choices of the person about them, which also
// apply with no rules. gone: the questions that the person took out, because two sections built them (spec-asked-twice.ts).
// referrals: the rules for the covers with no price and for the cells that refer (ratingReferrals in hand-over-ratings.ts).
export function rulesParts(review: ReviewForHandOver, { withoutRules = false, referrals = [], suggested = [], required = NO_REQUIRED, gone = NO_GONE }: { withoutRules?: boolean; referrals?: readonly RuleSource[]; suggested?: readonly AcceptedQuestion[]; required?: RequiredChoices; gone?: ReadonlyMap<string, string> } = {}): { warnings: AddPart; rules: AddPart } {
  // The rating reads the set after this part, so it sees each question that is now required. The rules of the rating do not count here,
  // because they come from that set.
  // The notes about these questions come after the rating (settledPart in decision-questions.ts).
  const settled = (set: QuestionSet) => decisionQuestions({ set, rules: withoutRules ? [] : review.accepted.rules, added: suggested, choices: required }).set;
  if (withoutRules) return { warnings: ({ set }) => ({ set: settled(set) }), rules: () => ({ withoutRules: true, notes: [NO_RULES_TEXT] }) };
  return { warnings: ({ set }) => warningsOf(review, settled(set)), rules: ({ set }) => rulesOf(review, set, referrals, gone) };
}

function warningsOf({ accepted }: ReviewForHandOver, source: QuestionSet): ReturnType<AddPart> {
  const { set, added, notAdded } = withWarnings(source, accepted.warnings);
  const words = new Map(accepted.warnings.map(({ id, result }) => [id, result.reason ?? ""]));
  return { set, notes: added.length === 0 ? [] : [RULES_HAND_OVER_TEXT.warnings(added.length)], reasons: notAdded.map(({ id, reason }) => RULES_HAND_OVER_TEXT.warningOut(words.get(id) ?? "", reason)) };
}

// set has the questions of the warnings.
function rulesOf({ items, open, units, accepted, toMake, oppositeCheck }: ReviewForHandOver, set: Parameters<AddPart>[0]["set"], referrals: readonly RuleSource[], gone: ReadonlyMap<string, string>): ReturnType<AddPart> {
  const sources = [...accepted.rules, ...referrals];
  if (sources.some(({ result }) => result.kind === "refer" && result.authorityLevel === null)) throw new Error("An accepted referral has no authority level.");

  const endorsements = accepted.endorsements.map(({ record, needsWording }) => (needsWording ? withWordingMark(record) : record));
  const idOf = new Map(accepted.endorsements.map(({ identifier, record }) => [identifier, record.unit.sourceId]));
  // Each referral has a level, so bundleRules does not use this one.
  const rules = bundleRules(sources, { set, authorityLevel: 0 }).map(({ rule, record }) => ({ record, endorsements: endorsementIdentifiers(rule).flatMap((name) => idOf.get(name) ?? []) }));

  const titleOf = new Map(units.map(({ unit }) => [unit.id, unit.sectionTitle]));
  const textOf = (text: (count: number, places: readonly Place[]) => string, found: readonly { unitIds: readonly string[] }[]): string[] => {
    const counts = new Map<string, number>();
    for (const { unitIds } of found) {
      const title = titleOf.get(unitIds[0] ?? "") ?? "";
      counts.set(title, (counts.get(title) ?? 0) + 1);
    }
    return found.length === 0 ? [] : [text(found.length, [...counts].map(([title, count]) => ({ title, count })))];
  };
  const goneIn = accepted.endorsements.flatMap(({ identifier, record }) => printedNames(String((record.body as { body?: unknown }).body ?? ""), [...gone.keys()]).map((name) => ({ identifier, name })));
  const isWaiting = ({ why }: Review["open"][number]) => why.includes("waiting");
  const isFailed = ({ why }: Review["open"][number]) => why.includes("failed");
  const toDecide = open.filter((item) => !isWaiting(item) && !isFailed(item));
  const removals = rules.filter(({ record }) => removedIdentifiers([record]).length > 0).length;
  const removed = removedIdentifiers(rules.map(({ record }) => record));
  return {
    parts: { endorsements, rules },
    reasons: [
      // The review has no unit before the first call starts.
      ...(units.length === 0 ? [RULES_HAND_OVER_TEXT.notRead] : []),
      ...textOf((_count, places) => RULES_HAND_OVER_TEXT.decisions(toMake, places.map(({ title }) => title)), toDecide),
      ...textOf(RULES_HAND_OVER_TEXT.waiting, open.filter(isWaiting)),
      ...textOf(RULES_HAND_OVER_TEXT.failed, open.filter((item) => isFailed(item) && !isWaiting(item))),
    ],
    notes: [
      ...(oppositeCheck === "running" || oppositeCheck === "failed" ? [RULES_HAND_OVER_TEXT.opposites[oppositeCheck]] : []),
      ...(rules.length + endorsements.length === 0 ? [] : [RULES_HAND_OVER_TEXT.built(rules.length - removals, removals, endorsements.length)]),
      ...(removed.length === 0 ? [] : [REMOVED_TEXT(removed)]),
      ...(goneIn.length === 0 ? [] : [RULES_HAND_OVER_TEXT.goneInWording([...new Set(goneIn.map(({ identifier }) => identifier))], [...gone].filter(([name]) => goneIn.some((one) => one.name === name)))]),
      // An item that waits or failed is also in this state. It has its own reason above.
      ...textOf(RULES_HAND_OVER_TEXT.notBuilt, items.filter((item) => item.state === "not-built" && item.open.length === 0)),
    ],
  };
}

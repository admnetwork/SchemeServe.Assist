import { endorsementIdentifiers } from "../../bundle/rules";
import { withWordingMark } from "../../bundle/wording-needed";
import type { QuestionSet } from "../../question-set/types";
import type { BuiltParts } from "../built-parts";
import type { HandOverBuild } from "../hand-over";
import { ruleItems } from "./record";
import type { OpenItem, Review } from "./review";
import type { WithWarnings } from "./warning-questions";

// What the review gives to the hand over (slice 18 Task 9): the set with the questions of the warnings, the records of the bundle, and each
// reason that blocks. Only `accepted` goes in, so an item that is open, left out, or not built never does.
//
// The trigger of an endorsement stays out of the bundle. Without an earlier rule that removes the endorsement, a changed answer does not take
// it off. Task 11 makes that rule. triggersOut names the endorsements, so that nothing goes away with no notice.

// reasons block the import and the download. notes do not.
export type RulesHandOver = { set: QuestionSet; parts: BuiltParts; reasons: string[]; notes: string[] };

type Place = { title: string; count: number };
const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
const placesText = (places: readonly Place[]) => places.map(({ title, count }) => `"${title}" (${count})`).join(", ");

export const RULES_HAND_OVER_TEXT = {
  decisions: (count: number, places: readonly Place[]) => `${many(count, "item of the rules needs", "items of the rules need")} a decision. ${count === 1 ? "It is" : "They are"} in: ${placesText(places)}. Accept or leave out each one.`,
  waiting: (count: number, places: readonly Place[]) => `Assist did not read the rules of ${many(count, "part", "parts")} of the specification yet: ${placesText(places)}. ${count === 1 ? "It waits" : "They wait"} for a call. Go on with the rules.`,
  failed: (count: number, places: readonly Place[]) => `The call for the rules failed for ${many(count, "part", "parts")} of the specification: ${placesText(places)}. Run ${count === 1 ? "it" : "them"} again, or leave ${count === 1 ? "it" : "them"} out.`,
  warningOut: (warning: string, reason: string) => `Assist cannot add the question of the warning "${warning}". ${reason} Leave out the warning to go on.`,
  triggersOut: (identifiers: readonly string[]) => `The bundle does not have the rules that add ${identifiers.length === 1 ? "this endorsement" : "these endorsements"}: ${identifiers.join(", ")}. Assist does not build the rule that takes an endorsement off again yet. Add both rules in SchemeServe after the import.`,
  built: (rules: number, endorsements: number, questions: number) => `The bundle has ${many(rules, "rule", "rules")}, ${many(endorsements, "endorsement", "endorsements")}, and ${many(questions, "question", "questions")} for warnings from the specification. It has no rating, risk group, or document from the specification.`,
} as const;

export function rulesHandOver({ open, units, accepted }: Pick<Review, "open" | "units" | "accepted">, { set, added, notAdded }: WithWarnings): RulesHandOver {
  const isTrigger = ({ result }: { result: { kind: string } }) => result.kind === "endorsement-trigger";
  const rules = accepted.rules.filter((item) => !isTrigger(item));
  if (rules.some(({ result }) => result.kind === "refer" && result.authorityLevel === null)) throw new Error("An accepted referral has no authority level.");

  const endorsements = accepted.endorsements.map(({ record, needsWording }) => (needsWording ? withWordingMark(record) : record));
  const idOf = new Map(accepted.endorsements.map(({ identifier, record }) => [identifier, record.unit.sourceId]));
  // Each referral has a level, so ruleItems does not use this one.
  const built = ruleItems(rules, { set, authorityLevel: 0 }).flatMap((item) => item.rules);
  const parts: BuiltParts = { endorsements, rules: built.map(({ rule, record }) => ({ record, endorsements: endorsementIdentifiers(rule).flatMap((name) => idOf.get(name) ?? []) })) };

  const titleOf = new Map(units.map(({ unit }) => [unit.id, unit.sectionTitle]));
  const reason = (text: (count: number, places: readonly Place[]) => string, items: readonly OpenItem[]): string[] => {
    const counts = new Map<string, number>();
    for (const { unitIds } of items) {
      const title = titleOf.get(unitIds[0] ?? "") ?? "";
      counts.set(title, (counts.get(title) ?? 0) + 1);
    }
    return items.length === 0 ? [] : [text(items.length, [...counts].map(([title, count]) => ({ title, count })))];
  };
  const isWaiting = ({ why }: OpenItem) => why.includes("waiting");
  const isFailed = ({ why }: OpenItem) => why.includes("failed");
  const words = new Map(accepted.warnings.map(({ id, result }) => [id, result.reason ?? ""]));
  const triggers = [...new Set(accepted.rules.filter(isTrigger).map(({ result }) => result.endorsement ?? ""))];
  return {
    set,
    parts,
    reasons: [
      ...reason(RULES_HAND_OVER_TEXT.decisions, open.filter((item) => !isWaiting(item) && !isFailed(item))),
      ...reason(RULES_HAND_OVER_TEXT.waiting, open.filter(isWaiting)),
      ...reason(RULES_HAND_OVER_TEXT.failed, open.filter((item) => isFailed(item) && !isWaiting(item))),
      ...notAdded.map(({ id, reason: why }) => RULES_HAND_OVER_TEXT.warningOut(words.get(id) ?? "", why)),
    ],
    notes: [RULES_HAND_OVER_TEXT.built(built.length, endorsements.length, added.length), ...(triggers.length === 0 ? [] : [RULES_HAND_OVER_TEXT.triggersOut(triggers)])],
  };
}

// The build that handOver() and HandOverStep take. With no review, it is the build as it was.
// The set must be the one of rulesHandOver, because a rule on a total names the place of its column.
export function buildWithRules<T extends HandOverBuild>(build: T, rules: RulesHandOver | undefined): T {
  return rules === undefined ? build : { ...build, set: rules.set, bundleParts: rules.parts };
}

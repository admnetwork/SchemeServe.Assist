import { postedRatingOf, type ImportMap } from "../../domain/bundle/import-map";
import { and, type ImportPlan } from "../../domain/bundle/import-plan";
import { NO_RATING_TEXT } from "../../domain/bundle/rating-plan";
import type { SourceId } from "../../domain/bundle/types";
import type { ConfirmRun } from "../useConfirm";
import { plural } from "../text";
import { STEP_TEXT } from "./import-steps";

// Slice 13 Task 4, review: Publish runs before the rules and the ratings, and does not wait for the endorsements. So a
// published scheme can miss some of them after a run. This text says so at the top of the result.
// - The counts come from the plan and the import map, not from the step states. A rules step that is done can hold a
//   rule that the target refused, and a run that creates one item again gives "done" for each other step.
// - An item of `missing` is in the map, but the target does not have it, so it does not count as created.

export const PUBLISH_WARNING_TEXT = {
  published: (name: string) => `Scheme ${name} is published, but this import is not complete.`,
  publishUnknown: (name: string) => `SchemeServe gave no clear answer to the publish of scheme ${name}, so it can be published. This import is not complete.`,
  created: (counts: string) => `Created: ${counts}.`,
  enabled: (kinds: string) => `Quotes can go through without the missing ${kinds}.`,
  unknown: (kinds: string) => `If the scheme is enabled, quotes can go through without the missing ${kinds}.`,
  disabled: "The import created the scheme as disabled. Keep it disabled until the import is complete.",
  next: "Press Confirm again to continue the import, or disable the scheme in SchemeServe.",
  nextDisabled: "Press Confirm again to continue the import.",
} as const;

type Input = {
  plan: ImportPlan;
  run: ConfirmRun;
  map: ImportMap | undefined;
  // The mapping key of each item that the import map names and the target does not have.
  missing: readonly string[];
  // True when the run, or the run before it, gave rating files. The person uploads those ratings.
  hasRatingFiles: boolean;
};

const KINDS = [
  { step: "rules", one: "rule", many: "rules" },
  { step: "endorsements", one: "endorsement", many: "endorsements" },
  { step: "ratings", one: "rating", many: "ratings" },
] as const;

// The warning of a finished run, or undefined when the scheme is not published or has each item of the plan.
export function publishWarning({ plan, run, map, missing, hasRatingFiles }: Input): string | undefined {
  const results = run.result.steps;
  const entries = map?.entries ?? [];
  // The import map holds each publish at once: the last one, the first one of two, and the one of an added page.
  const published = entries.some(({ key }) => key.startsWith("publish:") || key.startsWith("publish1:"));
  const unclear = results.some(({ message }) => message !== undefined && (message.includes(STEP_TEXT.publishUnknown) || message.includes(STEP_TEXT.noPublishedId)));
  if (!published && !unclear) return undefined;

  const onTarget = new Set(entries.map(({ key }) => key).filter((key) => !missing.includes(key)));
  // A unit that is left out, or an endorsement that the target scheme has already, is not an item to create.
  const skipped = new Set([...plan.leftOut.map(({ key }) => key), ...(plan.endorsementMatches ?? []).map(({ key }) => key)]);
  const short = KINDS.flatMap(({ step: kind, one, many }) => {
    const steps = plan.steps.filter((step) => step.kind === kind && step.included).map(({ n }) => n);
    const isPosted = (key: string) => kind !== "ratings" || plan.ratings === undefined || plan.ratings.some((rating) => rating.key === key && rating.post.post);
    const keys = Object.entries(plan.unitSteps).flatMap(([key, at]) => (!skipped.has(key) && at.some((n) => steps.includes(n)) && isPosted(key) ? [key] : []));
    if (kind === "ratings") {
      // A done step gave each other rating in a file, and the result shows the note of the files.
      const incomplete = results.some(({ n, state, message }) => steps.includes(n) && (state !== "done" || (message === STEP_TEXT.onlyOther && !hasRatingFiles)));
      if (!incomplete) return [];
    }
    // Assist posts only the ratings of the plan. A person uploads each other one, so Confirm never creates it.
    // A unit key and a mapping key have the same form for these kinds: [kind, type of the id, id].
    const done = keys.filter((key) => (kind === "ratings" ? map !== undefined && postedRatingOf(map, (JSON.parse(key) as [string, string, SourceId])[2]) !== undefined : onTarget.has(key)));
    return done.length < keys.length ? [{ many, text: `${done.length} of ${plural(keys.length, one, many)}` }] : [];
  });
  // Each rating went in a file, by the choice of the person or by a refusal of SchemeServe.
  const hasPost = map !== undefined && (map.postedRatings ?? []).length > 0;
  const noRating = published && hasRatingFiles && !hasPost && plan.isUnrated ? [NO_RATING_TEXT] : [];
  if (short.length === 0) return noRating.at(0);

  const name = plan.later?.schemeName ?? plan.schemeName;
  const kinds = and(short.map(({ many }) => many));
  // The scheme step reads the scheme back, so a done step proves the disabled flag of the plan. Else it is not known.
  const schemeStep = plan.steps.find(({ kind }) => kind === "scheme");
  const schemeResult = results.find(({ n }) => n === schemeStep?.n);
  const known = !plan.later && schemeResult?.state === "done" && schemeResult.message !== STEP_TEXT.onlyOther;
  const disabled = known && plan.scheme.fields.some((field) => field.name === "disabled" && field.value === true);
  return [
    published ? PUBLISH_WARNING_TEXT.published(name) : PUBLISH_WARNING_TEXT.publishUnknown(name),
    PUBLISH_WARNING_TEXT.created(short.map(({ text }) => text).join(", ")),
    disabled ? PUBLISH_WARNING_TEXT.disabled : (known ? PUBLISH_WARNING_TEXT.enabled : PUBLISH_WARNING_TEXT.unknown)(kinds),
    disabled ? PUBLISH_WARNING_TEXT.nextDisabled : PUBLISH_WARNING_TEXT.next,
    ...noRating,
  ].join(" ");
}

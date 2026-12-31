import type { PriceCase } from "../../src/domain/build/ratings/case";
import { ratedQuestions } from "../../src/domain/build/ratings/questions";
import type { RatingSpec } from "../../src/domain/build/ratings/items";
import { reviewRating } from "../../src/domain/build/ratings/review";
import { RATING_SETTINGS } from "../../src/domain/build/ratings/settings";
import type { QuestionSet } from "../../src/domain/question-set/types";
import { DRAFT_KEY } from "../../test/rating-key";

// The prices of the draft key (T1, T2, T4, T8) from the items of a ratings run. Nobody approved the key, so this is not a score. The run
// has the question set of a build, and the key has the names of test/rating-items.ts. So each name of the key has a name of the build here.

const BUILD_NAMES: Record<string, string> = {
  MP_BuildingsCover: "Properties_BuildingsCoverYN",
  MP_ContentsCover: "Properties_ContentsCoverYN",
  MP_BuildingsSI: "Properties_BuildingsSumInsured",
  MP_ContentsSI: "Properties_ContentsSumInsured",
  MP_PropertyType: "Properties_PropertyType",
  MP_Occupancy: "Properties_OccupancyType",
  MP_Construction: "Properties_ConstructionType",
  MP_FlatRoof: "Properties_FlatRoofPercentage",
  MP_Listed: "Properties_ListedStatus",
  MP_Empty: "Properties_UnoccupiedYN",
  MP_EmptyDays: "Properties_UnoccupiedDays",
  MP_Alarm: "Properties_AlarmType",
  MP_Security: "Properties_MinimumSecurityYN",
  ClaimCount: "NumberOfClaims",
  TotalClaims: "TotalIncurredClaims",
};

// key is the total of the key. total is null when the calculator gives no price, and note then says why. The two calculations of Assist
// agree for each total.
export type KeyPrice = { ref: string; key: string; total: string | null; refers: boolean; note: string | null };

const nameIn = (set: ReadonlyMap<string, unknown>, name: string) => (set.has(name) ? name : (BUILD_NAMES[name] ?? name));

// A question that the key does not have is blank. The alarm of each key case is "Bells only", so a build that also asks if there is an
// alarm gets Yes. The claims question gets the answer that the number of claims gives.
function caseIn(set: QuestionSet, { answers, properties }: PriceCase): PriceCase {
  const questions = ratedQuestions(set);
  const columns = [...questions.values()].filter(({ table }) => table !== undefined).map(({ name }) => name);
  const own = [...questions.values()].filter(({ table }) => table === undefined).map(({ name }) => name);
  const blank = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, ""]));
  const renamed = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([name, value]) => [nameIn(questions, name), value]));
  return {
    answers: { ...blank(own), ClaimsLast5YearsYN: answers.ClaimCount === "0" ? "No" : "Yes", ...renamed(answers) },
    properties: properties.map((property) => ({ ...blank(columns), Properties_BurglarAlarmYN: "Yes", ...renamed(property) })),
  };
}

// The IPT rate of the key is the rate of the examples (review.ts).
export function keyPrices(spec: RatingSpec, set: QuestionSet): KeyPrice[] {
  const cases = DRAFT_KEY.map(({ ref, priced }) => ({ id: ref, label: ref, priced: caseIn(set, priced) }));
  const { examples } = reviewRating({ read: spec, set, edits: [], settings: RATING_SETTINGS, cases });
  return DRAFT_KEY.map(({ ref, price }, index) => {
    const { now } = examples[index]!;
    const base = { ref, key: price.total, refers: now.text?.startsWith("Refers") ?? false };
    return "amounts" in now ? { ...base, total: now.amounts.total, note: now.kind === "part" ? [now.text, ...now.reasons].join(" ") : null } : { ...base, total: null, note: [now.text, ...now.reasons].join(" ") };
  });
}

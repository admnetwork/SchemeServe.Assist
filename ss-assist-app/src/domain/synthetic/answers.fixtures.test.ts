import { describe, expect, it } from "vitest";
import { ACTURIS_FIXTURES, baseSet, loadActurisFixture } from "../../../test/acturis-units";
import { deepFreeze } from "../../../test/deep-freeze";
import { propertyOwnersSet } from "../../../test/property-owners-set";
import { validSet } from "../../../test/question-set-builder";
import { sampleReviewSet } from "../../../test/sample-review-set";
import { makeScenario } from "../../../test/synthetic";
import e1Raw from "../../../eval/e1/question-set.json";
import { buildFromUnits } from "../build/acturis-build";
import { NO_CHOICES } from "../build/choices";
import { lookupAnswers } from "../build/lookups";
import { manualRows } from "../ingest/manual-rows";
import { questionsInPlay } from "../ingest/in-play";
import type { QuoteType } from "../ingest/set-behaviour";
import { parseQuestionSet } from "../question-set/parse";
import type { QuestionSet } from "../question-set/types";
import { parseQuoteRequest, requestIssues } from "../quote/quote-request";
import { generateAnswers } from "./answers";

// The property test of the generator: many seeds on each question set fixture.

type Fixture = { name: string; set: QuestionSet; lookups: Map<string, string[]>; seeds: number };

function acturis(file: string): Fixture {
  const build = buildFromUnits({ units: loadActurisFixture(file).units, base: baseSet(), choices: NO_CHOICES });
  const lookups = new Map(build.lookups.map((lookup) => [String(lookup.sourceId), [...lookupAnswers(lookup).values()]]));
  return { name: file, set: build.set, lookups, seeds: 3 };
}

const e1 = parseQuestionSet(e1Raw);
if (!e1.ok) throw new Error("The E1 set does not parse.");

const LOOKUPS = new Map([
  ["9001", ["Residential - House", "Commercial - Shop", "Commercial - Shop with Flat Above"]],
  ["9002", ["Tenanted", "Owner occupied"]],
  ["9003", ["Bakery", "Florist"]],
]);

const FIXTURES: Fixture[] = [
  { name: "valid", set: validSet(), lookups: new Map(), seeds: 100 },
  { name: "property owners", set: propertyOwnersSet(), lookups: LOOKUPS, seeds: 100 },
  { name: "sample review", set: sampleReviewSet(), lookups: LOOKUPS, seeds: 100 },
  { name: "e1", set: e1.set, lookups: LOOKUPS, seeds: 40 },
  acturis(ACTURIS_FIXTURES.propertyOwners),
  acturis(ACTURIS_FIXTURES.commercialCombined),
];

const QUOTE_TYPES: QuoteType[] = ["FirstPremium", "Adjustment", "Renewal"];

describe.each(FIXTURES)("the answers for $name", ({ set, lookups, seeds }) => {
  deepFreeze(set);
  it.each(QUOTE_TYPES)("obey each rule for every seed, %s", { timeout: 60_000 }, (quoteType) => {
    for (let seed = 0; seed < seeds; seed += 1) {
      const scenario = makeScenario({ seed: `property-${seed}`, quoteType, schemeId: set.schemeId });
      const result = generateAnswers(set, scenario, { lookups });
      expect(generateAnswers(set, scenario, { lookups })).toEqual(result);
      expect(JSON.parse(JSON.stringify(result))).toEqual(result);
      expect(result.stable).toBe(true);

      const names = result.answers.map((answer) => answer.questionName);
      expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);

      // The manual form of the ingestion works out the missing answers on its own.
      const now = new Date("2026-12-24T00:00:00Z");
      const missing = manualRows(set, result.answers, new Map(), quoteType, { now }).map((row) => row.name);
      const named = new Set(result.unfilled.map((item) => item.name));
      expect(missing.filter((name) => !named.has(name))).toEqual([]);

      // Each answer belongs to a question in play.
      const record = Object.fromEntries(result.answers.map((answer) => [answer.questionName, answer.value]));
      const inPlay = questionsInPlay(set, record, quoteType, { now }).questions;
      const owned = (name: string) => inPlay.some((item) => name === item.name || (name.startsWith(`${item.formName}_`) && name.endsWith(item.row ?? "")));
      expect(names.filter((name) => !owned(name))).toEqual([]);

      // The answers are a quote request that the present reader accepts.
      const request = parseQuoteRequest(JSON.stringify({ SchemeId: set.schemeId, Answers: result.answers }), { schemeId: set.schemeId });
      if (!request.ok) throw new Error(JSON.stringify(request.refusal));
      expect(requestIssues(request.request, set, "new-business")).toEqual([]);

      for (const { value } of result.answers) {
        if (value.includes("@")) expect(value).toMatch(/@example\.com$/);
        if (/^\+?0[\d ]{9,}$/.test(value)) expect(value).toMatch(/^(01632 ?960\d{3}|07700 ?900\d{3})$/);
      }
    }
  });
});

it("gives other answers for another seed", () => {
  const answers = ["a", "b", "c"].map((seed) => JSON.stringify(generateAnswers(sampleReviewSet(), makeScenario({ seed }), { lookups: LOOKUPS }).answers));
  expect(new Set(answers).size).toBe(3);
});

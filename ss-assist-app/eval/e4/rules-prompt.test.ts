import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { rulesReplySchema } from "../../src/domain/build/rules/match-reply";
import { MAX_GROUP_UNITS, startMatch } from "../../src/domain/build/rules/match";
import { specUnits } from "../../src/domain/build/rules/units";
import { buildRulesFixedPart } from "../../src/worker/prompts/build-rules";
import { loadE4 } from "./build";

// The match call (slice 18 Task 6) with the specification of E4. src/ must not import from eval/, so these tests are here.

const SIZE = 4;
// A sentence end, a cell, or a quote mark ends a run of words.
const runsOf = (text: string): Set<string> => {
  const parts = text.split(/[.!?:;](?=\s|$)|["|\n]/).map((part) => part.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  return new Set(parts.flatMap((words) => words.slice(SIZE - 1).map((_, index) => words.slice(index, index + SIZE).join(" "))));
};
const wordsIn = (name: string) => runsOf(readFileSync(new URL(name, import.meta.url), "utf8"));
const SPECIFICATION = wordsIn("specification.txt");
const KEY = wordsIn("rules-key-draft.md");

it("has no words of the test specification or of the draft key in its prompt", () => {
  expect(SPECIFICATION.size).toBeGreaterThan(500);
  expect(KEY.size).toBeGreaterThan(300);
  expect([...runsOf(`${buildRulesFixedPart()}\n${JSON.stringify(rulesReplySchema(["unit-0000000a"]))}`)].filter((run) => SPECIFICATION.has(run) || KEY.has(run))).toEqual([]);
  expect(buildRulesFixedPart()).not.toMatch(/flat roof|storey|unoccup|demoli|subsidence|listed building|ireland|HMO|valuation|sprinkler/i);
});

it("puts each unit of the test specification in one group", () => {
  const { sections } = loadE4();
  const { groups } = startMatch(sections);
  const ids = groups.flatMap(({ unitIds }) => unitIds);
  expect(ids).toEqual(specUnits(sections).units.map(({ id }) => id));
  expect(new Set(ids).size).toBe(ids.length);
  expect(groups.length).toBeLessThanOrEqual(2 * Math.ceil(ids.length / MAX_GROUP_UNITS));
});

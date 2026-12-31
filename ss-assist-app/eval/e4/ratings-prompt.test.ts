import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { rateUnits } from "../../src/domain/build/ratings/units";
import { ratingsReplySchema } from "../../src/domain/build/ratings/reply";
import { specUnits } from "../../src/domain/build/rules/units";
import { buildRatingsFixedPart } from "../../src/worker/prompts/build-ratings";
import { loadE4 } from "./build";

// The call that reads the rate tables (slice 12 Task 19) with the specifications of E4. src/ must not import from eval/, so these
// tests are here. prompt-phrases.test.ts compares the prompt with the plain specification too, in each form of the request.

const SIZE = 4;
// A sentence end, a cell, or a quote mark ends a run of words.
const runsOf = (text: string): Set<string> => {
  const parts = text.split(/[.!?:;](?=\s|$)|["|\n]/).map((part) => part.toLowerCase().match(/[a-z0-9]+/g) ?? []);
  return new Set(parts.flatMap((words) => words.slice(SIZE - 1).map((_, index) => words.slice(index, index + SIZE).join(" "))));
};
const PROMPT = `${buildRatingsFixedPart()}\n${JSON.stringify(ratingsReplySchema(["unit-0000000a"]))}`;

it.each(["specification.txt", "specification-plain.txt"])("has no words of %s in its prompt", (name) => {
  const specification = runsOf(readFileSync(new URL(name, import.meta.url), "utf8"));
  expect(specification.size).toBeGreaterThan(500);
  expect([...runsOf(PROMPT)].filter((run) => specification.has(run))).toEqual([]);
});

it("names no cover, no factor, and no rate of the test specification", () => {
  expect(PROMPT).not.toMatch(/buildings|contents base|flat roof|listed|unoccup|theft|alarm|security protection|HMO|warehouse|liability|terrorism|legal expenses|loss of rent|accidental|claims history|uplift|bordereau/i);
});

// The limits and the rates of the tables 6.2 to 6.8, with the words that the specification has beside them.
it("gives no band and no percentage of the test specification as an example", () => {
  expect(PROMPT).not.toMatch(/\b(?:over|under|above|below)\s+"?(?:25|50)\b|\b50\.01\b|\bcosts (?:5|7\.5|10|15|25|50)%/i);
});

it("sends each unit of the rating guide, and has each unit of the specification one time", () => {
  const { sections } = loadE4();
  const { groups, notSent } = rateUnits(sections);
  const sent = groups.flat();
  const all = specUnits(sections).units;
  expect([...sent, ...notSent].map(({ id }) => id).sort()).toEqual(all.map(({ id }) => id).sort());
  const guide = all.filter(({ sectionTitle }) => /^6[. ]/.test(sectionTitle));
  expect(guide.length).toBeGreaterThan(60);
  const ids = new Set(sent.map(({ id }) => id));
  expect(guide.filter(({ id }) => !ids.has(id)).map(({ text }) => text)).toEqual([]);
  // The tables of the rules and the endorsements give no rate.
  expect(sent.some(({ sectionTitle }) => /^(7|8)[. ]/.test(sectionTitle))).toBe(false);
  // Each table of the guide is in one call.
  for (const title of new Set(guide.map(({ sectionTitle }) => sectionTitle))) expect(groups.filter((units) => units.some((unit) => unit.sectionTitle === title)), title).toHaveLength(1);
});

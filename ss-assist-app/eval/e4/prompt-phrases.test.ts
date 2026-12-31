import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ModelRequest } from "../../src/worker/model";
import { buildChecklistRequest } from "../../src/worker/prompts/build-checklist";
import { buildCorrectRequest } from "../../src/worker/prompts/build-correct";
import { buildOppositesRequest } from "../../src/worker/prompts/build-opposites";
import { buildPageRequest } from "../../src/worker/prompts/build-page";
import { buildPlanRequest } from "../../src/worker/prompts/build-plan";
import { buildRatingsRequest } from "../../src/worker/prompts/build-ratings";
import { buildRulesRequest } from "../../src/worker/prompts/build-rules";
import { buildSectionsRequest } from "../../src/worker/prompts/build-sections";
import { buildSuggestRequest } from "../../src/worker/prompts/build-suggest";

// No build prompt repeats the words of the plain specification of E4 (slice 11 Task 35). With the words of the test in a prompt, a good
// score would not say that the prompt works for another specification. The search compares runs of 4 words, in each form of the requests.

const SIZE = 4;
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
// A sentence end or a quote mark ends a run of words.
const runsOf = (text: string): Set<string> => {
  const parts = text.replace(/\\n/g, "\n").split(/[.!?:;](?=\s|$)|\n\s*\n|["“”|{}[\]]/).map((part) => part.toLowerCase().match(/[a-z0-9]+(?:['’][a-z]+)?/g) ?? []);
  return new Set(parts.flatMap((words) => words.slice(SIZE - 1).map((_, index) => words.slice(index, index + SIZE).join(" "))));
};
const SPECIFICATION = runsOf(read("specification-plain.txt"));

// Ordinary phrases, each with the reason.
const ALLOWED: Readonly<Record<string, string>> = {
  "a yes or no": "It names a type of answer.",
  "for a mid term": "It names a type of quote in SchemeServe.",
  "a mid term adjustment": "It names a type of quote in SchemeServe.",
  "it then shows the": "A SchemeServe rule says what a control shows.",
  "a referral or a": "It names two kinds of rule.",
  "referral or a decline": "It names two kinds of rule.",
  "one of the two": "It counts, and it names nothing of the specification.",
};

const section = { title: "Boats", text: "Colour" };
const general = ["Mast"];
const changes = ["Mast"];
const references = [{ title: "Mast", text: "Mast" }];
const index = { pages: [{ id: "Page1", title: "Boats", questions: ["Colour"] }], otherNames: ["Mast"] };
const page = { pageTitle: "Boats", pageId: "Page1", section, index };
const fix = { ...page, faults: [{ id: "a", question: null, text: "Mast" }], questions: [], controls: [] };
const PROMPTS: [string, ModelRequest[]][] = [
  ["build-sections", [buildSectionsRequest({ text: "Mast" }), buildSectionsRequest({ text: "Mast", part: { n: 1, of: 2 } })]],
  ["build-plan", [buildPlanRequest({ sections: [{ id: "section-1", title: "Boats" }], pageTitles: [] }), buildPlanRequest({ sections: [{ id: "section-1", title: "Boats", questions: [{ text: "Colour", onlyWhen: "Mast" }] }, { id: "section-2", title: "Mast", asks: true }], pageTitles: ["Mast"], general })]],
  ["build-page", [buildPageRequest(page), buildPageRequest({ ...page, pageId: null, others: [{ id: "section-2", title: "Mast" }], general, changes, references, divided: true })]],
  ["build-checklist", [buildChecklistRequest({ section, known: [] }), buildChecklistRequest({ section, known: ["Mast"], general, changes })]],
  ["build-correct", [buildCorrectRequest(fix), buildCorrectRequest({ ...fix, pageId: null, asked: [{ name: "Colour", text: "Colour" }], general, changes, references, divided: true })]],
  ["build-suggest", [buildSuggestRequest({ sections: [{ ...section, above: [] }], otherSections: ["Mast"], pages: index.pages.map(({ id, title }) => ({ id, title, questions: [] })) }), buildSuggestRequest({ sections: [{ ...section, above: ["Mast"] }], otherSections: [], pages: [], changes, facts: [{ rule: "Colour", fact: "Mast" }] })]],
  ["build-ratings", [buildRatingsRequest({ units: [{ id: "unit-0000000a", sectionTitle: "Boats", above: [], before: "", header: [], text: "Mast" }], pages: [], shownWhen: [], earlier: { covers: [], done: ["Mast"], wrong: [] } })]],
  ["build-opposites", [buildOppositesRequest({ rules: [{ id: "rule-1", action: "refer", sections: ["Boats"], quotes: ["Mast"] }], sections: [{ id: "section-1", title: "Boats", text: "Mast" }] })]],
  ["build-rules", [buildRulesRequest({ units: [{ id: "unit-0000000a", sectionTitle: "Boats", above: [], before: "", header: [], text: "Mast" }], pages: [], shownWhen: [] })]],
];
const sharedBy = (requests: readonly ModelRequest[]) => [...new Set(requests.flatMap(({ messages, output }) => [...messages.map(({ content }) => String(content)), JSON.stringify(output)]).flatMap((text) => [...runsOf(text)]))].filter((run) => SPECIFICATION.has(run));

describe("the words of the plain specification", () => {
  it.each(PROMPTS)("are not in the prompt of %s", (_task, requests) => {
    expect(sharedBy(requests).filter((run) => !(run in ALLOWED))).toEqual([]);
  });

  it("are found by the search, and each allowed phrase is necessary", () => {
    expect(runsOf("Those can be calculated or entered.")).toContain("be calculated or entered");
    expect(SPECIFICATION).toContain("be calculated or entered");
    const all = PROMPTS.flatMap(([, requests]) => sharedBy(requests));
    expect(Object.keys(ALLOWED).filter((run) => !all.includes(run))).toEqual([]);
  });
});

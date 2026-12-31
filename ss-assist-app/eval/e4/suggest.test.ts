import { describe, expect, it } from "vitest";
import { SUGGEST_REPLY_SCHEMA, checkSuggestions, type SuggestedQuestion } from "../../src/domain/build/spec-suggest";
import { coverRowOf } from "../../src/domain/build/spec-cover-places";
import { referencesOf } from "../../src/domain/build/spec-references";
import { MISSING_QUESTIONS, SUPPORTED_QUESTIONS } from "./answer-key";
import { loadE4 } from "./build";
import { perfectBuild } from "./perfect-build";
import { scoreSuggestions, suggestionsText } from "./suggest";
import { e4InputHash, e4PromptHash, e4SuggestInputHash, e4SuggestPromptHash, e4SuggestWorkerHash } from "../prompt";
import { SUGGESTED } from "./suggested-reply";

// The score of the suggestions against the six cases of the answer key (slice 11 Task 34). No model call.

const { sections } = loadE4();
const SET = perfectBuild();
const score = (suggestions: SuggestedQuestion[], set = SET) => scoreSuggestions(checkSuggestions({ suggestions, notes: [] }, set, sections), set);

describe("scoreSuggestions", () => {
  it("finds all six cases in one good reply, and code keeps each suggestion", () => {
    const { found, missed, inBuild, others, dropped } = score(SUGGESTED);
    expect(dropped).toEqual([]);
    expect(found.map(({ about }) => about)).toEqual(MISSING_QUESTIONS.map(({ about }) => about));
    expect({ missed, inBuild }).toEqual({ missed: [], inBuild: [] });
    expect(others.map(({ text }) => text)).toEqual(["In which country is the property?"]);
  });

  it("names each missed case and each other suggestion", () => {
    const other: SuggestedQuestion = { ...SUGGESTED[1]!, question: "Does the proposer have a pet?" };
    const result = score([SUGGESTED[1]!, other]);
    expect(result.found).toHaveLength(1);
    expect(result.missed).toHaveLength(5);
    expect(result.others.map(({ text }) => text)).toEqual([other.question]);
    const text = suggestionsText({ state: "ok", durationMs: 90_000, promptTokens: 1, completionTokens: 2, callsMs: 0, parts: [], calls: [], score: result }).join("\n");
    expect(text).toContain("found 1 of 6");
    expect(text).toContain("1.5 minutes");
    for (const about of [result.missed[0]!, other.question, result.found[0]!.about]) expect(text).toContain(about);
  });

  it("does not match a case with the words of the rule only", () => {
    expect(score([{ ...SUGGESTED[3]!, question: "Any other fact about the site?" }]).found).toEqual([]);
  });

  it("gives a missed case that the build itself asks apart", () => {
    const set = structuredClone(SET);
    set.questionPages[0]!.questions[0]!.text = "How many employees does the insured have?";
    expect(score([], set).inBuild).toEqual([SUPPORTED_QUESTIONS[1]!.about]);
    const text = suggestionsText({ state: "ok", durationMs: 0, promptTokens: 1, completionTokens: 2, callsMs: 0, parts: [], calls: [], score: score([], set) }).join("\n");
    expect(text).toContain("found 0 of 6 cases. The build asks 1 of the other cases already.");
    expect(score([], set).missed).toHaveLength(5);
  });
});

describe("the country of the property", () => {
  // The postcode gives it, so Assist need not suggest it. A build that asks it still has no invented question.
  it("is not a missed case, and stays a question that the specification supports", () => {
    expect(score([]).missed).toEqual(MISSING_QUESTIONS.map(({ about }) => about));
    expect(SUPPORTED_QUESTIONS.filter((one) => !MISSING_QUESTIONS.includes(one)).map(({ about }) => about)).toEqual(["The country of the property"]);
  });
});

describe("suggestionsText", () => {
  it("gives the whole rule of a suggestion", () => {
    const text = suggestionsText({ state: "ok", durationMs: 0, promptTokens: 0, completionTokens: 0, callsMs: 0, parts: [], calls: [], score: score([SUGGESTED[3]!]) }).join("\n");
    expect(text).toContain("| Rule ref | Decline trigger | Decline reason |");
    expect(text).toContain("| DCL5 | Property is awaiting demolition | Outside scheme appetite |");
  });

  it("gives the words of the model for a quote that is not in the specification, and each rule of a suggestion", () => {
    const [first, second] = [SUGGESTED[1]!, SUGGESTED[2]!];
    const text = suggestionsText({ state: "ok", durationMs: 0, promptTokens: 0, completionTokens: 0, callsMs: 0, parts: [], calls: [], score: score([{ ...first, quotes: ["Refer each zebra"] }, { ...second, quotes: [...second.quotes, ...first.quotes, "Decline each zebra"] }]) }).join("\n");
    expect(text).toContain('quote. Not in the specification: "Refer each zebra"');
    // Each rule of a suggestion, and the words that code did not use.
    expect(text).toMatch(/Only available where the insured has employees[\s\S]*Property is in Northern Ireland without/);
    expect(text).toContain('Not used: "Decline each zebra"');
  });
});

describe("the hashes", () => {
  it("changes the prompt hash of the build only on purpose, so the saved runs stay comparable", async () => {
    // Changed on 2026-12-27 from 23ce64c3. The rule for the text of a question keeps a row that is not a full sentence.
    // Changed on 2026-12-27 from 794588f4. The strict schema of the section call always has "needs", and its rule asks for an empty list.
    // Changed on 2026-12-26 from fef42876. The rule about conditions now says to give two conditions when an answer of either of two questions
    // shows a question. A run from before it stays comparable, apart from that rule.
    expect(await e4PromptHash()).toBe("a2690e5fe537c6f965a779c837b724d7482771842ef2ce9792c669e45e910b64");
    // This hash includes the prompts. It was 38a471db.
    expect(await e4InputHash(loadE4())).toBe("0bb04bf400e704e66612a0c51528eefc32ef3cb122bacbfbf7af1d9964b90092");
    // No section of this specification names another one by number, and no table gives the place of the cover of a section. So its hash has no part
    // for these texts (spec-references.ts and spec-cover-places.ts).
    expect(loadE4().sections.filter((one) => referencesOf(loadE4().sections, one).references !== undefined || coverRowOf(loadE4().sections, one).general !== undefined)).toEqual([]);
    // Real calls measure this prompt.
    // Changed on 2026-12-31 from b192bea9. A suggestion has the words of each rule that needs it, and a related answer is not sufficient.
    // Changed on 2026-12-31 from afd9efcd. The call after the reading of the rules gives the facts that no question gives.
    // Changed on 2026-12-31 from bf8f6284. A rule cannot add two amounts, so their total needs a question.
    // Changed on 2026-12-31 from 97fe15e2, as an experiment. A question of the set that gives a fact only in part goes in "given".
    expect(await e4SuggestPromptHash()).toBe("ffe432d55a1b85614cb0bd1b82cef4bf31bba1879cc7256dfe08aa87c3be7738");
    expect(await e4SuggestPromptHash()).not.toBe(await e4PromptHash());
    // The lines of a specification with later sentences have a hash of their own, so the other saved lines stay comparable.
    const input = { sections: [], pages: [] };
    expect(await e4SuggestInputHash({ ...input, changes: [] })).toBe(await e4SuggestInputHash(input));
    expect(await e4SuggestInputHash({ ...input, changes: ["A."] })).not.toBe(await e4SuggestInputHash(input));
    expect(await e4SuggestWorkerHash()).not.toBe(await e4SuggestPromptHash());
    expect(SUGGEST_REPLY_SCHEMA).toHaveProperty("properties.suggestions");
  });
});

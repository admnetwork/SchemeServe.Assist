import { describe, expect, it } from "vitest";
import { SUGGEST_REPLY_SCHEMA, checkSuggestions, type SuggestedQuestion } from "../../src/domain/build/spec-suggest";
import { MISSING_QUESTIONS, SUPPORTED_QUESTIONS } from "./answer-key";
import { loadE4 } from "./build";
import { perfectBuild } from "./perfect-build";
import { scoreSuggestions, suggestionsText } from "./suggest";
import { e4InputHash, e4PromptHash, e4SuggestPromptHash } from "../prompt";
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

  it("gives the words of the model for a quote that is not in the specification, and the question that is the same", () => {
    const [first, second] = [SUGGESTED[1]!, SUGGESTED[2]!];
    const text = suggestionsText({ state: "ok", durationMs: 0, promptTokens: 0, completionTokens: 0, callsMs: 0, parts: [], calls: [], score: score([{ ...first, quote: "Refer each zebra" }, second, second]) }).join("\n");
    expect(text).toContain('quote. Not in the specification: "Refer each zebra"');
    expect(text).toContain(`repeated: "${second.question}"`);
  });
});

describe("the hashes", () => {
  it("changes the prompt hash of the build only on purpose, so the saved runs stay comparable", async () => {
    // Changed on 2026-12-26 from ce991b19. The rule about conditions now says that a question outside a MultiPage can depend on a column
    // of it. New runs measure the specification with tables again, also for the effort, so the change is accepted.
    expect(await e4PromptHash()).toBe("fef4287686d756513808577c5620c45eee8c7bedb827efd1995df31b13996288");
    // This hash includes the prompts. It was fe7c5de1.
    expect(await e4InputHash(loadE4())).toBe("6ae2c67c9a6322b81878f3a8e219ee15e793ae54b925e767bd0c3df45b28b808");
    // Real calls measure this prompt.
    expect(await e4SuggestPromptHash()).toBe("b192bea9f859404c79392b9f01770e73c4b0967e6eba6b1763a866caf711f536");
    expect(await e4SuggestPromptHash()).not.toBe(await e4PromptHash());
    expect(SUGGEST_REPLY_SCHEMA).toHaveProperty("properties.suggestions");
  });
});

import { describe, expect, it } from "vitest";
import { SUGGEST_REPLY_SCHEMA, checkSuggestions, type SuggestedQuestion } from "../../src/domain/build/spec-suggest";
import { SUPPORTED_QUESTIONS } from "./answer-key";
import { loadE4 } from "./build";
import { perfectBuild } from "./perfect-build";
import { scoreSuggestions, suggestionsText } from "./suggest";
import { e4PromptHash, e4SuggestPromptHash } from "../prompt";
import { SUGGESTED } from "./suggested-reply";

// The score of the suggestions against the seven cases of the answer key (slice 11 Task 34). No model call.

const { sections } = loadE4();
const SET = perfectBuild();
const score = (suggestions: SuggestedQuestion[], set = SET) => scoreSuggestions(checkSuggestions({ suggestions, notes: [] }, set, sections), set);

describe("scoreSuggestions", () => {
  it("finds all seven cases in one good reply, and code keeps each suggestion", () => {
    const { found, missed, inBuild, others, dropped } = score(SUGGESTED);
    expect(dropped).toEqual([]);
    expect(found.map(({ about }) => about)).toEqual(SUPPORTED_QUESTIONS.map(({ about }) => about));
    expect({ missed, inBuild, others }).toEqual({ missed: [], inBuild: [], others: [] });
  });

  it("names each missed case and each other suggestion", () => {
    const other: SuggestedQuestion = { ...SUGGESTED[1]!, question: "Does the proposer have a pet?" };
    const result = score([SUGGESTED[1]!, other]);
    expect(result.found).toHaveLength(1);
    expect(result.missed).toHaveLength(6);
    expect(result.others.map(({ text }) => text)).toEqual([other.question]);
    const text = suggestionsText({ state: "ok", durationMs: 90_000, promptTokens: 1, completionTokens: 2, score: result }).join("\n");
    expect(text).toContain("found 1 of 7");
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
    expect(score([], set).missed).toHaveLength(6);
  });
});

describe("the hashes", () => {
  it("keeps the prompt hash of the build, so the saved runs stay comparable", async () => {
    expect(await e4PromptHash()).toBe("93dafee6cfd9e25623666d23051a35524357156971efc5fecec9c302e25d11a4");
    expect(await e4SuggestPromptHash()).toMatch(/^[0-9a-f]{64}$/);
    expect(await e4SuggestPromptHash()).not.toBe(await e4PromptHash());
    expect(SUGGEST_REPLY_SCHEMA).toHaveProperty("properties.suggestions");
  });
});

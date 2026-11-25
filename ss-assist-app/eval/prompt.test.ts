import { describe, expect, it } from "vitest";
import { ONE_CHANGE_SCHEMA } from "../src/domain/change/one-change-schema";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import setJson from "./e1/question-set.json";
import { e1Context, e1Messages, e1PromptHash, fixedPart } from "./prompt";

function e1Set(): QuestionSet {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const set = e1Set();

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("e1Context", () => {
  it("holds each page with its id and title, and each question with only the five curated fields", () => {
    const context = e1Context(set);
    expect(context.map((page) => page.id)).toEqual(set.questionPages.map((page) => page.questionPageId));
    expect(context[0]?.title).toBe(set.questionPages[0]?.pageTitle);
    for (const page of context) {
      expect(Object.keys(page).sort()).toEqual(["id", "questions", "title"]);
      for (const question of page.questions) {
        expect(Object.keys(question).every((key) => ["formName", "controlType", "text", "required", "options"].includes(key))).toBe(true);
        for (const option of question.options ?? []) expect(Object.keys(option).sort()).toEqual(["key", "value"]);
      }
    }
    const count = context.reduce((total, page) => total + page.questions.length, 0);
    expect(count).toBe(set.questionPages.reduce((total, page) => total + page.questions.length, 0));
  });

  it("leaves out help text and every other field of the set", () => {
    const text = JSON.stringify(e1Context(set));
    for (const key of ["helpText", "group", "showOnMtaQuote", "cancellationCalculation", "columns", "schemeId", "riskGroups"]) {
      expect(text).not.toContain(`"${key}"`);
    }
  });
});

describe("e1Messages", () => {
  it("puts the fixed part first as the system message, then the context and the request", () => {
    const messages = e1Messages(set, "Make the business name optional.");
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: fixedPart() });
    expect(messages[1]?.role).toBe("user");
    const user = messages[1]?.content ?? "";
    expect(user.indexOf(JSON.stringify(e1Context(set)))).toBeGreaterThanOrEqual(0);
    expect(user.endsWith("Make the business name optional.")).toBe(true);
    expect(user.indexOf(JSON.stringify(e1Context(set)))).toBeLessThan(user.indexOf("Make the business name optional."));
  });

  it("keeps the same prefix for each request, so cached input applies", () => {
    const one = e1Messages(set, "Request one.");
    const two = e1Messages(set, "Request two.");
    expect(one[0]).toEqual(two[0]);
    const prefix = (content: string | undefined) => (content ?? "").slice(0, (content ?? "").lastIndexOf("Request"));
    expect(prefix(one[1]?.content)).toBe(prefix(two[1]?.content));
  });

  it("states the task, the schema, and the rules in the fixed part", () => {
    const fixed = fixedPart();
    expect(fixed).toContain(JSON.stringify(ONE_CHANGE_SCHEMA));
    expect(fixed).toMatch(/exactly one change/i);
    expect(fixed).toMatch(/duplicate/);
    expect(fixed).toMatch(/PascalCase/);
    expect(fixed).toMatch(/white ?space/i);
  });
});

describe("e1PromptHash", () => {
  it("is the SHA-256 of the fixed part and the context, as hex", async () => {
    const hash = await e1PromptHash(set);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await sha256(`${fixedPart()}\n${JSON.stringify(e1Context(set))}`));
    expect(await e1PromptHash(set)).toBe(hash);
  });
});

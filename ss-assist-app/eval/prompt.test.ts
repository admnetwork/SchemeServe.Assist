import { describe, expect, it } from "vitest";
import { shortlistLookups, type DataLookup } from "../src/domain/change/lookups";
import { ONE_CHANGE_SCHEMA } from "../src/domain/change/one-change-schema";
import { OPS, QUOTE_TYPE_FLAGS } from "../src/domain/change/one-change";
import { parseQuestionSet } from "../src/domain/question-set/parse";
import type { QuestionSet } from "../src/domain/question-set/types";
import lookupsJson from "./e1/lookups.json";
import setJson from "./e1/question-set.json";
import { e1Context, e1Messages, e1PromptHash, fixedPart, lookupContext } from "./prompt";

function e1Set(): QuestionSet {
  const parsed = parseQuestionSet(setJson);
  if (!parsed.ok) throw new Error("The E1 question set does not parse.");
  return parsed.set;
}

const set = e1Set();
const lookups = lookupsJson as DataLookup[];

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
    const messages = e1Messages(set, lookups, "Make the business name optional.");
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: fixedPart() });
    expect(messages[1]?.role).toBe("user");
    const user = messages[1]?.content ?? "";
    expect(user.indexOf(JSON.stringify(e1Context(set)))).toBeGreaterThanOrEqual(0);
    expect(user.endsWith("Make the business name optional.")).toBe(true);
    expect(user.indexOf(JSON.stringify(e1Context(set)))).toBeLessThan(user.indexOf("Make the business name optional."));
  });

  it("sends the shortlist of the request after the set and before the request, with each id as text and each name", () => {
    const request = "Point the trade code question at the Trade Codes 2024 lookup.";
    const user = e1Messages(set, lookups, request)[1]?.content ?? "";
    const shortlist = shortlistLookups(lookups, request).lookups;
    expect(shortlist.length).toBeGreaterThan(1);
    expect(lookupContext(shortlist)).toEqual(shortlist.map((lookup) => ({ id: String(lookup.dataLookupId), name: lookup.displayName })));
    const sent = JSON.stringify(lookupContext(shortlist));
    expect(user.indexOf(sent)).toBeGreaterThan(user.indexOf(JSON.stringify(e1Context(set))));
    expect(user.indexOf(sent)).toBeLessThan(user.indexOf(request));
    // A lookup that is not on the shortlist does not go to the model.
    const other = lookups.find((lookup) => !shortlist.includes(lookup));
    expect(other).toBeDefined();
    expect(user).not.toContain(other?.displayName ?? "");
  });

  it("sends an empty list when no lookup shares a word with the request", () => {
    const request = "Change the text of YearBuilt.";
    expect(shortlistLookups(lookups, request).sent).toBe(0);
    expect(e1Messages(set, lookups, request)[1]?.content).toContain("\n[]\n");
  });

  it("keeps the same prefix for each request, so cached input applies", () => {
    const one = e1Messages(set, lookups, "Request one.");
    const two = e1Messages(set, lookups, "Request two.");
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

  it("describes each op, the info text, the quote-type flags, and the lookups in the rules", () => {
    const rules = fixedPart().slice(fixedPart().indexOf("Rules:"));
    for (const op of OPS) expect(rules, op).toContain(`"${op}"`);
    for (const word of ["infoText", "helpText", "fileLookup", "FileLookup", "DataLookupCascade", "TextValidationFromLookup", ...QUOTE_TYPE_FLAGS]) {
      expect(rules, word).toContain(word);
    }
    expect(rules).toMatch(/never invent a lookup id/i);
  });
});

describe("e1PromptHash", () => {
  it("is the SHA-256 of the fixed part and the context, as hex", async () => {
    const hash = await e1PromptHash(set, lookups);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(await sha256(`${fixedPart()}\n${JSON.stringify(e1Context(set))}\n${JSON.stringify(lookupContext(lookups))}`));
    expect(await e1PromptHash(set, lookups)).toBe(hash);
  });

  it("is the hash of the accepted E1 run, so that the shared fixed part still matches the measured prompt", async () => {
    // docs/specs/doing/slice-2-scheme-edit-plan.md, Task 3. The act route sends the same fixed part. A change to the
    // fixed part, the schema, the E1 set, or the E1 lookups changes this hash, and E1 must then run again.
    expect(await e1PromptHash(set, lookups)).toBe("8260fdd4e159144a971a0a21f3751322e19ebf4ac115ee7cffa49f5779536376");
  });

  it("changes when the loaded lookups change, because the shortlists then change", async () => {
    expect(await e1PromptHash(set, lookups.slice(1))).not.toBe(await e1PromptHash(set, lookups));
  });
});

import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import { CHANGES_SCHEMA } from "../../domain/change/one-change-schema";
import { OPS, QUOTE_TYPE_FLAGS } from "../../domain/change/one-change";
import { ONE_CHANGE_OUTPUT_NAME, oneChangeFixedPart, oneChangeMessages } from "./one-change";

// The prompt of the scheme-edit task. E1 sends the same messages (eval/prompt.ts), and eval/prompt.test.ts checks the
// prompt hash of the E1 run (docs/model-results.md, "Choices").

const LOOKUPS = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
];

describe("oneChangeFixedPart", () => {
  it("names the output one_change, as the E1 runs did", () => {
    expect(ONE_CHANGE_OUTPUT_NAME).toBe("one_change");
  });

  it("states the task, the schema, each op, and the rules", () => {
    const fixed = oneChangeFixedPart();
    expect(fixed).toContain(JSON.stringify(CHANGES_SCHEMA));
    const rules = fixed.slice(fixed.indexOf("Rules:"));
    for (const op of OPS) expect(rules, op).toContain(`"${op}"`);
    for (const flag of QUOTE_TYPE_FLAGS) expect(rules, flag).toContain(flag);
  });
});

// Plan: docs/specs/doing/slice-2-scheme-edit-plan.md, Task 23.
describe("the rules for changes in order", () => {
  const rules = () => oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));

  it("asks for one change as the normal case, and for more than one only when the request asks for more than one", () => {
    expect(rules()).toMatch(/the list usually holds one change/i);
    expect(rules()).toMatch(/more than one change only when the request asks for more than one/i);
    expect(oneChangeFixedPart()).not.toMatch(/exactly one change/i);
  });

  it("asks for the changes in the order that they must apply, and lets a later change name what an earlier change adds", () => {
    expect(rules()).toMatch(/in the order that they must apply/i);
    expect(rules()).toMatch(/a later change can name a page or a question that an earlier change in the list adds/i);
  });

  it("keeps one op for each change", () => {
    expect(rules()).toMatch(/each change has one op/i);
  });
});

// Nic's decision of 2026-11-26, after the E1 run of Task 23.
describe("the rule for required on a new question", () => {
  it("makes a new question not required unless the request says that it must be answered", () => {
    const rules = oneChangeFixedPart().slice(oneChangeFixedPart().indexOf("Rules:"));
    expect(rules).toMatch(/a new question is not required/i);
    expect(rules).toMatch(/unless the request says that the question must be answered/i);
  });

  it("numbers the rules from 1 with no gap", () => {
    const numbers = [...oneChangeFixedPart().matchAll(/^(\d+)\. /gm)].map((match) => Number(match[1]));
    expect(numbers).toEqual(numbers.map((_n, index) => index + 1));
  });
});

describe("oneChangeMessages", () => {
  it("puts the fixed part first as the system message, then the set, the shortlist, and the request", () => {
    const request = "Add a vehicle make question after ShopName.";
    const context = curatedContext(validSet(), LOOKUPS, request);
    const messages = oneChangeMessages(context.pages, context.lookups.shortlist, request);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toEqual({ role: "system", content: oneChangeFixedPart() });
    expect(messages[1]).toEqual({
      role: "user",
      content:
        `The question set:\n${JSON.stringify(context.pages)}\n\n` +
        `The data lookups whose names share a word with the request:\n${JSON.stringify([{ id: "41", name: "Vehicle Makes" }])}\n\n` +
        `The request:\n${request}`,
    });
  });

  it("does not send the lookup counts to the model", () => {
    const context = curatedContext(validSet(), LOOKUPS, "Add a vehicle make question.");
    const user = oneChangeMessages(context.pages, context.lookups.shortlist, "Add a vehicle make question.")[1]?.content ?? "";
    expect(user).not.toContain('"sent"');
    expect(user).not.toContain('"total"');
  });

  it("keeps the same prefix for each request on one set, so cached input applies", () => {
    const pages = curatedContext(validSet(), [], "x").pages;
    const one = oneChangeMessages(pages, [], "Request one.");
    const two = oneChangeMessages(pages, [], "Request two.");
    expect(one[0]).toEqual(two[0]);
    const prefix = (content: string | undefined) => (content ?? "").slice(0, (content ?? "").lastIndexOf("Request"));
    expect(prefix(one[1]?.content)).toBe(prefix(two[1]?.content));
  });
});

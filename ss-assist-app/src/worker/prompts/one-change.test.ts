import { describe, expect, it } from "vitest";
import { validSet } from "../../../test/question-set-builder";
import { curatedContext } from "../../domain/change/context";
import { ONE_CHANGE_SCHEMA } from "../../domain/change/one-change-schema";
import { OPS, QUOTE_TYPE_FLAGS } from "../../domain/change/one-change";
import { fixedPart as e1FixedPart, E1_OUTPUT_NAME } from "../../../eval/prompt";
import { ONE_CHANGE_OUTPUT_NAME, oneChangeFixedPart, oneChangeMessages } from "./one-change";

// The production prompt of the scheme-edit task. It shares its fixed part with the E1 prompt, so that the act route
// and E1 send the same task (docs/model-results.md, "Choices").

const LOOKUPS = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
];

describe("oneChangeFixedPart", () => {
  it("is the fixed part of the E1 prompt, and the output name is the E1 name", () => {
    expect(oneChangeFixedPart()).toBe(e1FixedPart());
    expect(ONE_CHANGE_OUTPUT_NAME).toBe(E1_OUTPUT_NAME);
  });

  it("states the task, the schema, each op, and the rules", () => {
    const fixed = oneChangeFixedPart();
    expect(fixed).toContain(JSON.stringify(ONE_CHANGE_SCHEMA));
    const rules = fixed.slice(fixed.indexOf("Rules:"));
    for (const op of OPS) expect(rules, op).toContain(`"${op}"`);
    for (const flag of QUOTE_TYPE_FLAGS) expect(rules, flag).toContain(flag);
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

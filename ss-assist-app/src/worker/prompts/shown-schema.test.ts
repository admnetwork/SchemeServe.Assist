import { describe, expect, it } from "vitest";
import { CASE_REQUEST_SCHEMA } from "../../domain/case/case-request-schema";
import { CHANGES_SCHEMA } from "../../domain/change/one-change-schema";
import { EXTRACTION_SCHEMA, unitSchema } from "../../domain/ingest/mapping-schema";
import { VIEW_REQUEST_SCHEMA } from "../../domain/rules/view-request-schema";
import type { ModelRequest } from "../model";
import { buildChecklistRequest } from "./build-checklist";
import { buildCorrectRequest } from "./build-correct";
import { buildPageRequest } from "./build-page";
import { buildPlanRequest } from "./build-plan";
import { buildRatingsRequest } from "./build-ratings";
import { buildOppositesRequest } from "./build-opposites";
import { buildRulesRequest } from "./build-rules";
import { buildSectionsRequest } from "./build-sections";
import { buildSuggestRequest } from "./build-suggest";
import { caseRequestFixedPart } from "./case-request";
import { extractFactsFixedPart } from "./extract-facts";
import { findPersonalRequest } from "./find-personal";
import { mapSubmissionFixedPart } from "./map-submission";
import { oneChangeFixedPart } from "./one-change";
import { rulesRequestFixedPart } from "./rules-request";
import { schemeSummaryRequest } from "./scheme-summary";
import { writeSubmissionRequest } from "./write-submission";

// The schema that a prompt shows, and the strict schema of the same call. The model writes the fields that the prompt shows. When the strict schema
// does not permit the next field, the model cannot go on and cannot stop, and it can repeat its last text without an end. So the fields must be the
// same at each level. Only the values of an enum can differ, and the strict schema can leave out a variant of anyOf.

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

function differences(shown: unknown, sent: unknown, path = "$"): string[] {
  if (!isObject(shown) || !isObject(sent)) return shown === sent ? [] : [`${path}: not the same`];
  if (Array.isArray(sent.anyOf) || Array.isArray(shown.anyOf)) {
    const variants = (Array.isArray(shown.anyOf) ? shown.anyOf : []) as unknown[];
    return ((sent.anyOf ?? []) as unknown[]).flatMap((one, index) => {
      const found = variants.map((variant) => differences(variant, one, `${path}|${index}`));
      return found.some((list) => list.length === 0) ? [] : [`${path}: variant ${index + 1} is not in the prompt`];
    });
  }
  const [a, b] = [isObject(shown.properties) ? Object.keys(shown.properties) : [], isObject(sent.properties) ? Object.keys(sent.properties) : []];
  return [
    ...(JSON.stringify(shown.type) === JSON.stringify(sent.type) ? [] : [`${path}: the type`]),
    ...a.filter((key) => !b.includes(key)).map((key) => `${path}.${key}: only in the prompt`),
    ...b.filter((key) => !a.includes(key)).map((key) => `${path}.${key}: only in the strict schema`),
    ...(a.filter((key) => b.includes(key)).join() === b.filter((key) => a.includes(key)).join() ? [] : [`${path}: the order of the fields`]),
    ...(JSON.stringify([...((shown.required ?? []) as string[])].filter((key) => b.includes(key))) === JSON.stringify([...((sent.required ?? []) as string[])].filter((key) => a.includes(key))) ? [] : [`${path}: the required fields`]),
    ...a.filter((key) => b.includes(key)).flatMap((key) => differences((shown.properties as Json)[key], (sent.properties as Json)[key], `${path}.${key}`)),
    ...(shown.items === undefined && sent.items === undefined ? [] : differences(shown.items, sent.items, `${path}[]`)),
  ];
}

function shownIn(prompt: string): unknown {
  const parts = prompt.split("\n\n");
  const at = parts.findIndex((part) => part.startsWith("The JSON schema of"));
  expect(at).toBeGreaterThan(-1);
  return JSON.parse(parts[at + 1]!);
}
function ofRequest({ messages, output }: ModelRequest): string[] {
  if (output === undefined || !("schema" in output)) throw new Error("The call has no schema.");
  return differences(shownIn(messages[0]!.content as string), output.schema);
}

const section = { title: "Engines", text: "Each boat has an engine.\n" };
const index = { pages: [], otherNames: [] };
const others = [{ id: "section-2", title: "Boats" }];
const page = { pageTitle: "Boats", section, index };
const correct = { pageTitle: "Boats", section, index, faults: [], questions: [], controls: [] };

describe("the schema in the prompt and the strict schema of the call", () => {
  it.each([
    ["the first section of a page", { ...page, pageId: null, others }],
    ["a page that exists", { ...page, pageId: "PageBoats", others }],
    ["a call with no unseen section, such as a second call", { ...page, pageId: "PageBoats" }],
    ["a call with an empty list of unseen sections", { ...page, pageId: null, others: [] }],
  ])("has the same fields for build-page: %s", (_name, input) => {
    expect(ofRequest(buildPageRequest(input))).toEqual([]);
  });

  it.each([
    ["build-plan", buildPlanRequest({ sections: [{ id: "section-1", title: "Boats" }], pageTitles: [] })],
    ["build-plan with questions", buildPlanRequest({ sections: [{ id: "section-1", title: "Boats", questions: [{ text: "Name" }] }], pageTitles: [] })],
    ["build-sections", buildSectionsRequest({ text: "Each boat has an engine.\n" })],
    ["build-checklist", buildChecklistRequest({ section, known: [] })],
    ["build-checklist with later sentences", buildChecklistRequest({ section, known: [], changes: ["The engine is optional."] })],
    ["build-suggest", buildSuggestRequest({ section, set: [] } as unknown as Parameters<typeof buildSuggestRequest>[0])],
    ["build-rules", buildRulesRequest({ units: [{ id: "unit-0000000a", sectionTitle: "Engines", above: [], before: "", header: [], text: "Decline a boat with no engine." }], pages: [], shownWhen: [] })],
    ["build-ratings", buildRatingsRequest({ units: [{ id: "unit-0000000a", sectionTitle: "Hull prices", above: [], before: "", header: [], text: "The fee is £12." }], pages: [], shownWhen: [] })],
    ["build-opposites", buildOppositesRequest({ rules: [{ id: "rule-1", action: "decline", sections: ["Engines"], quotes: ["Decline a boat with no engine."] }], sections: [section].map((one) => ({ id: "section-1", ...one })) })],
    ["find-personal", findPersonalRequest("The boat is blue.")],
    ["scheme-summary", schemeSummaryRequest({ items: [{ id: "F1", kind: "scheme", text: "Scheme: Boats" }] })],
    ["write-submission", writeSubmissionRequest({ style: "tidy", section: "Boats", items: [], again: null })],
    ["build-correct", buildCorrectRequest({ ...correct, pageId: null } as unknown as Parameters<typeof buildCorrectRequest>[0])],
    ["build-correct on a page that exists", buildCorrectRequest({ ...correct, pageId: "PageBoats" } as unknown as Parameters<typeof buildCorrectRequest>[0])],
  ])("has the same fields for %s", (_name, request) => {
    expect(ofRequest(request)).toEqual([]);
  });

  it.each([
    ["one-change", oneChangeFixedPart(), CHANGES_SCHEMA],
    ["rules-request", rulesRequestFixedPart(), VIEW_REQUEST_SCHEMA],
    ["case-request", caseRequestFixedPart(), CASE_REQUEST_SCHEMA],
    ["extract-facts", extractFactsFixedPart(), EXTRACTION_SCHEMA],
    ["map-submission", mapSubmissionFixedPart(), unitSchema(["fact-1"])],
  ])("has the same fields for %s", (_name, prompt, sent) => {
    expect(differences(shownIn(prompt), sent)).toEqual([]);
  });

  // The user message names these two keys and says what each one holds, so the model knows them. No such call repeated itself. The fields are in the
  // strict schema only, so the model never wants a field that it cannot write.
  it("has two more fields for build-correct with questions from a text, and no field less", () => {
    const input = { ...correct, pageId: null, asked: [] } as unknown as Parameters<typeof buildCorrectRequest>[0];
    expect(ofRequest(buildCorrectRequest(input))).toEqual(["$.settings: only in the strict schema", "$.same: only in the strict schema"]);
    for (const key of ["settings", "same"]) expect(buildCorrectRequest(input).messages[1]!.content).toContain(`- "${key}" has `);
  });
});

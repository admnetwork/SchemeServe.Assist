import { describe, expect, it } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import type { SpecSection } from "../../domain/build/spec-sections";
import { CALL_TEXT, planCall } from "./spec-calls";

// The advice after a 400 of the plan call (slice 11 Task 22). It shows only when a title is over the limit of the route.

const MESSAGE = "Each title is refused.";
const section = (title: string): SpecSection => ({ id: "section-1", title, start: 0, end: 1, text: "x" });
const textsOf = async (title: string, base = newSchemeSet()) => {
  const outcome = await planCall(fakeFetch(() => json(400, { error: "bad_request", message: MESSAGE })).fetch, new AbortController().signal, [section(title)], base);
  return outcome.ok ? [] : outcome.texts;
};

describe("a 400 of the plan call", () => {
  it("gives only the text of the route when no title is too long", async () => {
    expect(await textsOf("1. Proposer")).toEqual([MESSAGE]);
  });

  it("tells the person to shorten the headings when one is over the limit", async () => {
    expect(await textsOf("x".repeat(500))).toEqual([MESSAGE]);
    expect(await textsOf("x".repeat(501))).toEqual([MESSAGE, CALL_TEXT.shortenHeadings]);
  });

  it("tells the person to shorten the page titles of the reference scheme when one is over the limit", async () => {
    const base = newSchemeSet();
    const long = { ...base, questionPages: base.questionPages.map((page, index) => (index === 0 ? { ...page, pageTitle: "x".repeat(201) } : page)) };
    expect(await textsOf("1. Proposer", long)).toEqual([MESSAGE, CALL_TEXT.shortenPages]);
  });
});

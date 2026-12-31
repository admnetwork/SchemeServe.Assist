import { describe, expect, it } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import { startBuild } from "../../domain/build/spec-build";
import { startDraft } from "../../domain/build/spec-assemble";
import { specSections, type SpecSection } from "../../domain/build/spec-sections";
import { CALL_TEXT, planCall, sectionCall } from "./spec-calls";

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

it("sends the text of a section that the words name by number, for reference only", async () => {
  const sections = specSections("## 1. Hulls\n\nSteel or timber.\n\n## 2. Boat\n\nThe hull, from the list in section 1.\n");
  const [hulls, boat] = [sections[0]!, sections[1]!];
  const draft = startDraft(startBuild(newSchemeSet(), [{ title: "Boats", sectionIds: [hulls.id, boat.id] }]), null);
  const bodyFor = async (section: SpecSection) => {
    let body: Record<string, unknown> = {};
    const { fetch } = fakeFetch((_url, init) => {
      body = JSON.parse(String((init as RequestInit).body)) as Record<string, unknown>;
      return json(400, {});
    });
    await sectionCall(fetch, new AbortController().signal, section, draft, sections, false);
    return body;
  };
  expect((await bodyFor(boat)).references).toEqual([{ title: "1. Hulls", text: hulls.text }]);
  expect(await bodyFor(hulls)).not.toHaveProperty("references");
});

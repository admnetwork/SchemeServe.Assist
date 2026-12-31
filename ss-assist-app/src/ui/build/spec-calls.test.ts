import { describe, expect, it } from "vitest";
import { addTable } from "../../../test/spec-build";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import { parseSectionReply, startBuild } from "../../domain/build/spec-build";
import { canCall, startDraft, withOutcome } from "../../domain/build/spec-assemble";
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
  const sections = specSections("## 1. Hulls\n\nSteel or timber.\n\n## 2. Boat\n\nThe hull, as section 1 gives it.\n");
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

// The section of the hull does not say that each boat has its own hull cover. Only the table does.
it("sends the row of the cover with the section, and shows the table of the items in the second call", async () => {
  const sections = specSections("## 1. Boats\n\nThe boats.\n\n## 2. Places\n\n| Cover | Arranged for |\n| --- | --- |\n| Hull | each boat |\n| Crew | the policy |\n\n## 3. Hull\n\nThe amount.\n\n## 4. Crew\n\nThe number.\n");
  const ids = sections.map(({ id }) => id);
  const replyOf = (value: object) => {
    const parsed = parseSectionReply({ operations: [], conditions: [], notBuilt: "Nothing.", needs: [], ...value });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    return { reply: parsed.reply };
  };
  const bodies: Record<string, unknown>[] = [];
  const { fetch } = fakeFetch((_url, init) => {
    bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return json(400, {});
  });
  const [boats, , hull, crew] = sections;
  const call = (section: SpecSection, draft: ReturnType<typeof startDraft>, again: boolean) => sectionCall(fetch, new AbortController().signal, section, draft, sections, again);
  let draft = startDraft(startBuild(newSchemeSet(), [{ title: "Client Details", sectionIds: ids }]), new Map(ids.map((id) => [id, []])));
  await call(hull!, draft, false);
  await call(crew!, draft, false);
  expect(bodies.map(({ general }) => general)).toEqual([["| Cover | Arranged for |\n| Hull | each boat |"], ["| Cover | Arranged for |\n| Crew | the policy |"]]);
  expect(bodies[0]!.others).toContainEqual({ id: boats!.id, title: "1. Boats" });

  draft = withOutcome(draft, boats!.id, replyOf({ operations: [addTable("Page1", "Boats", ["BoatName"])], notBuilt: null }));
  // The first call of the hull never shows the table, because the plan gave no need. The reply must name it.
  await call(hull!, draft, false);
  expect(JSON.stringify(bodies.at(-1)!.index)).not.toContain("Boats");
  draft = withOutcome(draft, hull!.id, replyOf({ needs: [boats!.id] }));
  expect(canCall(draft, {}, hull!.id, true)).toBe(true);
  await call(hull!, draft, true);
  expect(JSON.stringify(bodies.at(-1)!.index)).toContain('{"table":"Boats","type":"MultiPage","columns":["BoatName"]}');
  expect(bodies.at(-1)!.general).toEqual(bodies[0]!.general);
});

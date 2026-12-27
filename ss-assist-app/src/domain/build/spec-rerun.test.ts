import { describe, expect, it } from "vitest";
import { addColumns, addPage, addQuestion, addTable } from "../../../test/spec-build";
import { newSchemeSet } from "./new-scheme-set";
import { draftBuild, startDraft, withOutcome, type SpecDraft } from "./spec-assemble";
import { findSection, parseSectionReply, startBuild, type SectionOutcome, type SpecBuild } from "./spec-build";
import { planNeeds } from "./spec-schedule";
import { keepReplies, replaceReply, rerunPlace, skippedParts } from "./spec-rerun";

// A new call for a built section with parts that Assist did not use (slice 11 Task 35). Synthetic values only.

const good = (...operations: object[]): SectionOutcome => {
  const parsed = parseSectionReply({ operations, conditions: [], notBuilt: null });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return { reply: parsed.reply };
};
const IDS = ["section-1", "section-2", "section-3"];
const PAGES = [{ title: "Pens", sectionIds: IDS }];
const NEEDS = { "section-1": [], "section-2": ["section-1"], "section-3": [] };
const lostOne = addQuestion("PageNone", "Lost", { text: "Fax line" });
const FIRST = good(addPage("PagePens", "Pens"), addTable("PagePens", "Pens", ["Size"]), lostOne);
const REST = [good(addColumns("Pens", "Heating")), good(addQuestion("PagePens", "Vet"))];
const draftOf = (needs: Record<string, string[]> | undefined, ...outcomes: SectionOutcome[]) => {
  const plan = { pages: PAGES, notUsed: [], ...(needs === undefined ? {} : { needs }) };
  return outcomes.reduce<SpecDraft>((draft, outcome, index) => withOutcome(draft, IDS[index]!, outcome), startDraft(startBuild(newSchemeSet(), PAGES), planNeeds(plan)));
};
const names = ({ set }: SpecBuild) => set.questionPages.flatMap(({ questions }) => questions).map(({ formName, columns }) => [formName, ...columns.map((column) => column.formName)].join(" ")).slice(-3);
const BETTER = good(addPage("PagePens", "Pens"), addTable("PagePens", "Pens", ["Size"]), addQuestion("PagePens", "Fax", { text: "Fax line" }));

describe.each([["at the same time", NEEDS], ["one after the other", undefined]] as const)("a new reply for a section, with sections that run %s", (_, needs) => {
  const replies = draftOf(needs as Record<string, string[]> | undefined, FIRST, ...REST);
  const build = draftBuild(replies);

  it("takes the place of the old one, with no second copy, and the other sections stay", () => {
    expect(skippedParts(build)).toEqual([{ sectionId: "section-1", count: 1 }]);
    const next = replaceReply(replies, "section-1", BETTER, build);
    expect(next).not.toBeNull();
    expect(names(next!.build).sort()).toEqual(["Fax", "Pens Size Heating", "Vet"]);
    expect(skippedParts(next!.build)).toEqual([]);
    for (const id of IDS) expect(findSection(next!.build, id).state.state).toBe("built");
  });

  it("does not take the place when it failed, loses as many parts, builds fewer questions, or takes a table from another section", () => {
    const others: SectionOutcome[] = [
      { failure: { kind: "unreadable" } },
      FIRST,
      good(addPage("PagePens", "Pens"), addQuestion("PagePens", "Fax")),
      good(addPage("PagePens", "Pens"), addTable("PagePens", "Runs", ["Size", "Heating"]), addQuestion("PagePens", "Fax")),
    ];
    for (const outcome of others) expect(replaceReply(replies, "section-1", outcome, build)).toBeNull();
  });

  it("gets a call that does not see the old questions of the section, and that can name no other section", () => {
    const { draft, again } = rerunPlace(replies, "section-1");
    const place = draft.needs === null ? draftBuild(draft).set : null;
    expect(again).toBe(needs !== undefined);
    if (place !== null) expect(JSON.stringify(place)).not.toContain('"Pens"');
  });
});

describe("the replies of more than one run", () => {
  it("stay together, and a failed call takes no reply away", () => {
    const first = draftOf(NEEDS, FIRST, { failure: { kind: "unreadable" } }, REST[1]!);
    const built = draftBuild(first);
    let second = startDraft(built, first.needs);
    second = withOutcome(second, "section-2", REST[0]!);
    const kept = keepReplies(keepReplies(undefined, first), second);
    expect(names(draftBuild(kept)).sort()).toEqual(names(draftBuild(second)).sort());
    const failed = withOutcome(startDraft(built, first.needs), "section-3", { failure: { kind: "unreadable" } });
    expect(findSection(draftBuild(keepReplies(kept, failed)), "section-3").state.state).toBe("built");
  });
});

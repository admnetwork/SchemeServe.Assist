import { describe, expect, it } from "vitest";
import { addPage, addTable, item } from "../../../test/spec-build";
import { fieldOf, kennel, q } from "../../../test/spec-kennel";
import { specChecklist } from "./spec-checklist";
import { coverPlaces, coverRowOf } from "./spec-cover-places";
import { MAX_GENERAL_CHARS } from "./spec-general";
import { moveCovers } from "./spec-place";
import { specSections } from "./spec-sections";

// A table that says if a cover is for each item or for the policy, apart from the sections of the covers. Synthetic values only.

const PLACES = "| Cover | Arranged for | Can be left out |\n| --- | --- | --- |\n| Hull | each of the boats | Yes |\n| Trailer | per boat | Yes |\n| Crew liability | the policy | No |";
const sectionsOf = (places = PLACES) => specSections(`## 1. Boats\n\nThe boats.\n\n## 2. Places of the covers\n\n${places}\n\n## 3. Hull\n\nThe amount to rebuild the hull.\n\n## 4. Crew liability\n\nThe number of crew.\n\n## 5. Racing\n\nDoes the client race?\n`);
const spec = (places = PLACES) => specChecklist(sectionsOf(places));

describe("coverPlaces", () => {
  it("reads the covers that a table gives to each item and to the policy", () => {
    expect(coverPlaces(spec())).toMatchObject([
      { cover: "Hull", words: "each of the boats", noun: "boat" },
      { cover: "Trailer", words: "per boat", noun: "boat" },
      { cover: "Crew liability", words: "the policy", noun: null },
    ]);
  });

  it.each([
    ["a column with other values", "| Cover | Price |\n| --- | --- |\n| Hull | each boat |\n| Trailer | 20 per cent |"],
    ["only the policy", "| Cover | Arranged for |\n| --- | --- |\n| Hull | the policy |\n| Trailer | the policy |"],
    ["a time or a claim", "| Cover | Limit for |\n| --- | --- |\n| Hull | each claim |\n| Trailer | each year |"],
    ["no line under the header", "| Hull | each boat |"],
  ])("reads nothing in a table with %s", (_name, places) => {
    expect(coverPlaces(spec(places))).toEqual([]);
  });
});

describe("coverRowOf", () => {
  const HEADER = "| Cover | Arranged for | Can be left out |";
  const rowOf = (title: string, places?: string) => {
    const sections = sectionsOf(places);
    return coverRowOf(sections, sections.find((section) => section.title === title)!);
  };

  it("gives the row of the cover that the title names, with its header, also for a cover of the policy", () => {
    expect(rowOf("3. Hull")).toEqual({ general: [`${HEADER}\n| Hull | each of the boats | Yes |`] });
    expect(rowOf("4. Crew liability")).toEqual({ general: [`${HEADER}\n| Crew liability | the policy | No |`] });
  });

  it("gives no key for another section, or with no such table", () => {
    expect(rowOf("1. Boats")).toEqual({});
    expect(rowOf("5. Racing")).toEqual({});
    expect(rowOf("3. Hull", "Cover is optional.")).toEqual({});
  });

  it("gives only the name and the place when the row is too long for a call", () => {
    expect(rowOf("3. Hull", `| Cover | Arranged for | Notes |\n| --- | --- | --- |\n| Hull | each boat | ${"a".repeat(MAX_GENERAL_CHARS)} |`)).toEqual({ general: ["| Cover | Arranged for |\n| Hull | each boat |"] });
  });
});

describe("a question of a cover that the table gives to each item", () => {
  const boats = (name = "Boats") => addTable("PageKennel", "Boats", [], { text: name, columns: [item("BoatName", { text: "Boat name", controlType: "Text" })] });
  const build = (table: object = boats()) =>
    kennel(
      { operations: [table] },
      { operations: [], notBuilt: "It asks nothing." },
      { operations: [addPage("PageCovers", "Covers"), { ...q("HullAmount", "Amount to rebuild the hull", "Money"), page: "PageCovers" }, { ...q("HullTotal", "Total of all hulls", "Money"), page: "PageCovers" }] },
      { operations: [{ ...q("CrewCount", "Number of crew", "Number"), page: "PageCovers" }] },
      { operations: [{ ...q("RacedYN", "Does the client race?", "YesNo"), page: "PageCovers" }] },
    );

  it("goes to the person when it is asked one time for the policy", () => {
    const { build: after, moves, doubts, stayed } = moveCovers(build(), spec());
    expect(moves).toEqual([]);
    expect(fieldOf(after, "HullAmount")).toBeDefined();
    expect(doubts).toEqual([{ sectionId: "section-3", text: "Amount to rebuild the hull", because: null, tableText: "Boats", name: "HullAmount", given: { cover: "Hull", words: "each of the boats" }, why: "not-clear" }]);
    expect(stayed).toEqual([]);
  });

  it("says that the table of the items is not clear when no table has them", () => {
    expect(moveCovers(build(boats("Trailers")), spec()).doubts).toMatchObject([{ name: "HullAmount", tableText: null, why: "which-table" }]);
  });

  it("gives no doubt when the specification has no such table", () => {
    expect(moveCovers(build(), spec("Cover is optional.")).doubts).toEqual([]);
  });
});

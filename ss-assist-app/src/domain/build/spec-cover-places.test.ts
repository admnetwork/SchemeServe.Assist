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
    ["an excess", "| Cover | Excess applies |\n| --- | --- |\n| Hull | per boat |\n| Crew liability | per policy |"],
    ["a charge", "| Item | Charged |\n| --- | --- |\n| Hull | per boat |\n| Trailer | per policy |"],
    ["a document", "| Document | Applies to |\n| --- | --- |\n| Hull | each boat |\n| Trailer | the policy |"],
    ["a document that is sent", "| Paper | Sent |\n| --- | --- |\n| Hull | for each boat |\n| Trailer | the policy |"],
    ["an excess in another column", "| Cover | Excess | Applies |\n| --- | --- | --- |\n| Hull | 500 | per boat |\n| Trailer | 100 | per policy |"],
    ["a limit in another column", "| Cover | Limit | Per |\n| --- | --- | --- |\n| Hull | 500 | each boat |\n| Trailer | 100 | the policy |"],
    ["an excess, two sentences before the table", "The excess applies as follows. See the table.\n\n| Cover | Applies |\n| --- | --- |\n| Hull | per boat |\n| Trailer | per policy |"],
    ["another first column", "| Excess | Chosen for |\n| --- | --- |\n| Hull | per boat |\n| Trailer | the policy |"],
    ["an excess, by the words before the table", "The excess applies like this:\n\n| Cover | Applies |\n| --- | --- |\n| Hull | per boat |\n| Trailer | per policy |"],
    ["a column with other values", "| Cover | Price |\n| --- | --- |\n| Hull | each boat |\n| Trailer | 20 per cent |"],
    ["only the policy", "| Cover | Arranged for |\n| --- | --- |\n| Hull | the policy |\n| Trailer | the policy |"],
    ["a time or a claim", "| Cover | Limit for |\n| --- | --- |\n| Hull | each claim |\n| Trailer | each year |"],
    ["no line under the header", "| Hull | each boat |"],
  ])("reads nothing in a table with %s", (_name, places) => {
    expect(coverPlaces(spec(places))).toEqual([]);
  });

  it.each(["Refund", "Levy", "Surcharge", "Sublimit", "Retention", "Valuation", "Invoice", "Keys held", "Applies to", "Applies", "Per", "Level", "Basis", "Excess taken for", "Paid for", "Asked for", "Given for", "Cover is asked for"])("reads nothing under the heading %s", (heading) => {
    expect(coverPlaces(spec(`| Cover | ${heading} |\n| --- | --- |\n| Hull | each boat |\n| Trailer | the policy |`))).toEqual([]);
  });

  it.each(["Taken for", "Arranged for", "Chosen for", "Cover is for", "Covers are arranged for", "Insured for", "Bought for", "Cover taken for", "It is chosen for:"])("reads the places under the heading %s", (heading) => {
    expect(coverPlaces(spec(`| Cover | Limit | Price | ${heading} |\n| --- | --- | --- | --- |\n| Hull | 500 | 20 | each boat |\n| Trailer | 100 | 10 | the policy |`))).toMatchObject([{ cover: "Hull", noun: "boat" }, { cover: "Trailer", noun: null }]);
  });

  it.each(["Schedule of covers", "Covers and limits", "Our covers with their prices", "Claims and covers"])("reads the table in a section with the title %s", (title) => {
    const text = `## 1. Boats\n\nThe boats.\n\n## 2. ${title}\n\nThe price is in each section.\n\n${PLACES}\n\n## 3. Hull\n\nThe amount.\n`;
    expect(coverPlaces(specChecklist(specSections(text)))).toHaveLength(3);
  });

  it("leaves out only the row with a cell that it cannot read", () => {
    expect(coverPlaces(spec(`${PLACES}\n| Towing | each boat, if chosen | Yes |`)).map(({ cover }) => cover)).toEqual(["Hull", "Trailer", "Crew liability"]);
  });

  it("gives no place to a cover with different places in two tables", () => {
    const other = "| Cover | Chosen for |\n| --- | --- |\n| Hull cover | the policy |\n| Trailer | each boat |";
    expect(coverPlaces(spec(`${PLACES}\n\nAlso:\n\n${other}`)).map(({ cover }) => cover)).toEqual(["Trailer", "Crew liability"]);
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

  it.each(["Hull cover", "Hull insurance", "Hull (optional)"])("reads the title %s as the cover Hull", (title) => {
    const sections = specSections(`## 1. Places\n\n${PLACES}\n\n## 2. ${title}\n\nThe amount.\n\n## 3. Hull survey\n\nThe date.\n`);
    expect(coverRowOf(sections, sections[1]!).general).toEqual([`${HEADER}\n| Hull | each of the boats | Yes |`]);
    expect(coverRowOf(sections, sections[2]!)).toEqual({});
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
  const build = (table: object = boats(), hull: object[] = []) =>
    kennel(
      { operations: [table] },
      { operations: [], notBuilt: "It asks nothing." },
      { operations: [addPage("PageCovers", "Covers"), { ...q("HullAmount", "Amount to rebuild the hull", "Money"), page: "PageCovers" }, { ...q("HullTotal", "Total of all hulls", "Money"), page: "PageCovers" }, ...hull.map((one) => ({ ...one, page: "PageCovers" }))] },
      { operations: [{ ...q("CrewCount", "Number of crew", "Number"), page: "PageCovers" }] },
      { operations: [{ ...q("RacedYN", "Does the client race?", "YesNo"), page: "PageCovers" }] },
    );

  it("goes to the person when it is asked one time for the policy", () => {
    const { build: after, moves, doubts, stayed } = moveCovers(build(), spec());
    expect(moves).toEqual([]);
    expect(fieldOf(after, "HullAmount")).toBeDefined();
    expect(doubts).toEqual([{ sectionId: "section-3", text: "Amount to rebuild the hull", because: null, tableText: "Boats", name: "HullAmount", given: { cover: "Hull", heading: "Arranged for", words: "each of the boats", names: ["HullAmount"] }, why: "not-clear" }]);
    expect(stayed).toEqual([]);
  });

  it("gives one doubt for the cover, with only its choice and its amounts", () => {
    const hull = [q("HullYN", "Is hull cover required?", "YesNo"), q("HullLimit", "Limit for the hull (with the fees of the yard)", "Money"), q("HullYard", "Name of the yard that repairs the boats"), q("HullValue", "Hull value"), q("HullSum", "Hull sum insured including excess", "Money"), q("HullClaims", "Any hull claims in 5 years?", "YesNo"), q("HullExcess", "Voluntary excess", "Money"), q("HullLaidUp", "Is the hull laid up?", "YesNo")];
    const { doubts } = moveCovers(build(boats(), hull), spec());
    expect(doubts).toHaveLength(1);
    expect(doubts[0]).toMatchObject({ name: "HullAmount", dependents: ["Is hull cover required?", "Limit for the hull (with the fees of the yard)", "Hull value", "Hull sum insured including excess"], given: { names: ["HullAmount", "HullYN", "HullLimit", "HullValue", "HullSum"] } });
  });

  it("says that the table of the items is not clear when no table has them", () => {
    expect(moveCovers(build(boats("Trailers")), spec()).doubts).toMatchObject([{ name: "HullAmount", tableText: null, why: "which-table" }]);
  });

  it("gives no doubt when the specification has no such table", () => {
    expect(moveCovers(build(), spec("Cover is optional.")).doubts).toEqual([]);
  });
});

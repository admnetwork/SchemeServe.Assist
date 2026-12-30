import { describe, expect, it } from "vitest";
import { builtInput } from "../../../../test/built-bundle";
import { builtPlan } from "../../../../test/built-plan";
import { planBatches } from "../../bundle/batch";
import { checkBundle } from "../../bundle/check";
import { buildManifest } from "../../bundle/manifest";
import { bundleRecords } from "../../bundle/mapping";
import { slotProblems } from "../../bundle/slots";
import { endorsementOf } from "../endorsements/file";
import { specSections } from "../spec-sections";
import { ENDORSEMENT_ROW_TEXT, specEndorsements } from "./endorsement-record";
import { withSchemeId } from "./record";

// The endorsement records of a specification build (slice 18 Task 10). All values are synthetic.

const HEADER = "| Endorsement ID | Title | Trigger | Applies to | Wording summary |";
const table = (header: string, ...rows: string[]) => `${header}\n|${" --- |".repeat(header.split("|").length - 2)}\n${rows.join("\n")}\n`;
const spec = (header: string, ...rows: string[]) => `# Kennel scheme\n\n## 8. Endorsements\n\n${table(header, ...rows)}`;
const read = (text: string) => specEndorsements(specSections(text));
const rowsOf = (...rows: string[]) => read(spec(HEADER, ...rows));
const reasonsOf = (...rows: string[]) => rowsOf(...rows).refused.map(({ reasons }) => reasons);

const EXERCISE = "| 0001 | Exercise Condition | Over 20 dogs | Property-specific | Dogs must have a walk each day. |";
const FENCE = "| 0002 | Fence Condition | No fence | Policy-level | The fence must be 2 metres high. |";

describe("the endorsement records of a specification", () => {
  it("makes one record for each row, with the identifier, the title, and the text of the row", () => {
    const { built, refused } = rowsOf(EXERCISE, FENCE);
    expect(refused).toEqual([]);
    expect(built.map(({ identifier, title, text }) => [identifier, title, text])).toEqual([
      ["0001", "Exercise Condition", "Dogs must have a walk each day."],
      ["0002", "Fence Condition", "The fence must be 2 metres high."],
    ]);
    expect(endorsementOf(built[0]!.record.body)).toEqual({ identifier: "0001", title: "Exercise Condition", type: "Conditions", insurerId: 0, body: "Dogs must have a walk each day." });
    expect(built[0]!.unit.cells[2]).toBe("Over 20 dogs");
    expect(slotProblems("endorsements-1.json", built.map(({ record }) => record))).toEqual([]);
  });

  it("gives records that the bundle checks and the import plan accept", async () => {
    const id = "b-built-1";
    const input = builtInput(id);
    const [lookups, questionSet] = input.batches;
    const endorsements = rowsOf(EXERCISE, FENCE).built.map(({ record }) => withSchemeId(record, id));
    const batches = planBatches({ bundleId: id, limits: { maxRules: 500, maxBytes: 1_000_000, maxLookupRows: 1000 }, lookups: lookups!.records, endorsements, questionSet: { records: questionSet!.records, riskGroups: [8111] }, rules: [] });
    const result = await buildManifest({ ...input, cut: { ...input.cut, kinds: [...input.cut.kinds, "endorsements"] }, batches });
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const files = new Map(result.files);
    expect((await checkBundle(files)).problems).toEqual([]);
    expect(bundleRecords(files, result.manifest).filter(({ unit }) => unit.kind === "endorsement")).toEqual(endorsements);
    const plan = builtPlan(files, result.manifest);
    expect(plan.steps.find(({ kind }) => kind === "endorsements")?.after).toEqual({ endorsements: ["0001: Exercise Condition", "0002: Fence Condition"] });
    expect(plan.blocked.filter(({ key }) => key.includes("endorsement"))).toEqual([]);
  });

  it("reads other headings, and takes the type from the row when it gives one", () => {
    const { built } = read(spec("| Code | Endorsement | Type | Endorsement wording |", "| K-1 | **Fence** | Memorandum | See \\| ask. |", "| K-2 | Lead | Other | Use a lead. |"));
    expect(built.map(({ identifier, title, text, record }) => [identifier, title, text, endorsementOf(record.body)?.type])).toEqual([
      ["K-1", "Fence", "See | ask.", "Memorandum"],
      ["K-2", "Lead", "Use a lead.", "Conditions"],
    ]);
    expect(built.map(({ warnings }) => warnings)).toEqual([[], [ENDORSEMENT_ROW_TEXT.type("Other")]]);
    expect(read(spec("| Endorsement | Title | Wording |", "| K-1 | Fence | Mend it. |")).built[0]).toMatchObject({ identifier: "K-1", title: "Fence" });
  });

  it("reads a table with an endorsement identifier in a section with another title, and no other table there", () => {
    const text = `# Kennel scheme\n\n## 1. Appendix\n\n${table(HEADER, FENCE)}\n## 2. Questions\n\n${table("| Ref | Title | Description |", "| Q1 | Dogs | How many dogs? |")}`;
    const { built, refused, unread } = read(text);
    expect([built.map(({ identifier }) => identifier), refused, unread]).toEqual([["0002"], [], []]);
  });

  it("gives the other texts of an endorsement section, so that nothing is lost", () => {
    const text = `${spec(HEADER, FENCE)}\n### 8.1 Endorsement trigger rules\n\n${table("| Trigger | Endorsement action |", "| No fence | Apply 0002 |")}\n- 0003 Lead: use a lead.\n`;
    const { built, unread } = read(text);
    expect(built).toHaveLength(1);
    expect(unread.map((unit) => unit.text)).toEqual(["| No fence | Apply 0002 |", "- 0003 Lead: use a lead."]);
  });
});

describe('the mark "Wording needed"', () => {
  const markOf = (heading: string, cell: string) => read(spec(`| Endorsement ID | Title | ${heading} |`, `| 0001 | Fence | ${cell} |`)).built[0]!.needsWording;

  it("is on each text unless the heading says that the text is complete", () => {
    expect(["Wording summary", "Summary", "Description", "Wording", "Draft wording"].map((heading) => markOf(heading, "Mend the fence."))).toEqual([true, true, true, true, true]);
    expect(["Full wording", "Approved endorsement wording", "Final text"].map((heading) => markOf(heading, "Mend the fence."))).toEqual([false, false, false]);
  });

  it("stays on a text that is not finished, also under such a heading", () => {
    expect(["TBC", "Wording to be confirmed.", "Mend the fence and"].map((cell) => markOf("Full wording", cell))).toEqual([true, true, true]);
  });

  it("takes the complete text when a row has both, and the summary when the complete text is empty", () => {
    const { built } = read(spec("| Endorsement ID | Title | Summary | Full wording |", "| 1 | Fence | Mend it. | Mend the fence in 7 days. |", "| 2 | Lead | Use it. | |"));
    expect(built.map(({ text, needsWording }) => [text, needsWording])).toEqual([["Mend the fence in 7 days.", false], ["Use it.", true]]);
  });

  it("is not in the record", () => {
    const { built } = rowsOf(FENCE);
    expect(built[0]!.needsWording).toBe(true);
    expect(JSON.stringify(built[0]!.record)).not.toMatch(/wording/i);
  });
});

describe("a row that cannot be an endorsement", () => {
  const row = (identifier: string, title = "Fence", text = "Mend it.") => `| ${identifier} | ${title} | - | - | ${text} |`;

  it('refuses an identifier with "," or "/", or with more than 25 characters', () => {
    expect(reasonsOf(row("A,1"), row("A/1"), row("A".repeat(26)))).toEqual([[ENDORSEMENT_ROW_TEXT.split("A,1")], [ENDORSEMENT_ROW_TEXT.split("A/1")], ["The identifier has 26 characters. The limit is 25."]]);
    expect(rowsOf(row("A".repeat(25))).built).toHaveLength(1);
  });

  it("refuses a row with no identifier, no title, or no text, and keeps what the row has", () => {
    const { built, refused } = rowsOf(row(""), row("0002", ""), row("0003", "Lead", ""), row("0004", "Lead", "-"), row("", "", "Mend it."));
    expect(built).toEqual([]);
    expect(refused.map(({ reasons }) => reasons)).toEqual([
      [ENDORSEMENT_ROW_TEXT.noIdentifier],
      [ENDORSEMENT_ROW_TEXT.noTitle],
      [ENDORSEMENT_ROW_TEXT.noText],
      [ENDORSEMENT_ROW_TEXT.noText],
      [ENDORSEMENT_ROW_TEXT.noIdentifier, ENDORSEMENT_ROW_TEXT.noTitle],
    ]);
    expect(refused[2]).toMatchObject({ identifier: "0003", title: "Lead", text: "" });
  });

  it("refuses each row with the same identifier, in any case", () => {
    const { built, refused } = rowsOf(row("k1"), row("K1", "Lead"), row("K2"), row("K2", "Gate", ""));
    expect(built.map(({ identifier }) => identifier)).toEqual(["K2"]);
    expect(refused.map(({ identifier, reasons }) => [identifier, reasons])).toEqual([
      ["k1", [ENDORSEMENT_ROW_TEXT.duplicate("k1", 2)]],
      ["K1", [ENDORSEMENT_ROW_TEXT.duplicate("K1", 2)]],
      ["K2", [ENDORSEMENT_ROW_TEXT.noText]],
    ]);
  });

  it("refuses unsafe HTML, and warns about a tag that hides words", () => {
    expect(reasonsOf(row("K1", "Fence", "Mend <script>x</script> it."))).toEqual([["The wording holds HTML that Assist does not save: the element script."]]);
    expect(rowsOf(row("K1", "Fence", "Up to <amount> only.")).built[0]!.warnings).toHaveLength(1);
    expect(rowsOf(row("K1")).built[0]!.warnings).toEqual([]);
  });
});

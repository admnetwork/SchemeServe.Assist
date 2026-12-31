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
    expect(endorsementOf(built[0]!.record.body)).toEqual({ identifier: "0001", title: "Exercise Condition", type: "Memorandum", insurerId: 0, body: "Dogs must have a walk each day." });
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
    const { built } = read(spec("| Code | Endorsement | Type | Endorsement wording |", "| K-1 | **Fence** | conditions | See \\| ask. |", "| K-2 | Lead | Other | Use a lead. |"));
    expect(built.map(({ identifier, title, text, record }) => [identifier, title, text, endorsementOf(record.body)?.type])).toEqual([
      ["K-1", "Fence", "See | ask.", "Conditions"],
      ["K-2", "Lead", "Use a lead.", "Memorandum"],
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

describe("the columns and the rows of a table", () => {
  const TABLE = "| Endorsement ID | Title | Full wording |";
  const FIRST = "| 01 | Fence | Mend the fence. |";
  const ids = (list: readonly { identifier: string }[]) => list.map(({ identifier }) => identifier);
  const textsOf = (list: readonly { text: string }[]) => list.map(({ text }) => text);
  const summary = (text: string) => {
    const { built, refused, unread } = read(text);
    return [ids(built), ids(refused), unread.map((unit) => unit.text)];
  };

  it("refuses a row with more cells than its header, but not for an empty cell", () => {
    const { built, refused } = read(spec(TABLE, "| 01 | Fence | Cover is A | B but never C. |", "| 02 | Lead | Use a lead. | |"));
    expect(ids(built)).toEqual(["02"]);
    expect(refused.map(({ reasons }) => reasons)).toEqual([[ENDORSEMENT_ROW_TEXT.moreCells]]);
  });

  it("puts a header that comes again in unread", () => {
    const last = "| 02 | Lead | Use a lead. |";
    expect(summary(spec(TABLE, FIRST, TABLE, last))).toEqual([["01", "02"], [], [TABLE]]);
    expect(summary(spec(TABLE, FIRST, TABLE, "| --- | --- | --- |", last))).toEqual([["01", "02"], [], [TABLE]]);
  });

  it("reads the rows under another header with that header", () => {
    const { built, unread } = read(spec(TABLE, FIRST, "| Code | Endorsement wording | Endorsement title |", "| --- | --- | --- |", "| 02 | Use a lead. | Lead |"));
    expect(built.map(({ identifier, title, text, needsWording }) => [identifier, title, text, needsWording])).toEqual([["01", "Fence", "Mend the fence.", false], ["02", "Lead", "Use a lead.", true]]);
    expect(unread).toHaveLength(1);
  });

  it("takes the column that names the identifier of the endorsement, and refuses a choice between two others", () => {
    expect(summary(spec("| No | Endorsement ID | Title | Wording |", "| 1 | E-1 | Fence | Mend it. |"))[0]).toEqual(["E-1"]);
    expect(summary(spec("| Ref | Endorsement code | Endorsement title | Wording |", "| 1 | E-1 | Fence | Mend it. |"))[0]).toEqual(["E-1"]);
    expect(read(spec("| No | Code | Title | Wording |", "| 1 | E-1 | Fence | Mend it. |")).refused[0]!.reasons).toEqual([ENDORSEMENT_ROW_TEXT.twoIdentifiers(["No", "Code"])]);
  });

  it("loses no row whose header or section title names an endorsement", () => {
    const inSection = (title: string, header: string, row: string) => summary(`# Kennel scheme\n\n## 9. ${title}\n\n${table(header, row)}`);
    expect(inSection("Appendix C", "| Endorsement ID | Title | Details |", FIRST)).toEqual([["01"], [], []]);
    expect(inSection("Appendix C", "| ID | Endorsement | Wording |", FIRST)).toEqual([[], [], [FIRST]]);
    expect(inSection("Appendix C", "| Endorsement ID | Title | Notes |", FIRST)).toEqual([[], [], [FIRST]]);
    expect(inSection("Optional endorsements", "| Code | Title | Wording |", FIRST)).toEqual([[], [], [FIRST]]);
  });

  it("puts the rows of a trigger table in unread when the endorsement is in another table", () => {
    const withTriggers = (header: string, row: string) => summary(`${spec(TABLE, FIRST)}\n### 8.1 Endorsement trigger rules\n\n${table(header, row)}`);
    for (const [header, row] of [
      ["| Endorsement ID | Title | Trigger |", "| 01 | Fence | No fence |"],
      ["| Endorsement ID | Trigger | Description |", "| 01 | No fence | The fence is not there. |"],
      ["| Endorsement ID | Title | Trigger | Description |", "| 01 | Fence | No fence | The fence is not there. |"],
    ] as const) expect(withTriggers(header, row)).toEqual([["01"], [], [row]]);
  });

  it("never puts real wording or another endorsement in unread because of its identifier", () => {
    const both = (first: string, title: string, second: string) => {
      const { built, refused, unread } = read(`# Kennel scheme\n\n## 8. Endorsement list\n\n${first}\n### 8.1 ${title}\n\n${second}`);
      return [built.map((one) => one.text), refused.map((one) => [one.text, one.reasons]), unread.length];
    };
    const twice = [ENDORSEMENT_ROW_TEXT.duplicate("01", 2)];
    expect(both(table("| Endorsement ID | Title | Description |", "| 01 | Fence | About fences. |"), "Endorsement rules and wordings", table(TABLE, FIRST))).toEqual([[], [["About fences.", twice], ["Mend the fence.", twice]], 0]);
    expect(both(table(TABLE, FIRST), "Endorsement rules", table("| Endorsement ID | Title | Description |", "| 01 | Gate | Shut the gate. |"))).toEqual([[], [["Mend the fence.", twice], ["Shut the gate.", twice]], 0]);
    const { built, refused, unread } = read(`${spec(TABLE, FIRST)}\n${table("| Endorsement ID | Wording |", "| 01 | Mend it NOW. |")}`);
    expect([textsOf(built), refused.map(({ text, reasons }) => [text, reasons]), unread]).toEqual([["Mend the fence."], [["Mend it NOW.", [ENDORSEMENT_ROW_TEXT.noColumn("title")]]], []]);
  });

  it("puts a trigger table with no identifier in unread", () => {
    const row = "| Fence | The fence is not there. |";
    expect(summary(`${spec(TABLE, FIRST)}\n### 8.1 Endorsement triggers\n\n${table("| Endorsement | Description |", row)}`)).toEqual([["01"], [], [row]]);
  });

  it("warns when it takes a tag out of a title or an identifier, and refuses unsafe HTML there", () => {
    const { built, refused } = read(spec(TABLE, "| 01 | Plan <P> only | Mend it. |", "| 02 | <script>x</script> | Mend it. |", "| 03 | Lead | Mend it. |"));
    expect(built.map(({ title, warnings }) => [title, warnings])).toEqual([["Plan only", [ENDORSEMENT_ROW_TEXT.tags(["<P>"])]], ["Lead", []]]);
    expect(refused.map(({ reasons }) => reasons)).toEqual([[ENDORSEMENT_ROW_TEXT.unsafe(["the element script"])]]);
  });

  it("accepts the usual headings", () => {
    for (const heading of ["Details", "Endorsement description", "Endorsement summary", "Short wording", "Full wording (draft)"]) {
      expect(read(spec(`| Endorsement ID | Title | ${heading} |`, FIRST)).built.map(({ needsWording }) => needsWording)).toEqual([true]);
    }
    for (const heading of ["Endt No", "Ref no", "Endorsement reference number", "#"]) expect(summary(spec(`| ${heading} | Title | Wording |`, FIRST))[0]).toEqual(["01"]);
  });

  it("says which column it did not find", () => {
    const reasonOf = (header: string, row: string) => read(spec(header, row)).refused.map(({ reasons }) => reasons);
    expect(reasonOf("| Endorsement ID | Title | Trigger |", FIRST)).toEqual([[ENDORSEMENT_ROW_TEXT.noColumn("wording")]]);
    expect(reasonOf("| Title | Wording |", "| Fence | Mend it. |")).toEqual([[ENDORSEMENT_ROW_TEXT.noColumn("identifier")]]);
    expect(reasonOf("| Endorsement ID | Wording |", "| 01 | Mend it. |")).toEqual([[ENDORSEMENT_ROW_TEXT.noColumn("title")]]);
  });

  it("warns when the next row can be a part of the wording", () => {
    for (const next of ["| | | Also mend the gate. |", "| 01 | | Also mend the gate. |"]) {
      const { built, refused } = read(spec(TABLE, FIRST, next, "| 02 | Lead | Use a lead. |"));
      expect(built.map(({ warnings, needsWording }) => [warnings, needsWording])).toEqual([[[ENDORSEMENT_ROW_TEXT.moreText], true], [[], false]]);
      expect(textsOf(refused)).toEqual(["Also mend the gate."]);
    }
  });

  it("cleans an identifier, so that a hidden character does not hide a duplicate", () => {
    expect(ids(read(spec(TABLE, "| K\\_1 | A | Mend it. |", "| `K-2`<br> | B | Mend it. |", "| <b>K-3</b> | C | Mend it. |")).built)).toEqual(["K_1", "K-2", "K-3"]);
    expect(ids(read(spec(TABLE, "| K1 | A | Mend it. |", "| K\u200b1 | B | Mend it. |")).refused)).toEqual(["K1", "K1"]);
  });

  it("refuses a text that prints nothing", () => {
    const cells = ["&nbsp;", "<br>", "<p></p>", "<!-- draft wording -->"];
    expect(read(spec(TABLE, ...cells.map((cell, index) => `| 0${index} | Fence | ${cell} |`))).refused.map(({ reasons }) => reasons)).toEqual(cells.map(() => [ENDORSEMENT_ROW_TEXT.noText]));
  });

  it("keeps the mark on a text that points to another text", () => {
    expect(read(spec(TABLE, "| 1 | A | TBD. |", "| 2 | B | See wording attached. |")).built.map(({ needsWording }) => needsWording)).toEqual([true, true]);
  });

  it("warns about the text of a second wording column", () => {
    const { built } = read(spec("| Endorsement ID | Title | Description | Wording |", "| 1 | Fence | About fences. | Mend it. |", "| 2 | Lead | | Use it. |"));
    expect(built.map(({ text, warnings }) => [text, warnings])).toEqual([["Mend it.", [ENDORSEMENT_ROW_TEXT.otherText("Wording", ["Description"])]], ["Use it.", []]]);
  });
});

describe("a wording in a paragraph", () => {
  const TABLE = ["## 5. Endorsements", "", "### 5.1 When they apply", "", "| Ref | Title | Goes on when |", "| --- | --- | --- |", "| BT1 | Life jackets | The boat has a crew |", "| BT2 | Winter lay-up | The boat is out in winter |", ""];
  const read = (title: string, ...paragraphs: string[]) => specEndorsements(specSections([...TABLE, `### 5.2 ${title}`, "", ...paragraphs.flatMap((one) => [one, ""])].join("\n")));
  const JACKETS = "Each person on deck must wear a life jacket. We do not pay when\nnobody wears one.";

  it.each([
    ["a full stop", `BT1 Life jackets. ${JACKETS}`],
    ["a colon", `BT1: Life jackets: ${JACKETS}`],
    ["a dash", `BT1 - Life jackets - ${JACKETS}`],
    ["bold words", `**BT1 Life jackets.** ${JACKETS}`],
    ["a list item", `- bt1 life jackets. ${JACKETS.replace("\n", " ")}`],
  ])("is the text after the identifier and the title of the table, with %s", (_name, paragraph) => {
    const { built, refused } = read("The wordings", paragraph);
    expect(refused).toEqual([]);
    expect(built).toMatchObject([{ identifier: "BT1", title: "Life jackets", needsWording: false, warnings: [] }]);
    expect(built[0]!.text.replace("\n", " ")).toBe(JACKETS.replace("\n", " "));
  });

  it("is one record for each paragraph, and the table row stays a trigger", () => {
    const { built, unread } = read("The wordings", `BT1 Life jackets. ${JACKETS}`, "BT2 Winter lay-up. Take the boat out of the water by 1 November.");
    expect(built.map(({ identifier, text }) => [identifier, text])).toEqual([["BT1", JACKETS], ["BT2", "Take the boat out of the water by 1 November."]]);
    expect(unread.filter(({ text }) => /^BT/.test(text))).toEqual([]);
  });

  it("has the mark when the heading or the text does not say that it is complete", () => {
    for (const [title, text] of [["Draft wordings", JACKETS], ["Texts", JACKETS], ["The wordings", "To be confirmed"]] as const) expect(read(title, `BT1 Life jackets. ${text}`).built).toMatchObject([{ needsWording: true }]);
  });

  it("has a warning when the next paragraph has no identifier, so that no text is lost with no word", () => {
    const { built, unread } = read("The wordings", `BT1 Life jackets. ${JACKETS}`, "A child must wear one at all times.", "BT2 Winter lay-up. Take the boat out by 1 November.");
    expect(built).toMatchObject([{ needsWording: true, warnings: [ENDORSEMENT_ROW_TEXT.moreParagraph] }, { needsWording: false, warnings: [] }]);
    expect(unread.map(({ text }) => text)).toContain("A child must wear one at all times.");
  });

  it("is not read from another title, a longer identifier, a title with no text, or a section with triggers", () => {
    for (const one of ["BT1 Flares. Keep two flares on deck.", "BT12 Life jackets. Wear one.", "BT1 Life jackets.", "BT1 Life jackets are in the locker. Wear one."]) expect(read("The wordings", one).built).toEqual([]);
    expect(read("Endorsement triggers", `BT1 Life jackets. ${JACKETS}`).built).toEqual([]);
  });

  it("gives way to a table with the wording, and two paragraphs with one identifier are refused", () => {
    const table = ["| Ref | Title | Full wording |", "| --- | --- | --- |", "| BT1 | Life jackets | Wear a jacket. |"].join("\n");
    expect(read("The wordings", table, `BT1 Life jackets. ${JACKETS}`)).toMatchObject({ built: [{ text: "Wear a jacket." }], refused: [] });
    expect(read("The wordings", `BT1 Life jackets. ${JACKETS}`, "BT1 Life jackets. Wear one.")).toMatchObject({ built: [], refused: [{}, {}] });
  });
});

describe("where the wording of a paragraph starts and ends", () => {
  const TRIGGERS = "| Ref | Title | Goes on when |\n| --- | --- | --- |\n| K1 | Turf | Has turf |\n| K2 | Fence | Has a fence |\n";
  const found = (body: string, table = TRIGGERS, list = "When they apply", title = "Endorsement wordings") => {
    const { built, refused, unread } = specEndorsements(specSections(`## 5. Endorsements\n\n### 5.1 ${list}\n\n${table}\n### 5.2 ${title}\n\n${body}\n`));
    return { texts: built.map((one) => [one.identifier, one.text]), marks: built.map((one) => one.needsWording), warnings: built.map((one) => one.warnings), types: built.map(({ record }) => endorsementOf(record.body)?.type), refused: refused.map(({ reasons }) => reasons), unread: unread.map(({ text }) => text) };
  };
  const { moreParagraph, moreTable, otherLine, textBefore, longerTitle, twoWordings, replaced } = ENDORSEMENT_ROW_TEXT;
  const BOTH = [["K1", "Mend the turf."], ["K2", "Paint the fence."]];
  const tableWith = (heading: string, words: string) => `| Ref | Title | ${heading} |\n| --- | --- | --- |\n| K1 | Turf | ${words} |\n`;

  it.each([
    ["a line break", "K1 Turf. Mend the turf.\nK2 Fence. Paint the fence."],
    ["a hard break with spaces", "K1 Turf. Mend the turf.  \nK2 Fence. Paint the fence."],
    ["a hard break with a sign", "K1 Turf. Mend the turf.\\\nK2 Fence. Paint the fence."],
    ["a carriage return", "K1 Turf. Mend the turf.\r\nK2 Fence. Paint the fence."],
  ])("starts a new wording at each line with an identifier and title, after %s", (_name, body) => {
    expect(found(body)).toMatchObject({ texts: BOTH, marks: [false, false], warnings: [[], []], refused: [] });
  });

  it("has a warning for a line with an identifier that no table gives, and for a text before the first one", () => {
    expect(found("K1 Turf. Mend the turf.\nK3 Gate. Shut the gate.")).toMatchObject({ marks: [true], warnings: [[otherLine("K3")]] });
    expect(found("For each site:\nK1 Turf. Mend the turf.")).toMatchObject({ texts: [["K1", "Mend the turf."]], marks: [true], warnings: [[textBefore]] });
  });

  it("has a warning for a table before the next identifier", () => {
    const limits = "| Item | Limit |\n| --- | --- |\n| Mower | 500 |\n| Roller | 900 |\n";
    expect(found(`K1 Turf. We pay up to these limits.\n\n${limits}\nK2 Fence. Paint the fence.`)).toMatchObject({ marks: [true, false], warnings: [[moreTable], []] });
    expect(found(`K1 Turf. We pay up to these limits.\n\n${limits.replace("Item | Limit", "Name | Details")}\nK2 Fence. Paint the fence.`)).toMatchObject({ marks: [true, false], warnings: [[moreTable], []] });
    expect(found(`K1 Turf. Mend the turf.\n\nK2 Fence. Paint the fence.\n\n${tableWith("Goes on when", "Has turf")}`)).toMatchObject({ texts: BOTH, warnings: [[], []] });
  });

  it("has a warning for a text under a heading inside the wording", () => {
    expect(found("K1 Turf. Mend the turf.\n\n#### Limits\n\nWe do not pay for moles.\n\n### 5.3 Other\n\nHello there.")).toMatchObject({ marks: [true], warnings: [[moreParagraph]] });
    expect(found("K1 Turf. Mend the turf.\n\n### 5.3 Other\n\nHello there.")).toMatchObject({ marks: [false], warnings: [[]] });
  });

  it.each(["Description", "Summary", "Details", "Short wording"])("takes the paragraph when the table has only a column %s", (heading) => {
    for (const list of ["Endorsement list", "When endorsements apply", "Endorsement triggers"]) {
      expect(found("K1 Turf. Mend the turf.", tableWith(heading, "Added for turf."), list)).toMatchObject({ texts: [["K1", "Mend the turf."]], marks: [false], refused: [] });
      expect(found("Hello.", tableWith(heading, "Added for turf."), list)).toMatchObject({ texts: [["K1", "Added for turf."]], marks: [true], refused: [] });
    }
  });

  it("takes the paragraph when the wording column only points to it, or is empty", () => {
    const read = (words: string) => found("K1 Turf. Mend the turf.", tableWith("Wording", words), "Endorsement list");
    for (const words of ["See section 5.2.", "See 5.2", "Refer to the wordings below.", "As per section 5.2", "Refer to the schedule", "See page 12 below", "See part B", "See below.", "As below", "See attached.", "See clause 5.2", "See section 5.2 for the wording."]) expect(read(words)).toMatchObject({ texts: [["K1", "Mend the turf."]], marks: [false], warnings: [[replaced("Wording", "5.1 Endorsement list", "5.2 Endorsement wordings")]], refused: [] });
    expect(read("-")).toMatchObject({ texts: [["K1", "Mend the turf."]], marks: [false], warnings: [[]], refused: [] });
  });

  it("keeps one of two full wordings that differ, with a mark and a warning", () => {
    const table = tableWith("Full wording", "Cut the turf.");
    expect(found("K1 Turf. Mend the turf.", table, "Endorsement list")).toMatchObject({ texts: [["K1", "Cut the turf."]], marks: [true], warnings: [[twoWordings("5.2 Endorsement wordings")]], refused: [] });
    expect(found("K1 Turf. Cut  the turf.", table, "Endorsement list")).toMatchObject({ texts: [["K1", "Cut the turf."]], marks: [false], warnings: [[]], refused: [] });
  });

  it("keeps the type that the table gives", () => {
    const table = "| Ref | Title | Type | Description |\n| --- | --- | --- | --- |\n| K1 | Turf | Conditions | For turf. |\n";
    expect(found("K1 Turf. Mend the turf.", table, "Endorsement list")).toMatchObject({ texts: [["K1", "Mend the turf."]], types: ["Conditions"] });
  });

  it("has a warning when the title in the paragraph can be longer", () => {
    expect(found("K1 Turf - synthetic pitches only. Mend the turf.")).toMatchObject({ marks: [true], warnings: [[longerTitle]] });
  });

  it("keeps a cell with a wording that only starts as a pointer", () => {
    for (const words of ["See that each gate is locked as the schedule says.", "Attached buildings are covered up to the sum in the schedule.", "As the schedule shows, two sites have cover.", "See section 5.2 and lock each gate.", "See below for the days on which cover stops."]) {
      expect(found("K1 Turf. Mend the turf.", tableWith("Full wording", words), "Endorsement list")).toMatchObject({ texts: [["K1", words]], marks: [true], warnings: [[twoWordings("5.2 Endorsement wordings")]], refused: [] });
    }
  });

  it("goes on after a table that has the identifier and no title or wording", () => {
    const limits = "| Ref | Limit |\n| --- | --- |\n| K1 | 500 |\n";
    expect(found(`K1 Turf. We pay up to these limits.\n\n${limits}\nWe do not pay for moles.\n\nK2 Fence. Paint the fence.`)).toMatchObject({ marks: [true, false], warnings: [[moreTable, moreParagraph], []] });
    expect(found(`K1 Turf. We pay up to these limits.\n\n${limits.replace("Limit", "Details").replace("500", "Up to 500")}\nWe do not pay for moles.`)).toMatchObject({ marks: [true], warnings: [[moreTable, moreParagraph]] });
  });

  it("does not drop a table with another title for the same identifier", () => {
    const list = `${TRIGGERS}\n### 5.1a Endorsement table\n\n${tableWith("Full wording", "Cut the turf.").replace("| Turf |", "| Turf care |")}`;
    expect(found("K1 Turf. Mend the turf.\n\nK2 Fence. Paint the fence.", list, "Endorsement list")).toMatchObject({ texts: [["K1", "Cut the turf."], ["K2", "Paint the fence."]], marks: [true, false], warnings: [[twoWordings("5.2 Endorsement wordings")], []], refused: [] });
  });
});

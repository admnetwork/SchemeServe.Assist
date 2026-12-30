import { describe, expect, it } from "vitest";
import { checklistOf, correction, fieldOf, kennel, list, pageNames, q, rows, sectionsOf, triggersOf, version, when, type Reply } from "../../../test/spec-kennel";
import { deepFreeze } from "../../../test/deep-freeze";
import { addPage, addTable, item } from "../../../test/spec-build";
import { specChecklist } from "./spec-checklist";
import { withTextReads } from "./spec-checklist-text";
import { conditionRecords, conditionsOf, findSection, type SpecBuild } from "./spec-build";
import { compareBuild } from "./spec-compare";
import { parseCorrectionReply } from "./spec-correct";
import { partsNotChecked } from "./spec-not-checked";
import { canCorrect, recordCorrection, startCorrections } from "./spec-correct-loop";
import { moveCovers } from "./spec-place";

// The place of a cover in a build (slice 11 Task 33): a cover with its sum insured or value for each item is asked in each
// item. All values are synthetic. The trades are boats and vehicles, so that no test repeats the specification of E4.

const BOATS = rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Conditional | Required if hull cover required is yes", "B3 | Trailer value | Money | Conditional | Required if trailer cover required is yes");
const HULL = "C1 | Hull cover required? | Yes/No | Yes | ";
const COVERS = rows(HULL, "C2 | Trailer cover required? | Yes/No | Yes | ", "C3 | Legal costs cover required? | Yes/No | Yes | ");
const checklist = checklistOf(BOATS, COVERS);

const column = (name: string, text: string, controlType = "Text", fields: object = {}) => item(name, { text, controlType, ...fields });
const table = (name: string, text: string, ...columns: object[]) => addTable("PageKennel", name, [], { text, columns });
const boats = (...more: object[]) => table("Boats", "Boats", column("BoatName", "Boat name", "Text", { required: true }), column("HullSI", "Hull sum insured", "Money"), column("TrailerValue", "Trailer value", "Money"), ...more);
const onCovers = (name: string, text: string, controlType = "YesNo") => ({ ...q(name, text, controlType), page: "PageCovers" });
const covers = () => [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?"), onCovers("TrailerYN", "Trailer cover required?"), onCovers("LegalYN", "Legal costs cover required?")];
const SHOWN = [when("HullYN", ["Yes"], "Boats_HullSI"), when("TrailerYN", ["Yes"], "Boats_TrailerValue")];
const marina = (conditions: Reply["conditions"] = SHOWN, second: object[] = covers(), first: object[] = [boats()]) => kennel({ operations: first }, { operations: second, conditions });

const columnsOf = ({ set }: SpecBuild, name = "Boats") => set.questionPages.flatMap((page) => page.questions).find(({ formName }) => formName === name)?.columns.map(({ formName }) => formName);
const pageIds = ({ set }: SpecBuild) => set.questionPages.map(({ questionPageId }) => questionPageId);
const movesOf = (build: SpecBuild, list = checklist) => moveCovers(build, list).moves.map(({ from, name }) => [from, name]);

// A move must never leave the other questions of the section behind in silence.
describe("the questions that stay behind when code moves others of the section", () => {
  const stayedOf = (build: SpecBuild, list = checklist) => moveCovers(build, list).stayed.map(({ name }) => name);
  const SURVEY = "C4 | Hull survey in the last 5 years? | Yes/No | Yes | ";
  const withSurvey = () => marina(SHOWN, [...covers(), onCovers("SurveyYN", "Hull survey in the last 5 years?")]);
  const listOf = (survey: string, legal = "C3 | Legal costs cover required? | Yes/No | Yes | ") => checklistOf(BOATS, rows(HULL, "C2 | Trailer cover required? | Yes/No | Yes | ", legal, survey));

  it("are all named, with the table of the others", () => {
    const { moves, stayed } = moveCovers(withSurvey(), listOf(SURVEY));
    expect(moves.map(({ from }) => from)).toEqual(["HullYN", "TrailerYN"]);
    expect(stayed).toEqual([
      { sectionId: "section-2", name: "LegalYN", text: "Legal costs cover required?", tableText: "Boats", isPolicyCover: true },
      { sectionId: "section-2", name: "SurveyYN", text: "Hull survey in the last 5 years?", tableText: "Boats" },
    ]);
  });

  // Nic, 2026-12-24: a cover without an amount for each item stays with the policy.
  it.each([
    ["Crew liability required?", true],
    ["Do you want crew cover?", true],
    ["Is the crew cover in place with another insurer?", false],
    ["Has crew cover been declined before?", false],
    ["Crew names known?", false],
  ])("are a cover of the policy, or a question to look at: %s", (text, isCover) => {
    const build = marina(SHOWN, [...covers(), onCovers("CrewYN", text)]);
    const crew = moveCovers(build, listOf(`C4 | ${text} | Yes/No | Yes | `)).stayed.find(({ name }) => name === "CrewYN");
    expect(crew).toBeDefined();
    expect(crew!.isPolicyCover === true).toBe(isCover);
  });

  it("are no cover of the policy when money depends on them", () => {
    const build = marina([...SHOWN, when("LegalYN", ["Yes"], "LegalSum")], [...covers(), onCovers("LegalSum", "Legal costs sum", "Money")]);
    expect(moveCovers(build, checklist).stayed.find(({ name }) => name === "LegalYN")).not.toHaveProperty("isPolicyCover");
  });

  it.each([
    ["a table with an amount column", table("LegalTable", "Legal parts", column("Part", "Part of the hull"), column("Value", "Value of the part", "Money")), "LegalTable"],
    ["an amount built as a text", onCovers("Agreed", "Agreed hull value"), "Agreed"],
    ["an amount built as a list", { ...q("Agreed", "Agreed hull value", "DropDown", list("Low", "High")), page: "PageCovers" }, "Agreed"],
  ])("are no cover of the policy when %s depends on them", (_name, more, name) => {
    const build = marina([...SHOWN, when("LegalYN", ["Yes"], name)], [...covers(), more]);
    expect(moveCovers(build, checklist).stayed.find((one) => one.name === "LegalYN")).not.toHaveProperty("isPolicyCover");
  });

  it("move too when the specification asks them for each item", () => {
    const { build, stayed } = moveCovers(withSurvey(), listOf(`${SURVEY}Asked for each boat`));
    expect(fieldOf(build, "Boats_SurveyYN")).toMatchObject({ text: "Hull survey in the last 5 years?" });
    expect(stayed.map(({ name }) => name)).toEqual(["LegalYN"]);
  });

  it("are not named when the specification gives them to the policy", () => {
    expect(stayedOf(marina(), listOf(SURVEY, "C3 | Legal costs cover required? | Yes/No | Yes | Applies to the whole policy"))).toEqual([]);
  });

  it("are not named when nothing of their section moved, or when a doubt names them", () => {
    expect(stayedOf(marina([], covers(), [table("Boats", "Boats", column("BoatName", "Boat name", "Text", { required: true }))]))).toEqual([]);
    const { doubts, stayed } = moveCovers(marina(), checklistOf(BOATS, rows(HULL, "C2 | Trailer cover required? | Yes/No | Yes | ", "C3 | Legal costs cover required? | Yes/No | Yes | Depends on each boat")));
    expect(doubts.map(({ name }) => name)).toEqual(["LegalYN"]);
    expect(stayed).toEqual([]);
  });
});

// The model can put some questions of a section in the table by itself. Then code has nothing to move, and the others must not stay in silence.
describe("the questions that stay behind when the model put others of the section in the table", () => {
  const SURVEY = "Hull survey in the last 5 years?";
  const ask = (text: string, notes = "", type = "Yes/No") => `| ${text} | ${type} | Yes | ${notes}`;
  const listOf = (...asked: string[]) => checklistOf(BOATS, rows("C1 | Mast height | Number | Yes | ", ...asked.map((row, index) => `C${index + 2} ${row}`)));
  const addColumnsOf = (...columns: object[]) => ({ op: "add-columns", formName: "Boats", columns });
  const inTable = addColumnsOf(column("Mast", "Mast height", "Number"));
  const built = (...more: object[]) => marina([], [addPage("PageCovers", "Covers"), inTable, ...more]);

  const more = addColumnsOf(column("Keel", "Keel type"), column("Beam", "Beam width", "Number"));
  const FLARES = onCovers("FlaresYN", "Flares on board?");

  it.each([
    ["more questions are in the table than stay: open", [more, onCovers("SurveyYN", SURVEY), FLARES], [false, false]],
    ["as many stay as are in the table: to compare", [onCovers("SurveyYN", SURVEY)], [true]],
    ["more stay than are in the table: to compare", [onCovers("SurveyYN", SURVEY), FLARES], [true, true]],
  ])("%s", (_name, operations, toCompare) => {
    const list = listOf(ask(SURVEY), ask("Flares on board?"));
    const build = built(...operations);
    const places = moveCovers(build, list);
    expect(places.stayed.map(({ isToCompare }) => isToCompare === true)).toEqual(toCompare);
    const { besideTable, counts } = partsNotChecked(list, build, { notMoved: places.doubts, stayed: places.stayed });
    const none = partsNotChecked(list, build).counts;
    const questions = [SURVEY, "Flares on board?"].slice(0, toCompare.length);
    expect(besideTable).toEqual(toCompare[0] ? [{ sectionId: "section-2", tableText: "Boats", questions }] : []);
    expect(counts).toEqual({ ...none, compare: none.compare + (toCompare[0] ? 1 : 0) });
  });

  it("does not count a cover of the policy as a question that stays", () => {
    const text = "Legal costs cover required?";
    const two = addColumnsOf(column("Keel", "Keel type"));
    const { stayed } = moveCovers(built(two, onCovers("SurveyYN", SURVEY), onCovers("LegalYN", text)), listOf(ask(SURVEY), ask(text)));
    expect(stayed.map(({ name, isToCompare, isPolicyCover }) => [name, isToCompare === true, isPolicyCover === true])).toEqual([["SurveyYN", false, false], ["LegalYN", false, true]]);
  });

  it("are always in the open line when code moved others of the section", () => {
    const list = checklistOf(BOATS, rows(HULL, "C2 | Trailer cover required? | Yes/No | Yes | ", "C3 | Hull survey? | Yes/No | Yes | ", "C4 | Flares on board? | Yes/No | Yes | ", "C5 | Harbour name | Text | Yes | "));
    const { moves, stayed } = moveCovers(marina(SHOWN, [...covers().slice(0, 3), onCovers("SurveyYN", "Hull survey?"), FLARES, onCovers("HarbourName", "Harbour name", "Text")]), list);
    expect([moves.length, stayed.length]).toEqual([2, 3]);
    expect(stayed.some(({ isToCompare }) => isToCompare)).toBe(false);
  });

  it("are named, with the table, and nothing moves", () => {
    const build = built(onCovers("SurveyYN", SURVEY));
    const { build: after, moves, doubts, stayed } = moveCovers(build, listOf(ask(SURVEY)));
    expect({ moves, doubts }).toEqual({ moves: [], doubts: [] });
    expect(after).toBe(build);
    expect(stayed).toEqual([{ sectionId: "section-2", name: "SurveyYN", text: SURVEY, tableText: "Boats", isToCompare: true }]);
  });

  it("are a cover of the policy when they are a cover without an amount", () => {
    const text = "Legal costs cover required?";
    expect(moveCovers(built(onCovers("LegalYN", text)), listOf(ask(text))).stayed).toEqual([{ sectionId: "section-2", name: "LegalYN", text, tableText: "Boats", isPolicyCover: true }]);
  });

  it("are not named when the specification gives them to the policy", () => {
    expect(moveCovers(built(onCovers("SurveyYN", SURVEY)), listOf(ask(SURVEY, "Applies to the whole policy"))).stayed).toEqual([]);
  });

  it("are not named when the section built the table itself, or when the table is a grid", () => {
    const own = kennel({ operations: [boats(), q("HarbourName", "Harbour name")] });
    expect(moveCovers(own, checklistOf(`${BOATS}${rows("B4 | Harbour name | Text | Yes | ")}`)).stayed).toEqual([]);
    const grid = addTable("PageKennel", "Boats", [], { text: "Boats", controlType: "TableControl", columns: [column("BoatName", "Boat name")] });
    expect(moveCovers(marina([], [addPage("PageCovers", "Covers"), inTable, onCovers("SurveyYN", SURVEY)], [grid]), listOf(ask(SURVEY))).stayed).toEqual([]);
  });
});

describe("a cover with its sum insured in each item", () => {
  it("goes in the table, before the first column that depends on it, and the other covers stay", () => {
    const { build, moves, doubts } = moveCovers(marina(), checklist);
    expect(columnsOf(build)).toEqual(["BoatName", "HullYN", "HullSI", "TrailerYN", "TrailerValue"]);
    expect(fieldOf(build, "LegalYN")).toBeDefined();
    expect(fieldOf(build, "HullYN")).toBeUndefined();
    expect(fieldOf(build, "Boats_HullYN")).toMatchObject({ text: "Hull cover required?", controlType: "YesNo", required: true });
    expect(doubts).toEqual([]);
    expect(moves[0]).toEqual({ sectionId: "section-2", from: "HullYN", name: "Boats_HullYN", text: "Hull cover required?", tableText: "Boats", because: "Hull sum insured", isClear: false });
  });

  it("moves the conditions and the records of the section", () => {
    const { build } = moveCovers(marina(), checklist);
    expect(triggersOf(build, "Boats_HullSI")).toEqual([[["Boats_HullYN", "Yes"]]]);
    expect(conditionRecords(build).map(({ question, target, state }) => [question, target, state])).toEqual([["Boats_HullYN", "Boats_HullSI", "built"], ["Boats_TrailerYN", "Boats_TrailerValue", "built"]]);
    expect(conditionsOf(build)[0]!.conditions[0]).toMatchObject({ question: "Boats_HullYN" });
    const { state } = findSection(build, "section-2");
    expect(state.state === "built" && state.items).toContainEqual({ sectionId: "section-2", kind: "column", formName: "Boats", column: "HullYN", isMoved: true });
    expect(state.state === "built" && state.items.some((one) => one.kind === "question" && one.formName === "HullYN")).toBe(false);
    expect(compareBuild(checklist, build).flatMap(({ matches }) => matches).map(({ name }) => name)).toContain("Boats_HullYN");
    expect(compareBuild(checklist, build).flatMap(({ faults }) => faults).filter(({ kind }) => kind !== "required")).toEqual([]);
  });

  it("removes a page that the build added and that is now empty", () => {
    const list = checklistOf(BOATS, rows(HULL));
    const build = marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?")]);
    expect(pageIds(build)).toContain("PageCovers");
    const next = moveCovers(build, list).build;
    expect(pageIds(next)).not.toContain("PageCovers");
    expect(pageIds(next)).toContain("PageKennel");
  });

  it("moves when only the checklist gives the condition", () => {
    expect(movesOf(marina([]))).toEqual([["HullYN", "Boats_HullYN"], ["TrailerYN", "Boats_TrailerYN"]]);
  });

  it("changes nothing in a second run, and never changes its input", () => {
    const build = deepFreeze(marina());
    const once = moveCovers(build, checklist).build;
    const twice = moveCovers(once, checklist);
    expect(twice).toEqual({ build: once, moves: [], doubts: [], stayed: [{ sectionId: "section-2", name: "LegalYN", text: "Legal costs cover required?", tableText: "Boats", isPolicyCover: true }] });
    expect(twice.build).toBe(once);
  });

  it("moves a tick box, and a limit that is a list of amounts", () => {
    const list1 = checklistOf(rows("V1 | Registration | Text | Yes | ", "V2 | Tools limit | Dropdown | Conditional | £500, £1000"), rows("C1 | Tools in the vehicle | Checkbox | No | "));
    const vehicles = table("Vehicles", "Vehicle schedule", column("Reg", "Registration"), column("ToolsLimit", "Tools limit", "DropDown", list("£500", "£1000")));
    const build = kennel({ operations: [vehicles] }, { operations: [q("ToolsTick", "Tools in the vehicle", "CheckBox")], conditions: [when("ToolsTick", ["ticked"], "Vehicles_ToolsLimit")] });
    expect(movesOf(build, list1)).toEqual([["ToolsTick", "Vehicles_ToolsTick"]]);
  });
});

describe("a question that stays on its page", () => {
  // doubts has the reason of each doubt about the question. With none, the question stays in silence.
  const stays = (build: SpecBuild, list = checklist, ...doubts: string[]) => {
    const result = moveCovers(build, list);
    expect(result.moves.filter(({ from }) => from !== "TrailerYN")).toEqual([]);
    expect(result.doubts.filter(({ name }) => name !== "TrailerYN").map(({ why }) => why)).toEqual(doubts);
    return result;
  };

  it("shows a whole table, such as a question about claims", () => {
    const list = checklistOf(rows("K1 | Do you have any claims? | Yes/No | Yes | ", "K2 | Claims | Table | Conditional | Required if do you have any claims is yes"));
    const claims = table("Claims", "Claims", column("Date", "Date"), column("ClaimValue", "Value", "Money"));
    stays(kennel({ operations: [q("ClaimsYN", "Do you have any claims?", "YesNo"), claims], conditions: [when("ClaimsYN", ["Yes"], "Claims")] }), list);
    stays(kennel({ operations: [q("ClaimsYN", "Do you have any claims?", "YesNo"), claims], conditions: [when("ClaimsYN", ["Yes"], "Claims", "Claims_ClaimValue")] }), list);
  });

  it("controls the amount of a claim, which is not the amount of a cover", () => {
    const build = kennel({ operations: [q("ClaimsYN", "Do you have any claims?", "YesNo"), table("Claims", "Claims", column("Date", "Date"), column("Paid", "Claim value", "Money"))], conditions: [when("ClaimsYN", ["Yes"], "Claims_Paid")] });
    stays(build, checklistOf(rows("K1 | Do you have any claims? | Yes/No | Yes | ")));
  });

  it("controls no amount", () => {
    stays(marina([when("HullYN", ["Yes"], "Boats_Colour")], covers(), [boats(column("Colour", "Colour"))]), checklistOf(rows("B1 | Boat name | Text | Yes | "), COVERS));
  });

  it("controls the columns of two tables, or a question outside the table", () => {
    const other = table("Trailers", "Trailers", column("TrailerSI", "Trailer sum insured", "Money"));
    stays(marina([when("HullYN", ["Yes"], "Boats_HullSI", "Trailers_TrailerSI")], covers(), [boats(), other]), checklist, "used-elsewhere");
    stays(marina([when("HullYN", ["Yes"], "Boats_HullSI", "Surveyor")], covers(), [boats(), q("Surveyor", "Name of the surveyor")]), checklist, "used-elsewhere");
  });

  it("controls a question that the specification asks for and that the build does not have yet", () => {
    const list = checklistOf(BOATS, rows(HULL, "C9 | Mooring certificate number | Text | Conditional | Required if hull cover required is yes"));
    stays(marina([SHOWN[0]!], covers()), list, "missing-dependent");
  });

  it("has a condition of its own, or shows the amount for the answer No", () => {
    stays(marina([...SHOWN, when("LegalYN", ["Yes"], "HullYN")]), checklist, "used-elsewhere");
    stays(marina([when("HullYN", ["No"], "Boats_HullSI")]), checklistOf(rows("B1 | Boat name | Text | Yes | "), COVERS), "not-clear");
  });

  it("is not a Yes/No question, or controls a column of a TableControl", () => {
    stays(marina([when("HullYN", ["Full"], "Boats_HullSI")], [addPage("PageCovers", "Covers"), { ...onCovers("HullYN", "Hull cover", "DropDown"), question: { ...onCovers("HullYN", "Hull cover", "DropDown").question, ...list("Full", "None") } }]), checklistOf(BOATS, rows("C1 | Hull cover | Dropdown | Yes | Full, None")), "not-clear");
    const grid = addTable("PageKennel", "Boats", [], { text: "Boats", controlType: "TableControl", columns: [column("BoatName", "Boat name"), column("HullSI", "Hull sum insured", "Money")] });
    stays(marina([SHOWN[0]!], covers(), [grid]), checklist, "grid");
  });

  it.each([
    "One cover for the whole policy",
    "Applies at policy level",
    "One answer covers every boat",
    "Same for each boat",
    "One cover for the whole fleet",
    "Blanket cover",
    "Blanket basis for all boats",
    "Asked once",
    "Policy cover",
    "Flat premium, one cover for the whole policy",
    "Refer if selected: the cover is for the whole policy",
    "Policy-wide",
    "The sum insured is for all boats together",
    "One limit for the whole policy, not per boat",
  ])("is for the policy in the words of its row: %s", (words) => {
    const result = stays(marina(), checklistOf(BOATS, rows(`${HULL}${words}`, "C2 | Trailer cover required? | Yes/No | Yes | ")));
    expect(result.moves.map(({ from }) => from)).toEqual(["TrailerYN"]);
    expect(result.doubts).toEqual([]);
  });

  it("is for the policy in the text of the specification", () => {
    stays(marina(), checklistOf(BOATS, `These covers are for the whole policy.\n\n${COVERS}`));
    stays(marina(), checklistOf(BOATS, `Covers are chosen once for the policy.\n\n${COVERS}`));
    // Only the row and its section can make code silent.
    stays(marina(), checklistOf(`The hull cover is for the whole policy.\n\n${BOATS}`, COVERS), "words-differ");
  });
});

describe("the words of the specification", () => {
  const moveOf = (note: string, before = "") => moveCovers(marina(), checklistOf(BOATS, `${before}${rows(`${HULL}${note}`)}`)).moves.find(({ from }) => from === "HullYN");

  it.each(["Applies per boat", "Asked once for each boat", "One answer for each boat", "Asked for each boat, not for the whole policy"])("are clear for each item: %s", (note) => {
    expect(moveOf(note)).toMatchObject({ isClear: true });
  });

  it.each(["", "Refer if selected", "Per boat or for the whole policy", "A discount applies to the whole policy", "Asked for the policy term", "The premium is for the whole policy", "The same excess applies for each boat", "Same rate for each boat", "One deductible for all boats", "Maximum GBP 5m for the whole policy", "Selected once the survey is complete", "Blanket cover not available", "Selected per policy section", "This policy covers fire"])("are not clear, so the cover moves and the result says so: %s", (note) => {
    expect(moveOf(note)).toMatchObject({ isClear: false });
  });

  it("do not say the policy in a text about something else, or in the title of the section", () => {
    expect(moveOf("", "The questions are asked once the boats are entered.\n\n")).toMatchObject({ isClear: false });
    for (const title of ["Policy covers", "Optional policy covers"]) {
      const list1 = checklistOf(BOATS, rows(HULL));
      const titled = { sections: list1.sections.map((section) => (section.sectionId === "section-2" ? { ...section, title } : section)) };
      expect(moveCovers(marina([SHOWN[0]!]), titled).moves, title).toContainEqual(expect.objectContaining({ from: "HullYN", isClear: false }));
    }
  });

  it("in the note of the sum insured are about the amount", () => {
    const list1 = checklistOf(rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Conditional | Required if hull cover required is yes. Maximum GBP 5m for the policy. One limit for the whole policy."), rows(HULL));
    expect(movesOf(marina([SHOWN[0]!]), list1)).toContainEqual(["HullYN", "Boats_HullYN"]);
  });

  it("give a doubt when one sentence says each item and another one says the policy", () => {
    for (const note of ["Applies per boat. The cover is for the whole policy.", "Applies per boat. Maximum of one cover for the whole policy."]) {
      const { moves, doubts } = moveCovers(marina([SHOWN[0]!]), checklistOf(BOATS, rows(`${HULL}${note}`)));
      expect(moves).toEqual([]);
      expect(doubts).toMatchObject([{ name: "HullYN", tableText: "Boats", why: "words-differ" }]);
    }
  });

  it("about another cover have no effect", () => {
    expect(moveOf("", "The legal costs cover is for the whole policy.\n\n")).toBeDefined();
    expect(moveOf("", "All covers except hull are for the whole policy.\n\n")).toBeDefined();
  });
});

describe("a move that is not possible gives a doubt", () => {
  it("for a name that the table has, also with other capital letters", () => {
    for (const name of ["HullYN", "HULLYN"]) {
      const build = marina(SHOWN, covers(), [boats(column(name, "Hull type"))]);
      const { build: next, moves, doubts } = moveCovers(build, checklistOf(BOATS, COVERS));
      expect(moves.map(({ from }) => from)).toEqual(["TrailerYN"]);
      expect(doubts).toEqual([{ sectionId: "section-2", name: "HullYN", text: "Hull cover required?", tableText: "Boats", because: "Hull sum insured", why: "name-in-use" }]);
      expect(fieldOf(next, "HullYN")).toBeDefined();
    }
  });

  it("for a name that SchemeServe keeps", () => {
    const first = [table("ADGlass", "Boats", column("BoatName", "Boat name"), column("HullSI", "Hull sum insured", "Money"))];
    const build = marina([when("IfPresent", ["Yes"], "ADGlass_HullSI")], [addPage("PageCovers", "Covers"), onCovers("IfPresent", "Hull cover required?")], first);
    expect(moveCovers(build, checklistOf(BOATS, rows(HULL)))).toMatchObject({ build, moves: [], doubts: [{ name: "IfPresent", why: "name-reserved" }] });
  });

  it("for a table that asks the same question in other words, but not for another cover", () => {
    const build = marina(SHOWN, covers(), [boats(column("Hull", "Hull cover", "YesNo"))]);
    expect(moveCovers(build, checklist)).toMatchObject({ moves: [{ from: "TrailerYN" }], doubts: [{ name: "HullYN", why: "asked-there" }] });
    const list1 = checklistOf(BOATS, rows(HULL, "C2 | Extended hull cover required? | Yes/No | Yes | Applies per boat"));
    expect(movesOf(marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?"), onCovers("ExtendedYN", "Extended hull cover required?")]), list1)).toHaveLength(2);
  });

  it("for a table that asks the same question", () => {
    const build = marina(SHOWN, covers(), [boats(column("Hull", "Hull cover required?", "YesNo"))]);
    expect(moveCovers(build, checklist)).toMatchObject({ moves: [{ from: "TrailerYN" }], doubts: [{ name: "HullYN", why: "asked-there" }] });
  });
});

describe("an amount in other words", () => {
  const shows = (text: string, type = "Money", tableText = "Boats", note = "") =>
    moveCovers(marina([when("HullYN", ["Yes"], "Boats_Amount")], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?")], [table("Boats", tableText, column("BoatName", "Boat name"), column("Amount", text, type))]), checklistOf(rows("B1 | Boat name | Text | Yes | "), rows(`${HULL}${note}`)));

  it.each(["Hull SI", "Stock at risk", "Amount of contents", "Annual gross profit", "Annual rent", "Hull insured for", "Agreed hull valuation"])("gives a doubt and no move: %s", (text) => {
    expect(shows(text)).toMatchObject({ moves: [], doubts: [{ name: "HullYN", because: text, tableText: "Boats", why: "not-clear" }] });
  });

  it("gives nothing for the amount of a claim, or for a number that is not money", () => {
    expect(shows("Amount of the claim")).toMatchObject({ moves: [], doubts: [] });
    expect(shows("Amount paid", "Money", "Claims")).toMatchObject({ moves: [], doubts: [] });
    expect(shows("Number of crew", "Number")).toMatchObject({ moves: [], doubts: [] });
  });

  it("does not stop the move of a cover that the specification asks for each item", () => {
    expect(shows("Hull SI", "Money", "Boats", "Applies per boat")).toMatchObject({ moves: [{ from: "HullYN", isClear: true }], doubts: [] });
  });
});

describe("a cover in other words", () => {
  it("does not stop the move of the other covers, in each order", () => {
    const words = { HullYN: "Is hull cover required?", TrailerYN: "Trailer cover required?" };
    const list1 = checklistOf(rows(...BOATS.split("\n").slice(2, 5).map((row) => row.slice(2, -2)), "B4 | Tender value | Money | Conditional | Required if tender cover required is yes"), rows(HULL, "C2 | Trailer cover required? | Yes/No | Yes | ", "C4 | Tender cover required? | Yes/No | Yes | "));
    const reworded = onCovers("HullYN", words.HullYN);
    const others = [onCovers("TrailerYN", words.TrailerYN), onCovers("TenderYN", "Tender cover required?")];
    for (const order of [[reworded, ...others], [...others, reworded], [others[0]!, reworded, others[1]!]]) {
      const build = marina([...SHOWN, when("TenderYN", ["Yes"], "Boats_TenderValue")], [addPage("PageCovers", "Covers"), ...order], [boats(column("TenderValue", "Tender value", "Money"))]);
      const { build: next, moves, doubts } = moveCovers(build, list1);
      expect(doubts).toEqual([]);
      expect(moves.map(({ from }) => from).sort()).toEqual(["HullYN", "TenderYN", "TrailerYN"]);
      const matched = compareBuild(list1, next).flatMap(({ matches }) => matches).map(({ name }) => name);
      expect(matched).toEqual(expect.arrayContaining(["Boats_TrailerYN", "Boats_TenderYN"]));
    }
  });

  it("stays when the row that it can come from is for the policy", () => {
    const build = marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Is hull cover required?")]);
    expect(movesOf(build, checklistOf(BOATS, rows(`${HULL}One cover for the whole policy`)))).toEqual([]);
  });
});

describe("a cover that the specification gives to each item, with no sum insured", () => {
  const effects = (note: string) => checklistOf(BOATS, rows(`C1 | Accidental damage cover required? | Yes/No | Yes | ${note}`));
  const one = (first: object[] = [boats()], conditions: Reply["conditions"] = []) => marina(conditions, [addPage("PageCovers", "Covers"), onCovers("DamageYN", "Accidental damage cover required?")], first);
  const trailers = table("Trailers", "Trailers", column("Plate", "Plate"));

  it("goes at the end of the only MultiPage that has such items", () => {
    for (const first of [[boats()], [trailers, boats()]]) {
      const { build, moves, doubts } = moveCovers(one(first), effects("Applies per boat"));
      expect(doubts).toEqual([]);
      expect(moves).toEqual([{ sectionId: "section-2", from: "DamageYN", name: "Boats_DamageYN", text: "Accidental damage cover required?", tableText: "Boats", because: null, isClear: true }]);
      expect(columnsOf(build)?.at(-1)).toBe("DamageYN");
    }
  });

  it("stays with a doubt when the MultiPage is not clear", () => {
    expect(moveCovers(one([boats(), trailers]), effects("Applies per item"))).toMatchObject({ moves: [], doubts: [{ name: "DamageYN", tableText: null, why: "which-table" }] });
    expect(moveCovers(one(), effects("Applies per vessel"))).toMatchObject({ moves: [], doubts: [{ name: "DamageYN", why: "which-table" }] });
  });

  it("stays with a doubt when a question outside the table needs it", () => {
    expect(moveCovers(one([boats(), q("Surveyor", "Name of the surveyor")], [when("DamageYN", ["Yes"], "Surveyor")]), effects("Applies per boat"))).toMatchObject({ moves: [], doubts: [{ name: "DamageYN", why: "used-elsewhere" }] });
  });

  it("stays with a doubt when the note names the items of the table and code is not certain", () => {
    for (const note of ["Applies to all boats", "Boat level", "Must be asked per boat", "Rated per boat", "Required for all boats"]) expect(moveCovers(one(), effects(note)), note).toMatchObject({ moves: [], doubts: [{ name: "DamageYN", tableText: "Boats", because: null, why: "not-clear" }] });
    const legal = marina([], [addPage("PageCovers", "Covers"), onCovers("LegalYN", "Legal expenses required?")]);
    expect(moveCovers(legal, checklistOf(BOATS, rows("C1 | Legal expenses required? | Yes/No | Yes | Applies per boat")))).toMatchObject({ moves: [], doubts: [{ name: "LegalYN", why: "not-clear" }] });
  });

  it("goes in the only MultiPage when other covers of its section go there, also with another word for the items", () => {
    const list1 = checklistOf(BOATS, rows("C1 | Accidental damage cover required? | Yes/No | Yes | Applies per vessel", HULL));
    const pages = [addPage("PageCovers", "Covers"), onCovers("DamageYN", "Accidental damage cover required?"), onCovers("HullYN", "Hull cover required?")];
    const { build, moves, doubts } = moveCovers(marina([SHOWN[0]!], pages), list1);
    expect(moves.map(({ from }) => from).sort()).toEqual(["DamageYN", "HullYN"]);
    expect(doubts).toEqual([]);
    expect(moveCovers(build, list1)).toMatchObject({ build, moves: [], doubts: [] });
    expect(moveCovers(marina([SHOWN[0]!], pages, [boats(), trailers]), list1)).toMatchObject({ moves: [{ from: "HullYN" }], doubts: [{ name: "DamageYN", why: "which-table" }] });
  });

  it("stays with no doubt when the words are about something else", () => {
    for (const note of ["", "Applies per policy", "Applies per year", "Not asked per boat", "Refer all claims", "Must be yes for all boats", "All boats must be declared", "Include claims at all boats"]) expect(moveCovers(one(), effects(note)), note).toMatchObject({ moves: [], doubts: [] });
  });
});

describe("a question that is not a cover", () => {
  it.each([
    ["Is the proposer VAT registered?", "Trailer value"],
    ["Is this a fleet policy?", "Fleet value"],
    ["Machinery insurance required?", "Breakdown limit"],
    ["Include theft from vehicles?", "Tools value"],
    ["Do you need business interruption?", "Gross profit sum insured"],
  ])("stays with a doubt when an amount depends on it: %s", (text, amount) => {
    const build = kennel({ operations: [table("Boats", "Boats", column("BoatName", "Boat name"), column("Amount", amount, "Money"))] }, { operations: [q("AskedYN", text, "YesNo")], conditions: [when("AskedYN", ["Yes"], "Boats_Amount")] });
    expect(moveCovers(build, checklistOf(rows("B1 | Boat name | Text | Yes | "), rows(`P1 | ${text} | Yes/No | Yes | `)))).toMatchObject({ build, moves: [], doubts: [{ name: "AskedYN", because: amount, why: "not-clear" }] });
  });

  it("is a cover when it shares its subject with the amount, or when its section is about covers", () => {
    const build = (text: string, amount: string) => kennel({ operations: [table("Boats", "Boats", column("Amount", amount, "Money"))] }, { operations: [q("AskedYN", text, "YesNo")], conditions: [when("AskedYN", ["Yes"], "Boats_Amount")] });
    const listOf = (text: string) => checklistOf("Text.\n", rows(`P1 | ${text} | Yes/No | Yes | `));
    for (const text of ["Hull?", "Do you want hull cover on this policy?"]) expect(movesOf(build(text, "Hull sum insured"), listOf(text)), text).toHaveLength(1);
    const list1 = checklistOf("Text.\n", rows("P1 | Theft? | Yes/No | Yes | "));
    expect(movesOf(build("Theft?", "Outboard value"), list1)).toEqual([]);
    expect(movesOf(build("Theft?", "Outboard value"), { sections: list1.sections.map((section) => (section.sectionId === "section-2" ? { ...section, title: "Optional covers" } : section)) })).toHaveLength(1);
  });
});

it("a doubtful total outside the table that depends on the cover stops the move, with a doubt", () => {
  const list1 = checklistOf(BOATS, rows(HULL, "C5 | Total hull sum insured for the marina | Money | Conditional | Required if hull cover required is yes"));
  const build = marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?"), onCovers("MarinaTotal", "Total hull sum insured of all", "Money")]);
  expect(moveCovers(build, list1)).toMatchObject({ moves: [], doubts: [{ name: "HullYN", why: "unsure-dependent" }] });
});

it("a cover that the specification does not have stays, and its fault stays too", () => {
  const list1 = checklistOf(rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Yes | "), rows("P1 | Skipper | Text | Yes | "));
  const build = marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?"), onCovers("Skipper", "Skipper", "Text")]);
  const invented = (one: SpecBuild) => compareBuild(list1, one).flatMap(({ faults }) => faults).filter(({ kind }) => kind === "invented").map((fault) => "name" in fault && fault.name);
  expect(invented(build)).toContain("HullYN");
  const result = moveCovers(build, list1);
  expect(result).toMatchObject({ moves: [], doubts: [] });
  expect(invented(result.build)).toContain("HullYN");
});

it("a question with no row in the specification does not move, and it stays in its list", () => {
  const build = marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?"), onCovers("Skipper", "Skipper", "Text")]);
  const unsure = (one: SpecBuild, list: typeof checklist) => compareBuild(list, one).flatMap((section) => section.unsure).filter(({ built }) => built.some(({ text }) => text === "Hull cover required?"));
  const text = checklistOf(rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Yes | "), `Ask what the client needs.\n\n${rows("P1 | Skipper | Text | Yes | ")}`);
  expect(unsure(build, text)).toMatchObject([{ why: "unread-text", item: null }]);
  const result = moveCovers(build, text);
  expect(result).toMatchObject({ moves: [], doubts: [] });
  expect(unsure(result.build, text)).toHaveLength(1);
  // Code read no list in the section, so the question is in no other list.
  expect(moveCovers(build, checklistOf(BOATS, "Ask what the client needs.\n"))).toMatchObject({ moves: [], doubts: [{ name: "HullYN", why: "not-clear" }] });
});

it("a reworded cover in a MultiPage that can be empty is optional", () => {
  const list1 = checklistOf(`List the boats, if there are any.\n\n${BOATS}`, rows(HULL));
  const state = startCorrections(marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Is hull cover required?")]), list1);
  expect(state.moves).toMatchObject([{ name: "Boats_HullYN" }]);
  expect(fieldOf(state.build, "Boats_HullYN")).toMatchObject({ required: false });
  expect(state.required).toContainEqual(expect.objectContaining({ name: "Boats_HullYN", required: false }));
  expect(startCorrections(state.build, list1).required).toEqual([]);
});

it("a cover in a MultiPage that can be empty is optional", () => {
  const empty = checklistOf(`List the boats, if there are any.\n\n${BOATS}`, COVERS);
  const state = startCorrections(marina(), empty);
  expect(state.moves).toHaveLength(2);
  expect(fieldOf(state.build, "Boats_HullYN")).toMatchObject({ required: false });
  expect(state.kept).toContainEqual(expect.objectContaining({ name: "Boats_HullYN", reason: "table-can-be-empty" }));
});

describe("the correction", () => {
  const answer = (state: ReturnType<typeof startCorrections>, fields: object) => {
    const parsed = parseCorrectionReply(correction(fields));
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
    return recordCorrection(state, { reply: parsed.reply }, 1000);
  };

  it("moves the covers before the first compare, and sets required for the new place", () => {
    const state = startCorrections(marina(), checklist);
    expect(state.moves.map(({ name }) => name)).toEqual(["Boats_HullYN", "Boats_TrailerYN"]);
    expect(state.notMoved).toEqual([]);
    expect(state.next).toBeNull();
    expect(fieldOf(state.build, "Boats_HullYN")).toMatchObject({ required: true });
    expect(fieldOf(state.build, "Boats_HullSI")).toMatchObject({ required: true });
    expect(canCorrect(state)).toBe(false);
  });

  it("moves a cover after the call that builds its condition, and an earlier change of required follows", () => {
    // The words of the condition do not name the question as a whole, so only the reply can give the dependence.
    const bodies = [rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Conditional | Required where hull is covered"), rows(HULL)];
    const optional = { ...onCovers("HullYN", "Hull cover required?") };
    const first = table("Boats", "Boats", column("BoatName", "Boat name"), column("HullSI", "Hull sum insured", "Money"));
    let state = startCorrections(kennel({ operations: [first] }, { operations: [addPage("PageCovers", "Covers"), { ...optional, question: { ...optional.question, required: false } }] }), checklistOf(...bodies));
    expect(state.moves).toEqual([]);
    expect(state.required.map(({ name }) => name)).toContain("HullYN");
    expect(state.next).toEqual({ round: 1, sectionId: "section-1" });
    state = answer(state, { conditions: [when("HullYN", ["Yes"], "Boats_HullSI")] });
    expect(state.moves).toMatchObject([{ from: "HullYN", name: "Boats_HullYN" }]);
    expect(state.required.map(({ name }) => name)).toContain("Boats_HullYN");
    expect(state.required.map(({ name }) => name)).not.toContain("HullYN");
    expect(triggersOf(state.build, "Boats_HullSI")).toEqual([[["Boats_HullYN", "Yes"]]]);
    expect(state.next).toBeNull();
    // Another try keeps the list, and moves nothing again.
    expect(startCorrections(state.build, checklistOf(...bodies), state).moves).toEqual(state.moves);
  });

  it("corrects a moved question by the name of its column", () => {
    const list1 = checklistOf(BOATS, rows(HULL, "C3 | Skipper | Dropdown | Yes | Owner, Crew"));
    let state = startCorrections(marina([SHOWN[0]!], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?"), { ...onCovers("Skipper", "Skipper", "DropDown"), question: { ...onCovers("Skipper", "Skipper", "DropDown").question, ...list("Owner", "Friend") } }]), list1);
    // Trailer value has a condition on a cover that this specification does not have, so its section has a fault too.
    while (state.next !== null && state.next.sectionId !== "section-2") state = answer(state, {});
    state = answer(state, { questions: [version("Skipper", "Skipper", "DropDown", "Owner", "Crew")] });
    expect(state.corrected.map(({ id }) => id)).toContain("options:section-2/item:2");
    expect(columnsOf(state.build)).toContain("HullYN");
    expect(pageNames(state.build)).toEqual(["Boats"]);
  });
});

// A model read these questions in the text (slice 11 Task 35), so each check of a row of a table applies to them, and one more: the text must
// say that the covers are for each item.
describe("a cover whose amount names it in other words", () => {
  const IN_WORDS = rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Conditional | Required where hull cover selected", "B4 | Survey details | Table | Conditional | Required if survey declared");
  const list = checklistOf(IN_WORDS, rows(HULL));
  const build = marina([], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull cover required?")], [table("Boats", "Boats", column("BoatName", "Boat name", "Text", { required: true }), column("HullSI", "Hull sum insured", "Money"), column("Surveys", "Survey details: each survey of this boat", "TextArea"))]);

  it("gives a doubt with no condition in the build, and the correction then moves it", () => {
    const start = startCorrections(build, list);
    expect(start.notMoved).toMatchObject([{ name: "HullYN", why: "not-clear", because: "Hull sum insured" }]);
    expect(start.next).toMatchObject({ sectionId: "section-1" });
    const parsed = parseCorrectionReply(correction({ conditions: [when("HullYN", ["Yes"], "Boats_HullSI")] }));
    if (!parsed.ok) throw new Error("The reply is wrong.");
    const end = recordCorrection(start, { reply: parsed.reply }, 1000);
    expect(end.moves.map(({ from, name }) => [from, name])).toEqual([["HullYN", "Boats_HullYN"]]);
    expect(end.notMoved).toEqual([]);
  });
});

describe("a cover that a model read in the text", () => {
  const ASKED = "We ask if hull cover is required.";
  const EACH = "Cover is arranged boat by boat, with some optional covers at policy level where we say so.";
  const listed = (quote: string, text: string, fields: object = {}) => ({ quote, text, type: "yes/no", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
  const HULL_ITEM = listed("We ask if hull cover is required", "Hull cover required?");
  const moved = (text: string, questions = [HULL_ITEM], build = marina(), boatRows = BOATS) => {
    const sections = sectionsOf(boatRows, `${text}\n`);
    return moveCovers(build, withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions } }));
  };
  const whyOf = ({ doubts }: ReturnType<typeof moved>, name = "HullYN") => doubts.filter((one) => one.name === name).map(({ why }) => why);

  it("goes in the table when an amount depends on it and the text arranges the covers for each item", () => {
    const { build, moves } = moved(`${EACH} ${ASKED}`);
    expect(moves).toMatchObject([{ from: "HullYN", name: "Boats_HullYN", because: "Hull sum insured", isClear: false }]);
    expect(columnsOf(build)).toContain("HullYN");
    expect(moved(`Each cover is chosen for each boat. ${ASKED}`).moves).toHaveLength(1);
  });

  describe("with a question of its section on the page of the policy", () => {
    const SURVEY = "Is there a recent hull survey?";
    const SURVEY_ITEM = listed("Is there a recent hull survey", SURVEY);
    const withMore = (more: object[], conditions: Reply["conditions"] = [when("HullYN", ["Yes"], "SurveyYN")]) => marina([...SHOWN, ...(conditions ?? [])], [...covers(), ...more]);
    const survey = onCovers("SurveyYN", SURVEY);
    const text = `${EACH} ${ASKED} ${SURVEY}`;

    it("goes in the table together with the question that only it shows, with the condition", () => {
      const { build, moves, stayed } = moved(text, [HULL_ITEM, SURVEY_ITEM], withMore([survey]));
      expect(moves).toMatchObject([{ from: "HullYN", because: "Hull sum insured" }, { from: "SurveyYN", name: "Boats_SurveyYN", withCover: "Hull cover required?" }]);
      expect(conditionRecords(build).find(({ target }) => target === "Boats_SurveyYN")).toMatchObject({ question: "Boats_HullYN", answers: ["Yes"], state: "built" });
      expect(stayed.map(({ name }) => name)).not.toContain("SurveyYN");
    });

    it("also takes a question that depends on that question", () => {
      const date = listed("the date of the survey", "Date of the survey", { type: "date" });
      const build = withMore([survey, onCovers("SurveyDate", "Date of the survey", "DatePicker")], [when("HullYN", ["Yes"], "SurveyYN"), when("SurveyYN", ["Yes"], "SurveyDate")]);
      expect(moved(`${text} We ask for the date of the survey.`, [HULL_ITEM, SURVEY_ITEM, date], build).moves.map(({ from }) => from)).toEqual(["HullYN", "SurveyYN", "SurveyDate"]);
    });

    it.each([
      ["the text gives it to the policy", `${text} The recent hull survey is asked once for the policy.`, [HULL_ITEM, SURVEY_ITEM], [survey], undefined],
      ["the text has no such question", `${EACH} ${ASKED}`, [HULL_ITEM], [survey], undefined],
      ["it is another cover", `${text} We ask if salvage cover is required.`, [HULL_ITEM, listed("We ask if salvage cover is required", "Salvage cover required?")], [onCovers("SurveyYN", "Salvage cover required?")], undefined],
      ["another question of the policy also shows it", text, [HULL_ITEM, SURVEY_ITEM], [survey], [when("HullYN", ["Yes"], "SurveyYN"), when("LegalYN", ["Yes"], "SurveyYN")]],
    ] as const)("stays with a doubt when %s", (_name, words, questions, more, conditions) => {
      const { moves, doubts } = moved(words, [...questions], withMore([...more], conditions === undefined ? undefined : [...conditions]));
      expect(moves.map(({ from }) => from)).not.toContain("HullYN");
      expect(doubts.find(({ name }) => name === "HullYN")).toMatchObject({ why: "used-elsewhere", stops: { questions: [more[0]!.question.text], hasCondition: false } });
    });

    const FIVE = "Is there a hull survey of the last 5 years?";
    it.each([
      "The hull survey of the last 5 years is asked once for the policy.",
      "The survey is asked once for the policy.",
      "We need the hull survey of the last 5 years for the whole fleet.",
      "The hull survey of the last 5 years belongs to the policy, we think.",
      "We look at the hull survey of the last 5 years. It is asked one time.",
    ])("stays with a doubt when code cannot read with certainty that the text gives it to the policy: %s", (sentence) => {
      const { moves, doubts } = moved(`${EACH} ${ASKED} ${FIVE} ${sentence}`, [HULL_ITEM, listed("Is there a hull survey of the last 5 years", FIVE)], withMore([onCovers("SurveyYN", FIVE)]));
      expect(moves.map(({ from }) => from)).not.toContain("HullYN");
      expect(doubts.find(({ name }) => name === "HullYN")).toMatchObject({ why: "used-elsewhere", stops: { questions: [FIVE] } });
    });

    it.each(["Hull cover and trailer cover are optional. This is asked one time for the policy.", "We offer hull cover and trailer cover. It is asked once for the policy."])("stays with a doubt when the sentence before it names this cover and another question: %s", (words) => {
      const { moves, doubts } = moved(`${EACH} ${ASKED} ${words}`, [HULL_ITEM, listed("trailer cover", "Trailer cover required?")]);
      expect(moves.map(({ from }) => from)).not.toContain("HullYN");
      expect(doubts.find(({ name }) => name === "HullYN")).toMatchObject({ why: "words-differ" });
    });

    it.each([
      "The start date is asked once for the policy.",
      'Where there was no hull survey in the last 5 years, say "Please add one." For any claim, say "Please check that the claim is complete."',
    ])("goes in the table when only another subject has words for the policy: %s", (sentence) => {
      const { moves } = moved(`${EACH} ${ASKED} ${FIVE} ${sentence}`, [HULL_ITEM, listed("Is there a hull survey of the last 5 years", FIVE)], withMore([onCovers("SurveyYN", FIVE)]));
      expect(moves.map(({ from }) => from)).toEqual(["HullYN", "SurveyYN"]);
    });

    it.each([
      ["How many boats need hull cover?", "Number"],
      ["Hull value of all boats", "Money"],
      ["Does any boat have hull damage?", "YesNo"],
      ["Hull age of each of the boats", "Text"],
      ["Number of boats with a steel hull", "Number"],
      ["Which boats have a steel hull?", "Text"],
    ])("stays with a doubt when the question that needs it is about all the items: %s", (words, type) => {
      const asked = words.replace(/\?$/, "");
      const { moves, doubts } = moved(`${EACH} ${ASKED} ${asked}.`, [HULL_ITEM, listed(asked, words)], withMore([onCovers("SurveyYN", words, type)]));
      expect(moves.map(({ from }) => from)).not.toContain("HullYN");
      expect(doubts.find(({ name }) => name === "HullYN")).toMatchObject({ why: "used-elsewhere", stops: { questions: [words] } });
    });

    it("stays with a doubt when only the row of the specification says that the question is about all the items", () => {
      const { moves } = moved(`${EACH} ${ASKED} We ask for a survey of all the boats.`, [HULL_ITEM, listed("a survey of all the boats", "Survey of all the boats")], withMore([onCovers("SurveyYN", "Survey of the hull")], [when("HullYN", ["Yes"], "SurveyYN")]));
      expect(moves.map(({ from }) => from)).not.toContain("HullYN");
    });

    it("stays with a doubt when a total of the policy depends on it, and the total has no doubt about its place", () => {
      const hullSum = listed("Where hull cover is selected, we need the hull sum insured", "Hull sum insured", { type: "money", conditionQuote: "Where hull cover is selected" });
      const { moves, doubts } = moved(`${EACH} ${ASKED} Where hull cover is selected, we need the hull sum insured.`, [HULL_ITEM, hullSum], withMore([onCovers("TotalSI", "Total hull sum insured for all boats", "Money")], [when("HullYN", ["Yes"], "TotalSI")]), rows("B1 | Boat name | Text | Yes | "));
      expect(moves).toEqual([]);
      expect(doubts.map(({ name, why }) => [name, why])).toContainEqual(["HullYN", "used-elsewhere"]);
      expect(doubts.map(({ name }) => name)).not.toContain("TotalSI");
    });
  });

  it("goes there when the amount of the table has the word of its item", () => {
    const named = (amount: string) => marina([when("HullYN", ["Yes"], "Boats_HullSI")], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Hull")], [table("Boats", "Boats", column("BoatName", "Boat name"), column("HullSI", amount, "Money"))]);
    const hull = listed("We ask about hull", "Hull");
    for (const amount of ["Hull sum insured", "What is the hull sum insured for this boat?", "Hull sum insured of each boat"]) expect([amount, moved(`${EACH} We ask about hull.`, [hull], named(amount), rows("B1 | Boat name | Text | Yes | ")).moves.map(({ from }) => from)]).toEqual([amount, ["HullYN"]]);
  });

  it("also goes there when the build asks it in other words, and only one question can be it", () => {
    const other = moved(`${EACH} We ask if they want hull cover on the boat.`, [listed("We ask if they want hull cover on the boat", "Do they want hull cover?")]);
    expect(other.moves.map(({ from }) => from)).toEqual(["HullYN"]);
  });

  it("stays with a doubt when no words say that the covers are for each item", () => {
    for (const text of [ASKED, `Some optional covers are at policy level where we say so. ${ASKED}`, `Cover is not arranged boat by boat. ${ASKED}`, `The excess is set boat by boat. ${ASKED}`, `Trailer cover is arranged boat by boat. ${ASKED}`]) {
      const result = moved(text);
      expect([text, result.moves]).toEqual([text, []]);
      expect([text, whyOf(result)]).toEqual([text, ["not-clear"]]);
    }
  });

  it.each([
    "If the client has more than five boats, cover is arranged boat by boat.",
    "If the client has more than five boats,\ncover is arranged boat by boat.",
    "Is cover arranged boat by boat?",
    "In our old scheme, cover is arranged boat by boat.",
    "For marinas only, cover is arranged boat by boat.",
    "Cover is arranged boat by boat, but we do not want that here.",
    "Cover is arranged boat by boat if the client asks for it.",
    "Cover is arranged boat by boat, unless the fleet is large.",
    "Cover is arranged boat by boat or for the policy.",
    "Cover was arranged boat by boat.",
    "Covers aren't chosen for each boat.",
    "Each boat has its own cover note.",
    "Each boat must have cover.",
    "If the client has more than five boats, cover is chosen for each boat.",
    "If the client has more than five boats, hull cover is chosen for each boat.",
    "Is hull cover asked for each boat?",
    "In our old scheme, hull cover is asked per boat.",
  ])("stays with a doubt after: %s", (text) => {
    const result = moved(`${text} ${ASKED}`);
    expect([result.moves, whyOf(result)]).toEqual([[], ["not-clear"]]);
  });

  it.each([
    "Each boat has its own cover.",
    "Covers are chosen for each boat.",
    "The client chooses the covers separately for each boat.",
    "The broker selects cover for every boat.",
    "There is a separate cover for each boat.",
    "Insurance is taken per boat.",
    "Hull cover is asked for each boat.",
    "Cover is arranged individually, boat by boat.",
    "Cover is arranged boat by boat, and some covers are optional.",
  ])("goes in the table after: %s", (text) => {
    expect(moved(`${text} ${ASKED}`).moves.map(({ from }) => from)).toEqual(["HullYN"]);
  });

  it("says that the place is clear only for a sentence that names the cover", () => {
    const isClearAfter = (text: string) => moved(`${text} ${ASKED}`).moves.map(({ isClear }) => isClear);
    expect([isClearAfter("Hull cover is asked for each boat."), isClearAfter("Covers are chosen for each boat.")]).toEqual([[true], [false]]);
  });

  it("stays with a doubt when code refused the condition of the cover", () => {
    const result = moved("Cover is arranged boat by boat. Hull cover is offered if the boat is afloat in the season.", [listed("Hull cover is offered", "Hull cover required?", { conditionQuote: "when the boat is afloat", conditionQuestion: "Is the boat afloat?", conditionAnswers: ["Yes"] })]);
    expect([result.moves, whyOf(result)]).toEqual([[], ["used-elsewhere"]]);
  });

  it("does not take a sentence of another section that names the cover and the items for the place of the cover", () => {
    const sections = sectionsOf(BOATS, `${ASKED}\n`, "The schedule has one row for each boat with the hull cover.\n");
    const { moves, doubts } = moveCovers(marina(), withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions: [HULL_ITEM] } }));
    expect([moves, doubts.map(({ why }) => why)]).toEqual([[], ["not-clear"]]);
  });

  it("stays with a doubt when the list has a missing question that depends on it", () => {
    const more = rows("B1 | Boat name | Text | Yes | ", "B2 | Hull sum insured | Money | Conditional | Required if hull cover required is yes", "B4 | Name of the surveyor | Text | Conditional | Required if hull cover required is yes");
    for (const text of [ASKED, `${EACH} ${ASKED}`]) {
      const result = moved(text, [HULL_ITEM], marina(), more);
      expect(result.moves).toEqual([]);
      expect(whyOf(result)).toEqual(["missing-dependent"]);
    }
  });

  it("stays with a doubt when the words of a missing question name it, also when code is not certain of the condition", () => {
    const surveyor = listed("Where hull cover is selected, we need the name of the surveyor", "Name of the surveyor", { type: "text", conditionQuote: "Where hull cover is selected" });
    expect(whyOf(moved(`${EACH} ${ASKED} Where hull cover is selected, we need the name of the surveyor.`, [HULL_ITEM, surveyor]))).toEqual(["missing-dependent"]);
  });

  it("stays with a doubt when the text can limit when to ask it", () => {
    const item = listed("Hull cover is only available where the boat is moored", "Hull cover required?", { conditionQuote: "only available where the boat is moored" });
    expect(whyOf(moved(`${EACH} Hull cover is only available where the boat is moored.`, [item]))).toEqual(["used-elsewhere"]);
  });

  describe("when a correction call said which question asks for each cover", () => {
    const WANTED = "The broker then says which covers are wanted.";
    const SUMS = "Where hull cover is wanted we must have the hull sum insured, and where trailer cover is wanted the trailer value.";
    const cover = (text: string) => listed("The broker then says which covers are wanted", text);
    const amount = (quote: string, text: string, conditionQuote: string, requiredQuote: string) => listed(quote, text, { type: "money", required: "required", conditionQuote, requiredQuote });
    // The quote of the trailer value joins the clause of the other cover, or it does not.
    const WIDE = "we must have the hull sum insured, and where trailer cover is wanted the trailer value";
    const SAME: Readonly<Record<string, string>> = { "Hull cover (yes or no)": "HullYN", "Trailer cover (yes or no)": "TrailerYN" };
    const resultOf = (requiredQuote: string) => {
      const sections = sectionsOf(`${SUMS}\n`, `${EACH} ${WANTED}\n`);
      const reads = withTextReads(specChecklist(sections), sections, ["section-1", "section-2"], {
        "section-1": { questions: [amount("Where hull cover is wanted we must have the hull sum insured", "Hull sum insured", "Where hull cover is wanted", "we must have the hull sum insured"), amount("where trailer cover is wanted the trailer value", "Trailer value", "where trailer cover is wanted", requiredQuote)] },
        "section-2": { questions: [cover("Hull cover (yes or no)"), cover("Trailer cover (yes or no)")] },
      });
      const list = { sections: reads.sections.map((section) => ({ ...section, items: section.items.map((one) => (SAME[one.text] === undefined ? one : { ...one, sameAs: SAME[one.text]! })) })) };
      return moveCovers(marina(), list);
    };

    it.each([["wide", WIDE], ["narrow", "where trailer cover is wanted the trailer value"], ["empty", ""]])("moves both covers with a %s quote of the need", (_, quote) => {
      const { moves, doubts } = resultOf(quote);
      expect([moves.map(({ from }) => from), doubts]).toEqual([["HullYN", "TrailerYN"], []]);
    });
  });

  it("stays when the text gives it to the policy", () => {
    expect(moved(`${EACH} ${ASKED} Hull cover is for the whole policy.`).moves).toEqual([]);
  });

  describe("with only a general sentence as the sign", () => {
    // The amounts are on the page of the covers, with the cover.
    const amounts = [onCovers("HullSI", "Hull sum insured", "Money"), onCovers("HullExcess", "Hull excess for the sum insured", "Money")];
    const onPage = (conditions: Reply["conditions"] = [when("HullYN", ["Yes"], "HullSI"), when("HullYN", ["Yes"], "HullExcess")], more: object[] = amounts) =>
      marina(conditions, [...covers(), ...more], [table("Boats", "Boats", column("BoatName", "Boat name", "Text", { required: true }))]);
    const NAMES = rows("B1 | Boat name | Text | Yes | ");
    const placed = (text: string, build = onPage(), questions = [HULL_ITEM]) => moved(`${text} ${ASKED}`, questions, build, NAMES);

    it("moves the cover and each question that depends on it together", () => {
      const { build, moves } = placed(EACH);
      expect(columnsOf(build)).toEqual(["BoatName", "HullYN", "HullSI", "HullExcess"]);
      expect(moves).toMatchObject([
        { from: "HullYN", name: "Boats_HullYN", isClear: false },
        { from: "HullSI", name: "Boats_HullSI", withCover: "Hull cover required?" },
        { from: "HullExcess", name: "Boats_HullExcess", withCover: "Hull cover required?" },
      ]);
      expect(conditionRecords(build).map(({ question, target, state }) => [question, target, state])).toEqual([["Boats_HullYN", "Boats_HullSI", "built"], ["Boats_HullYN", "Boats_HullExcess", "built"]]);
      expect(triggersOf(build, "HullSI")).toEqual([]);
    });

    it("gives one doubt that names them all when one of them needs another question", () => {
      const build = onPage([when("HullYN", ["Yes"], "HullSI"), when("HullYN", ["Yes"], "HullExcess"), when("LegalYN", ["Yes"], "HullExcess")]);
      const { moves, doubts } = placed(EACH, build);
      expect(moves).toEqual([]);
      expect(doubts).toMatchObject([{ name: "HullYN", why: "used-elsewhere", isGeneral: true, dependents: ["Hull sum insured", "Hull excess for the sum insured"] }]);
      expect(doubts[0]).not.toHaveProperty("isPolicyCover");
    });

    it("gives a doubt for a cover with no amount, and for a cover with a limit only", () => {
      expect(placed(EACH, onPage([], [])).doubts).toMatchObject([{ name: "HullYN", why: "not-clear", dependents: [], isPolicyCover: true }]);
      const limit = onPage([when("HullYN", ["Yes"], "HullLimit")], [onCovers("HullLimit", "Limit of indemnity", "Money")]);
      expect(placed(EACH, limit)).toMatchObject({ moves: [], doubts: [{ name: "HullYN", why: "not-clear", dependents: ["Limit of indemnity"], isPolicyCover: true }] });
    });

    it("does not call a cover with an amount in other forms a cover of the policy", () => {
      const agreed = onPage([when("HullYN", ["Yes"], "Agreed")], [onCovers("Agreed", "Agreed hull value")]);
      const parts = onPage([when("HullYN", ["Yes"], "Parts")], [table("Parts", "Parts of the hull", column("Part", "Part"), column("Value", "Value of the part", "Money"))]);
      for (const build of [agreed, parts]) {
        const { doubts } = placed(EACH, build);
        expect(doubts.map(({ name }) => name)).toContain("HullYN");
        expect(doubts[0]).not.toHaveProperty("isPolicyCover");
      }
    });

    it("reads a question with no word for a cover as one, when the list has a cover beside it", () => {
      const legal = listed("They also say if they want legal costs", "Legal costs");
      const asked = (text: string) => onPage([], [onCovers("CostsYN", text)]);
      const doubtsOf = (text: string) => whyOf(placed(`${EACH} They also say if they want legal costs.`, asked(text), [HULL_ITEM, legal]), "CostsYN");
      expect([doubtsOf("Legal costs wanted?"), doubtsOf("Legal costs")]).toEqual([["not-clear"], ["not-clear"]]);
    });

    it("gives a doubt, and no move, when code cannot match the cover with one question of the list", () => {
      const build = marina([when("HullYN", ["Yes"], "HullSI")], [addPage("PageCovers", "Covers"), onCovers("HullYN", "Cover for the hull and the engine required?"), onCovers("HullSI", "Hull sum insured", "Money")], [table("Boats", "Boats", column("BoatName", "Boat name", "Text", { required: true }))]);
      expect(placed(EACH, build)).toMatchObject({ moves: [], doubts: [{ name: "HullYN", why: "not-clear", dependents: ["Hull sum insured"] }] });
    });

    it("does not give a doubt for a question about the past, or for a declaration", () => {
      const past = listed("Has cover been declined before", "Has cover been declined before?");
      const accepts = listed("The client accepts that cover has limits", "The client accepts that cover has limits");
      const build = onPage([], [onCovers("PastYN", "Has cover been declined before?"), onCovers("AcceptYN", "The client accepts that cover has limits")]);
      const { doubts } = placed(`${EACH} Has cover been declined before? The client accepts that cover has limits.`, build, [HULL_ITEM, past, accepts]);
      expect(doubts.map(({ name }) => name)).toEqual(["HullYN"]);
    });

    it("gives a doubt when no table, or more than one, has the items", () => {
      expect(placed("Cover is arranged berth by berth.").doubts).toMatchObject([{ name: "HullYN", why: "which-table", tableText: null }]);
    });

    it("is silent with no general sentence, and when the text gives the cover to the policy", () => {
      for (const text of ["We cover boats.", `${EACH} Hull cover is for the whole policy.`]) expect(placed(text)).toMatchObject({ moves: [], doubts: [] });
    });
  });
});

// "whether the boat is laid up" asks about one item, and the set has one table with these items (slice 11 Task 35).
describe("a question whose words ask about one item", () => {
  const listed = (quote: string, text: string, fields: object = {}) => ({ quote, text, type: "yes/no", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "", ...fields });
  const LAID_UP = "Is the boat laid up for repairs?";
  const WORDS = "We need to know whether the boat is laid up for repairs, and a yes should bring up more questions. The broker has to describe the repairs, and give us the cost of the repairs.";
  const QUOTE = "We need to know whether the boat is laid up for repairs";
  const FOLLOWERS = [listed("The broker has to describe the repairs", "Describe the repairs", { type: "text area" }), listed("give us the cost of the repairs", "Cost of the repairs", { type: "money" })];
  const onPage = (text = LAID_UP) => [addPage("PageCovers", "Repairs"), onCovers("LaidUpYN", text), onCovers("RepairText", "Describe the repairs", "TextArea"), onCovers("RepairCost", "What is the cost of the repairs?", "Money")];
  const SHOWS = [when("LaidUpYN", ["Yes"], "RepairText"), when("LaidUpYN", ["Yes"], "RepairCost")];
  const placed = (text: string, questions: object[], build = marina(SHOWS, onPage())) => {
    const sections = sectionsOf(rows("B1 | Boat name | Text | Yes | "), `${text}\n`);
    return moveCovers(build, withTextReads(specChecklist(sections), sections, ["section-2"], { "section-2": { questions } } as Parameters<typeof withTextReads>[3]));
  };

  it("goes in the table with the questions that only its answer shows, and with their conditions", () => {
    const { build, moves } = placed(WORDS, [listed(QUOTE, LAID_UP), ...FOLLOWERS]);
    expect(moves).toMatchObject([
      { from: "LaidUpYN", name: "Boats_LaidUpYN", tableText: "Boats", isClear: true, named: QUOTE },
      { from: "RepairText", name: "Boats_RepairText", withCover: LAID_UP },
      { from: "RepairCost", name: "Boats_RepairCost", withCover: LAID_UP },
    ]);
    expect(columnsOf(build)).toEqual(expect.arrayContaining(["LaidUpYN", "RepairText", "RepairCost"]));
    expect(conditionRecords(build).filter(({ target }) => target.startsWith("Boats_Repair"))).toMatchObject([{ question: "Boats_LaidUpYN", answers: ["Yes"], state: "built" }, { question: "Boats_LaidUpYN", answers: ["Yes"], state: "built" }]);
  });

  const alone = (quote: string, text: string, more = "", first?: object[]) => placed(`${quote}. ${more}`, [listed(quote, text)], marina([], [addPage("PageCovers", "Repairs"), onCovers("LaidUpYN", text)], first)).moves.map(({ from }) => from);

  it.each([
    ["with this", "Ask whether this boat is laid up", "Is this boat laid up?"],
    ["with each", "We ask if each boat has an alarm", "Does each boat have an alarm?"],
    ["as a question", "Is the boat used for hire", "Is the boat used for hire?"],
  ])("goes in the table %s", (_name, quote, text) => {
    expect(alone(quote, text)).toEqual(["LaidUpYN"]);
  });

  it.each([
    ["the item is a part of another name", "We ask whether the boat owner is a member of a club", "Is the boat owner a member of a club?", ""],
    ["another thing is the subject", "We ask whether the proposer has sold the boat", "Has the proposer sold the boat?", ""],
    ["the words name a second thing", "We ask whether the boat is moored beside the house", "Is the boat moored beside the house?", ""],
    ["the words name the proposer", "We ask whether the boat is lent by the proposer", "Is the boat lent by the proposer?", ""],
    ["the words name all the items", "We ask whether the boats are laid up", "Are the boats laid up?", ""],
    ["the item is another one", "We ask whether the trailer is locked", "Is the trailer locked?", ""],
    ["the text gives it to the policy", "We ask whether the boat is laid up", "Is the boat laid up?", "This is asked once for the policy."],
  ])("stays when %s", (_name, quote, text, more) => {
    expect(alone(quote, text, more)).toEqual([]);
  });

  // The quote can hold more than one question, and only one of them is about the item.
  it.each([
    ["Ask if the boat is let and for a list of past insurers", "List of past insurers"],
    ["We ask whether the boat is let and for how long cover is needed", "How long is cover needed?"],
    ["We ask whether the boat has a claim and for the total of claims", "Total of claims"],
    ["If the boat is let, we ask for the income from let homes", "Income from let homes"],
  ])("stays when its quote asks about the item in another part: %s", (quote, text) => {
    expect(alone(quote, text)).toEqual([]);
  });

  it("goes in the table when its quote holds a second question, and its own text is about the item", () => {
    expect(alone("Ask if the boat is let and for a list of past insurers", "Is the boat let?")).toEqual(["LaidUpYN"]);
  });

  it("stays when two tables have such items, and when the table is not a MultiPage", () => {
    const quote = "We ask whether the boat is laid up";
    expect(alone(quote, "Is the boat laid up?", "", [boats(), table("OldBoats", "Boats", column("OldName", "Old name"))])).toEqual([]);
    expect(alone(quote, "Is the boat laid up?", "", [addTable("PageKennel", "Boats", [], { text: "Boats", controlType: "TableControl", columns: [column("BoatName", "Boat name")] })])).toEqual([]);
  });

  it("stays when a question of the policy also shows a question that depends on it", () => {
    const build = marina([...SHOWS, when("LegalYN", ["Yes"], "RepairText")], [...onPage(), onCovers("LegalYN", "Legal costs cover required?")]);
    expect(placed(WORDS, [listed(QUOTE, LAID_UP), ...FOLLOWERS], build).moves).toEqual([]);
  });
});

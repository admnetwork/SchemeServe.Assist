import { describe, expect, it } from "vitest";
import { checklistOf, correction, fieldOf, kennel, list, pageNames, q, rows, triggersOf, version, when, type Reply } from "../../../test/spec-kennel";
import { deepFreeze } from "../../../test/deep-freeze";
import { addPage, addTable, item } from "../../../test/spec-build";
import { conditionRecords, conditionsOf, findSection, type SpecBuild } from "./spec-build";
import { compareBuild } from "./spec-compare";
import { parseCorrectionReply } from "./spec-correct";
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
    expect(twice).toEqual({ build: once, moves: [], doubts: [] });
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
  const stays = (build: SpecBuild, list = checklist) => {
    const result = moveCovers(build, list);
    expect(result.moves.filter(({ from }) => from !== "TrailerYN")).toEqual([]);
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
    stays(marina([when("HullYN", ["Yes"], "Boats_HullSI", "Trailers_TrailerSI")], covers(), [boats(), other]));
    stays(marina([when("HullYN", ["Yes"], "Boats_HullSI", "Surveyor")], covers(), [boats(), q("Surveyor", "Name of the surveyor")]));
  });

  it("controls a question that the specification asks for and that the build does not have yet", () => {
    const list = checklistOf(BOATS, rows(HULL, "C9 | Mooring certificate number | Text | Conditional | Required if hull cover required is yes"));
    stays(marina([SHOWN[0]!], covers()), list);
  });

  it("has a condition of its own, or shows the amount for the answer No", () => {
    stays(marina([...SHOWN, when("LegalYN", ["Yes"], "HullYN")]));
    stays(marina([when("HullYN", ["No"], "Boats_HullSI")]), checklistOf(rows("B1 | Boat name | Text | Yes | "), COVERS));
  });

  it("is not a Yes/No question, or controls a column of a TableControl", () => {
    stays(marina([when("HullYN", ["Full"], "Boats_HullSI")], [addPage("PageCovers", "Covers"), { ...onCovers("HullYN", "Hull cover", "DropDown"), question: { ...onCovers("HullYN", "Hull cover", "DropDown").question, ...list("Full", "None") } }]), checklistOf(BOATS));
    const grid = addTable("PageKennel", "Boats", [], { text: "Boats", controlType: "TableControl", columns: [column("BoatName", "Boat name"), column("HullSI", "Hull sum insured", "Money")] });
    stays(marina([SHOWN[0]!], covers(), [grid]));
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
    stays(marina(), checklistOf(`The hull cover is for the whole policy.\n\n${BOATS}`, COVERS));
  });
});

describe("the words of the specification", () => {
  const moveOf = (note: string, before = "") => moveCovers(marina(), checklistOf(BOATS, `${before}${rows(`${HULL}${note}`)}`)).moves.find(({ from }) => from === "HullYN");

  it.each(["Applies per boat", "Asked once for each boat", "One answer for each boat", "Asked for each boat, not for the whole policy"])("are clear for each item: %s", (note) => {
    expect(moveOf(note)).toMatchObject({ isClear: true });
  });

  it.each(["", "Refer if selected", "Per boat or for the whole policy", "A discount applies to the whole policy", "Asked for the policy term", "The premium is for the whole policy", "This policy covers fire"])("are not clear, so the cover moves and the result says so: %s", (note) => {
    expect(moveOf(note)).toMatchObject({ isClear: false });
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

  it("for a table that asks the same question", () => {
    const build = marina(SHOWN, covers(), [boats(column("Hull", "Hull cover required?", "YesNo"))]);
    expect(moveCovers(build, checklist)).toMatchObject({ moves: [{ from: "TrailerYN" }], doubts: [{ name: "HullYN", why: "asked-there" }] });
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

  it("stays with no doubt when the words are about something else", () => {
    for (const note of ["", "Applies per policy", "Applies per year", "Rated per boat", "Not asked per boat"]) expect(moveCovers(one(), effects(note)), note).toMatchObject({ moves: [], doubts: [] });
  });
});

describe("a question that is not a cover", () => {
  it.each([
    ["Is the proposer VAT registered?", "Trailer value"],
    ["Is this a fleet policy?", "Fleet value"],
  ])("stays also when an amount depends on it: %s", (text, amount) => {
    const build = kennel({ operations: [table("Boats", "Boats", column("BoatName", "Boat name"), column("Amount", amount, "Money"))] }, { operations: [q("AskedYN", text, "YesNo")], conditions: [when("AskedYN", ["Yes"], "Boats_Amount")] });
    expect(moveCovers(build, checklistOf(rows("B1 | Boat name | Text | Yes | "), rows(`P1 | ${text} | Yes/No | Yes | `)))).toMatchObject({ build, moves: [], doubts: [] });
  });

  it("is a cover when it shares its subject with the amount, or when its section is about covers", () => {
    const build = (text: string, amount: string) => kennel({ operations: [table("Boats", "Boats", column("Amount", amount, "Money"))] }, { operations: [q("AskedYN", text, "YesNo")], conditions: [when("AskedYN", ["Yes"], "Boats_Amount")] });
    expect(movesOf(build("Hull?", "Hull sum insured"), checklistOf("Text.\n", "Text.\n"))).toHaveLength(1);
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

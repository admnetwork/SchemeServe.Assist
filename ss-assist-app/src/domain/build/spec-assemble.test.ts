import { describe, expect, it } from "vitest";
import { addColumns, addPage, addQuestion, addTable, item } from "../../../test/spec-build";
import { newSchemeSet } from "./new-scheme-set";
import { conditionRecords, findSection, parseSectionReply, startBuild, type SectionOutcome, type SpecBuild } from "./spec-build";
import { compareBuild } from "./spec-compare";
import { specChecklist } from "./spec-checklist";
import { startCorrections } from "./spec-correct-loop";
import { draftBuild, endedWell, placeOf, sectionsToRun, startDraft, waitsFor, withOutcome, type SpecDraft } from "./spec-assemble";
import { planNeeds } from "./spec-schedule";
import { specSections } from "./spec-sections";
import type { SpecPlan } from "./spec-plan";

// The build of sections that run at the same time (slice 11 Task 39). Synthetic values only.

type Reply = { operations?: object[]; conditions?: object[]; notBuilt?: string | null };
const good = (reply: Reply): SectionOutcome => {
  const parsed = parseSectionReply({ operations: [], conditions: [], notBuilt: null, ...reply });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return { reply: parsed.reply };
};
const lost: SectionOutcome = { failure: { kind: "call-failed", error: "unavailable" } };
const when = (question: string, answers: string[], ...show: string[]) => ({ show, question, test: "is", answers });
const yes = { controlType: "YesNoDropDown" };

// Each page is a title with its sections. A section has the numbers of the sections that it needs.
function planOf(...pages: [string, Record<number, number[]>][]): SpecPlan {
  const id = (n: number | string) => `section-${n}`;
  return {
    pages: pages.map(([title, sections]) => ({ title, sectionIds: Object.keys(sections).map(id) })),
    notUsed: [],
    needs: Object.fromEntries(pages.flatMap(([, sections]) => Object.entries(sections).map(([n, needs]) => [id(n), needs.map(id)]))),
  };
}
const draftOf = (plan: SpecPlan, options: Parameters<typeof startDraft>[2] = {}) => startDraft(startBuild(newSchemeSet(), plan.pages), planNeeds(plan), options);
const record = (draft: SpecDraft, outcomes: Record<number, SectionOutcome>, order = Object.keys(outcomes).map(Number)) => order.reduce((next, n) => withOutcome(next, `section-${n}`, outcomes[n]!), draft);

function orders<T>(items: readonly T[]): T[][] {
  return items.length < 2 ? [[...items]] : items.flatMap((one, index) => orders([...items.slice(0, index), ...items.slice(index + 1)]).map((rest) => [one, ...rest]));
}
const stateOf = (build: SpecBuild, n: number) => findSection(build, `section-${n}`).state;
const pagesOf = ({ set }: SpecBuild) => Object.fromEntries(set.questionPages.filter(({ questions }) => questions.length > 0).map(({ questionPageId, questions }) => [questionPageId, questions.map(({ formName, columns }) => (columns.length === 0 ? formName : `${formName}: ${columns.map((column) => column.formName).join(" ")}`))]));

const PLAN = planOf(["Owner", { 1: [] }], ["Pens", { 2: [], 3: [] }], ["Cover", { 4: [2] }], ["Claims", { 5: [] }]);
// Sections 2 and 3 are on one new page and each adds it. Sections 1, 3, and 5 pick the name NotesText. Section 4 needs the
// table of section 2, and its condition is on the answer of a question that it cannot see.
const OUTCOMES: Record<number, SectionOutcome> = {
  1: good({ operations: [addPage("PageOwner", "Owner"), addQuestion("PageOwner", "OwnerName"), addQuestion("PageOwner", "NotesText", { text: "Notes about the owner" })] }),
  2: good({ operations: [addPage("PagePens", "Pens"), addTable("PagePens", "Pens", ["Size", "Heated"])] }),
  3: good({ operations: [addPage("Page4", "Pens"), addQuestion("Page4", "FenceYN", yes), addQuestion("Page4", "NotesText", { text: "Notes about the fence" })], conditions: [when("FenceYN", ["Yes"], "NotesText")] }),
  4: good({ operations: [addPage("Page4", "Cover"), addQuestion("Page4", "Injury"), addColumns("Pens", "FireCover")], conditions: [when("ClaimsYN", ["Yes"], "Injury")] }),
  5: good({ operations: [addPage("Page4", "Claims"), addQuestion("Page4", "ClaimsYN", yes), addQuestion("Page4", "NotesText", { text: "Notes about the claims" })], conditions: [when("ClaimsYN", ["Yes"], "NotesText")] }),
};

describe("the build of sections that run at the same time", () => {
  it("is the same for each order of arrival", () => {
    const first = draftBuild(record(draftOf(PLAN), OUTCOMES));
    for (const n of [1, 2, 3, 4, 5]) expect(stateOf(first, n).state, String(n)).toBe("built");
    const all = orders([1, 2, 3, 4, 5]);
    expect(all).toHaveLength(120);
    for (const order of all) expect(draftBuild(record(draftOf(PLAN), OUTCOMES, order)), order.join()).toEqual(first);
  });

  it("is the same after each step, also when the build so far was read before", () => {
    const first = draftBuild(record(draftOf(PLAN), OUTCOMES));
    let draft = draftOf(PLAN);
    for (const n of [5, 3, 1, 2, 4]) {
      draft = withOutcome(draft, `section-${n}`, OUTCOMES[n]!);
      draftBuild(draft);
    }
    expect(draftBuild(draft)).toEqual(first);
  });

  it("makes a new page of the plan one time, and gives a page id that is in use another one", () => {
    const build = draftBuild(record(draftOf(PLAN), OUTCOMES));
    expect(build.set.questionPages.map(({ pageTitle }) => pageTitle).filter((title) => ["Owner", "Pens", "Cover", "Claims"].includes(title ?? ""))).toEqual(["Owner", "Pens", "Cover", "Claims"]);
    expect(new Set(build.set.questionPages.map(({ questionPageId }) => questionPageId)).size).toBe(build.set.questionPages.length);
    expect(pagesOf(build)).toMatchObject({ PageOwner: ["OwnerName", "NotesText"], PagePens: ["Pens: Size Heated FireCover", "FenceYN", "NotesText2"] });
  });

  it("gives a later section with the same name a free name, with its conditions, and keeps each question", () => {
    const build = draftBuild(record(draftOf(PLAN), OUTCOMES));
    const texts = build.set.questionPages.flatMap(({ questions }) => questions.map(({ text }) => text));
    for (const text of ["owner", "fence", "claims"]) expect(texts).toContain(`Notes about the ${text}`);
    expect(stateOf(build, 3)).toMatchObject({ joined: [{ kind: "renamed", from: "NotesText", to: "NotesText2", text: "Notes about the fence" }] });
    expect(stateOf(build, 5)).toMatchObject({ joined: [{ kind: "renamed", from: "NotesText", to: "NotesText3" }] });
    expect(conditionRecords(build).map(({ target, question, state }) => [target, question, state])).toEqual([
      ["NotesText2", "FenceYN", "built"],
      ["Injury", "ClaimsYN", "built"],
      ["NotesText3", "ClaimsYN", "built"],
    ]);
  });

  it("keeps the end of a name that says yes or no", () => {
    const both = good({ operations: [addQuestion("Page1", "HeatedYN", { ...yes, text: "Is the office heated?" })] });
    const build = draftBuild(record(draftOf(planOf(["Client Details", { 1: [], 2: [] }])), { 1: both, 2: good({ operations: [addQuestion("Page1", "HeatedYN", { ...yes, text: "Is the pen heated?" })] }) }));
    expect(pagesOf(build).Page1).toEqual(["HeatedYN", "Heated2YN"]);
  });

  it("follows a name that changed because of a section that the caller never saw", () => {
    // Section 3 needs the table of section 2. Section 1 has another table with that name, and it is first in the plan.
    const plan = planOf(["Owner", { 1: [] }], ["Pens", { 2: [], 3: [2] }]);
    const table = (text: string, ...columns: string[]) => addTable("PageX", "Items", columns, { text });
    const outcomes = {
      1: good({ operations: [addPage("PageX", "Owner"), table("Vans", "Plate")] }),
      2: good({ operations: [addPage("PageX", "Pens"), table("Pens", "Size")] }),
      3: good({ operations: [addColumns("Items", "Roof"), addQuestion("PageX", "RoofNote")], conditions: [when("Items_Roof", ["Tin"], "RoofNote")] }),
    };
    const first = draftBuild(record(draftOf(plan), outcomes));
    expect(pagesOf(first)).toMatchObject({ PageX: ["Items: Plate"], PagePens: ["Items2: Size Roof", "RoofNote"] });
    expect(conditionRecords(first)[0]).toMatchObject({ target: "RoofNote", question: "Items2_Roof" });
    for (const order of orders([1, 2, 3])) expect(draftBuild(record(draftOf(plan), outcomes, order))).toEqual(first);
  });

  // The columns have the order of the plan too, as each item of a list.
  it("builds a section after its need, also when the need is later in the plan, and keeps the order of the plan on a page", () => {
    const plan = planOf(["Pens", { 1: [2], 2: [] }]);
    const build = draftBuild(record(draftOf(plan), { 1: good({ operations: [addColumns("Pens", "Fire"), addQuestion("PagePens", "Injury")] }), 2: good({ operations: [addTable("PagePens", "Pens", ["Size"])] }) }));
    expect(pagesOf(build).PagePens).toEqual(["Injury", "Pens: Fire Size"]);
  });

  it("gives two columns of one table that pick the same name two names", () => {
    const plan = planOf(["Pens", { 1: [], 2: [1], 3: [1] }]);
    const column = (text: string) => ({ op: "add-columns", formName: "Pens", columns: [item("Cover", { text })] });
    const build = draftBuild(record(draftOf(plan), { 1: good({ operations: [addTable("PagePens", "Pens", ["Size"])] }), 2: good({ operations: [column("Fire cover")] }), 3: good({ operations: [column("Theft cover")] }) }));
    expect(pagesOf(build).PagePens).toEqual(["Pens: Size Cover Cover2"]);
  });

  it("does not fail a section for an answer that another section added to the same list", () => {
    const plan = planOf(["Pens", { 1: [], 2: [1], 3: [1] }]);
    const option = { op: "add-option", formName: "Kind", option: { key: "Cat", value: "Cat" } };
    const build = draftBuild(record(draftOf(plan), { 1: good({ operations: [addQuestion("PagePens", "Kind", { controlType: "DropDown", options: [{ key: "Dog", value: "Dog" }] })] }), 2: good({ operations: [option] }), 3: good({ operations: [option, addQuestion("PagePens", "Other")] }) }));
    expect(stateOf(build, 3).state).toBe("built");
    expect(build.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Kind")?.options?.map(({ value }) => value)).toEqual(["Dog", "Cat"]);
  });
});

describe("one question that two sections build", () => {
  const plan = planOf(["Owner", { 1: [] }], ["Staff", { 2: [] }]);
  const staff = (text: string) => addQuestion("PageAny", "StaffYN", { ...yes, text, required: true });
  const outcomes = {
    1: good({ operations: [addPage("PageAny", "Owner"), staff("Do you have staff?")] }),
    2: good({ operations: [addPage("PageAny", "Staff"), staff("Do you have staff? "), addQuestion("PageAny", "StaffPay")], conditions: [when("StaffYN", ["Yes"], "StaffPay")] }),
  };

  it("is there two times, says that the other section asks it too, and each condition uses the one of its own section", () => {
    const build = draftBuild(record(draftOf(plan), outcomes));
    expect(pagesOf(build)).toMatchObject({ PageAny: ["StaffYN"], PageStaff: ["Staff2YN", "StaffPay"] });
    expect(stateOf(build, 2)).toMatchObject({ state: "built", joined: [{ kind: "renamed", from: "StaffYN", to: "Staff2YN", text: "Do you have staff?", alsoIn: "section-1" }] });
    expect(conditionRecords(build)).toMatchObject([{ target: "StaffPay", question: "Staff2YN", state: "built" }]);
  });

  it("does not say so when only the system name is the same", () => {
    const build = draftBuild(record(draftOf(plan), { ...outcomes, 2: good({ operations: [addPage("PageAny", "Staff"), staff("Is the staff trained?")] }) }));
    expect(stateOf(build, 2)).toMatchObject({ joined: [{ kind: "renamed", to: "Staff2YN" }] });
    expect(JSON.stringify(stateOf(build, 2))).not.toContain("alsoIn");
  });

  it("keeps the two sums of two covers with the same words, each with its own condition", () => {
    const covers = planOf(["Fire", { 1: [] }], ["Theft", { 2: [] }]);
    const cover = (page: string, name: string) => good({ operations: [addQuestion(page, name, { ...yes, text: name }), addQuestion(page, "SumInsured", { text: "Sum insured", controlType: "Money" })], conditions: [when(name, ["Yes"], "SumInsured")] });
    const build = draftBuild(record(draftOf(covers), { 1: cover("PageFire", "FireYN"), 2: cover("PageTheft", "TheftYN") }));
    expect(pagesOf(build)).toMatchObject({ PageFire: ["FireYN", "SumInsured"], PageTheft: ["TheftYN", "SumInsured2"] });
    expect(conditionRecords(build)).toMatchObject([{ target: "SumInsured", question: "FireYN", state: "built" }, { target: "SumInsured2", question: "TheftYN", state: "built" }]);
  });

  it("never changes when a question of a section that it did not see shows", () => {
    const hidden = draftBuild(record(draftOf(plan), { ...outcomes, 2: good({ operations: [addPage("PageAny", "Staff"), addQuestion("PageAny", "TradeYN", yes), staff("Do you have staff?")], conditions: [when("TradeYN", ["Yes"], "StaffYN")] }) }));
    expect(conditionRecords(hidden)).toMatchObject([{ target: "Staff2YN", question: "TradeYN", state: "built" }]);
    // The reply names a question that the section did not build and did not see.
    const guessed = draftBuild(record(draftOf(plan), { ...outcomes, 2: good({ operations: [addQuestion("PageStaff", "TradeYN", yes)], conditions: [when("TradeYN", ["Yes"], "StaffYN")] }) }));
    expect(conditionRecords(guessed)).toMatchObject([{ question: "TradeYN", state: "not-built" }]);
    for (const { set } of [hidden, guessed]) expect(set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).map(({ targetQuestion }) => targetQuestion)).not.toContain("StaffYN");
  });

  const rows = "| Ref | Question | Answer type | Required |\n| --- | --- | --- | --- |\n| A1 | Do you have staff? | Yes/No | Yes |\n";
  it.each([
    ["the first section", `1. Owner\n${rows}2. Staff\nAbout the staff.\n`],
    ["the second section", `1. Owner\nAbout the owner.\n2. Staff\n${rows}`],
    ["both sections", `1. Owner\n${rows}2. Staff\n${rows}`],
  ])("stays two times after the correction when the specification asks for it in %s", (_name, text) => {
    const checklist = specChecklist(specSections(text));
    const build = draftBuild(record(draftOf(plan), { ...outcomes, 2: good({ operations: [addPage("PageAny", "Staff"), staff("Do you have staff?")] }) }));
    expect(compareBuild(checklist, build).flatMap(({ faults }) => faults)).toEqual([]);
    const corrected = startCorrections(build, checklist);
    expect(corrected.next).toBeNull();
    expect(pagesOf(corrected.build)).toMatchObject({ PageAny: ["StaffYN"], PageStaff: ["Staff2YN"] });
  });
});

describe("a condition with the short name of a column", () => {
  const plan = planOf(["Pens", { 1: [], 2: [1], 3: [1] }], ["Office", { 4: [] }]);
  const columns = (...list: object[]) => ({ op: "add-columns", formName: "Pens", columns: list });
  const pens = good({ operations: [addTable("PagePens", "Pens", ["Size"])] });
  const cover = (name: string) => good({ operations: [columns(item(name, { ...yes, text: name }), item("Cover", { text: `Cover of ${name}` }))], conditions: [when(name, ["Yes"], "Cover")] });

  it("shows the column of its own section after a rename", () => {
    const build = draftBuild(record(draftOf(plan), { 1: pens, 2: cover("FireYN"), 3: cover("TheftYN") }));
    expect(conditionRecords(build)).toMatchObject([
      { target: "Pens_Cover", question: "Pens_FireYN", state: "built" },
      { target: "Pens_Cover2", question: "Pens_TheftYN", state: "built" },
    ]);
  });

  it("uses the controlling column of its own section after a rename", () => {
    const own = (text: string, sum: string) => good({ operations: [columns(item("CoverYN", { ...yes, text }), item(sum))], conditions: [when("CoverYN", ["Yes"], sum)] });
    const build = draftBuild(record(draftOf(plan), { 1: pens, 2: own("Fire?", "FireSum"), 3: own("Theft?", "TheftSum") }));
    expect(conditionRecords(build)).toMatchObject([
      { target: "Pens_FireSum", question: "Pens_CoverYN", state: "built" },
      { target: "Pens_TheftSum", question: "Pens_Cover2YN", state: "built" },
    ]);
  });

  it("does not use a question with that name of a section that it did not see", () => {
    const office = good({ operations: [addQuestion("PageOffice", "TheftYN", { ...yes, text: "Office theft?" }), addQuestion("PageOffice", "HeatedYN", { ...yes, text: "Is the office heated?" })] });
    const heated = good({ operations: [addTable("PagePens", "Pens", ["Size"]), columns(item("HeatedYN", yes))] });
    const later = good({ operations: [columns(item("Fuel"))], conditions: [when("HeatedYN", ["Yes"], "Fuel")] });
    const build = draftBuild(record(draftOf(plan), { 1: heated, 2: later, 3: cover("TheftYN"), 4: office }));
    expect(conditionRecords(build)).toMatchObject([
      { target: "Pens_Fuel", question: "Pens_HeatedYN", state: "built" },
      { target: "Pens_Cover", question: "Pens_TheftYN", state: "built" },
    ]);
  });
});

// Core reads a condition on ClaimsYN from the first column whose full name ends with "_ClaimsYN" (spec-conditions.ts).
describe("a question with the short name of a column", () => {
  // The other section sees only the claims, so it sees the old name.
  const plan = planOf(["Pens", { 1: [] }], ["Claims", { 2: [] }], ["Other", { 3: [2] }]);
  const pens = (columns: object[], fields: object = {}) => ({ ...addTable("PagePens", "Pens", [], fields), question: { ...addTable("PagePens", "Pens", [], fields).question, columns } });
  const column = item("ClaimsYN", { ...yes, text: "Claims at this pen?" });
  const inPens = good({ operations: [pens([column, item("Detail")], { keyColumn: "ClaimsYN" })], conditions: [when("Pens_ClaimsYN", ["Yes"], "Pens_Detail")] });
  const claims = good({ operations: [addQuestion("PageClaims", "ClaimsYN", { ...yes, text: "Any claims?" }), addQuestion("PageClaims", "ClaimsNote")], conditions: [when("ClaimsYN", ["Yes"], "ClaimsNote")] });
  const other = good({ operations: [addQuestion("PageOther", "Reason")], conditions: [when("ClaimsYN", ["Yes"], "Reason")] });

  it("gives the later question a free name with its references, and no note, for each order", () => {
    const outcomes = { 1: inPens, 2: claims, 3: other };
    const build = draftBuild(record(draftOf(plan), outcomes));
    expect(pagesOf(build)).toMatchObject({ PagePens: ["Pens: ClaimsYN Detail"], PageClaims: ["Claims2YN", "ClaimsNote"] });
    expect(conditionRecords(build)).toMatchObject([
      { target: "Pens_Detail", question: "Pens_ClaimsYN", state: "built" },
      { target: "ClaimsNote", question: "Claims2YN", state: "built" },
      { target: "Reason", question: "Claims2YN", state: "built" },
    ]);
    for (const n of [1, 2, 3]) expect(stateOf(build, n)).not.toHaveProperty("joined");
    for (const order of orders([1, 2, 3])) expect(draftBuild(record(draftOf(plan), outcomes, order))).toEqual(build);
  });

  it("gives the later column a free name, also in a new table with its key question, and in new columns", () => {
    const later = planOf(["Claims", { 1: [] }], ["Pens", { 2: [], 3: [2] }]);
    const more = good({ operations: [{ op: "add-columns", formName: "Pens", columns: [item("ClaimsNote"), item("Colour")] }], conditions: [when("Pens_ClaimsYN", ["Yes"], "Pens_ClaimsNote")] });
    const build = draftBuild(record(draftOf(later), { 1: claims, 2: inPens, 3: more }));
    expect(pagesOf(build)).toMatchObject({ PageClaims: ["ClaimsYN", "ClaimsNote"], PagePens: ["Pens: Claims2YN Detail ClaimsNote2 Colour"] });
    expect(conditionRecords(build)).toMatchObject([
      { target: "ClaimsNote", question: "ClaimsYN", state: "built" },
      { target: "Pens_Detail", question: "Pens_Claims2YN", state: "built" },
      { target: "Pens_ClaimsNote2", question: "Pens_Claims2YN", state: "built" },
    ]);
    const table = stateOf(build, 2) as { items: object[]; joined?: unknown };
    expect(JSON.stringify(table.items)).toContain("Claims2YN");
    expect(JSON.stringify(table.items)).not.toContain('"ClaimsYN"');
    expect(table).not.toHaveProperty("joined");
  });

  it("solves it in one reply too", () => {
    const both = good({ operations: [addQuestion("PagePens", "ClaimsYN", yes), addQuestion("PagePens", "Claims2YN"), addQuestion("PagePens", "ClaimsNote"), pens([column])], conditions: [when("ClaimsYN", ["Yes"], "ClaimsNote")] });
    const build = draftBuild(record(draftOf(plan), { 1: both }));
    expect(pagesOf(build).PagePens).toEqual(["Claims3YN", "Claims2YN", "ClaimsNote", "Pens: ClaimsYN"]);
    expect(conditionRecords(build)).toMatchObject([{ target: "ClaimsNote", question: "Claims3YN", state: "built" }]);
  });

  it("keeps the names that Core reads correctly: two columns of two tables, a table, and a name in another case", () => {
    const tables = good({ operations: [addTable("PageClaims", "Vans", ["ClaimsYN", "Size"]), addTable("PageClaims", "Detail", ["Plate"]), addQuestion("PageClaims", "claimsyn")] });
    const build = draftBuild(record(draftOf(plan), { 1: inPens, 2: tables }));
    expect(pagesOf(build)).toMatchObject({ PagePens: ["Pens: ClaimsYN Detail"], PageClaims: ["Vans: ClaimsYN Size", "Detail: Plate", "claimsyn"] });
  });
});

it("never gives a free name that the same reply uses, also when the table has a new name", () => {
  const plan = planOf(["Vans", { 1: [] }], ["Pens", { 2: [], 3: [2], 4: [2] }]);
  const build = draftBuild(
    record(draftOf(plan), {
      1: good({ operations: [addTable("PageVans", "Items", ["Plate"], { text: "Vans" })] }),
      2: good({ operations: [addTable("PagePens", "Items", ["Size"], { text: "Pens" })] }),
      3: good({ operations: [addColumns("Items", "Cover")] }),
      4: good({ operations: [{ op: "add-columns", formName: "Items", columns: [item("Cover", { text: "Theft cover" }), item("Cover2", { text: "Flood cover" })] }] }),
    }),
  );
  expect(stateOf(build, 4).state).toBe("built");
  expect(pagesOf(build).PagePens).toEqual(["Items2: Size Cover Cover3 Cover2"]);
});

describe("a change to something of a section that this one did not see", () => {
  const plan = planOf(["Pens", { 1: [], 2: [], 3: [2] }]);
  const pens = good({ operations: [addTable("PagePens", "Pens", ["Size"]), addQuestion("PagePens", "Kind", { text: "Kind of pen", controlType: "DropDown", options: [{ key: "Dog", value: "Dog" }] })] });
  const option = { op: "add-option", formName: "Kind", option: { key: "Cat", value: "Cat" } };
  const other = addQuestion("PagePens", "Other");
  const last = good({ operations: [addQuestion("PagePens", "Last")] });
  const kinds = (build: SpecBuild) => build.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "Kind")?.options?.map(({ value }) => value);

  it("does not add an answer to its list, keeps the rest, and records it", () => {
    const outcomes = { 1: pens, 2: good({ operations: [option, other] }), 3: last };
    const build = draftBuild(record(draftOf(plan), outcomes));
    expect(kinds(build)).toEqual(["Dog"]);
    expect(pagesOf(build).PagePens).toEqual(["Pens: Size", "Kind", "Other", "Last"]);
    expect(stateOf(build, 2)).toMatchObject({ state: "built", joined: [{ kind: "not-seen", what: "answers", name: "Kind", items: ["Cat"] }] });
    for (const order of orders([1, 2, 3])) expect(draftBuild(record(draftOf(plan), outcomes, order))).toEqual(build);
  });

  it("does not add columns to its table, and the section that needs this one can start", () => {
    const draft = record(draftOf(plan), { 1: pens, 2: good({ operations: [addColumns("Pens", "Roof"), other], conditions: [when("Other", ["Yes"], "Roof")] }) });
    const build = draftBuild(draft);
    expect(pagesOf(build).PagePens).toEqual(["Pens: Size", "Kind", "Other"]);
    expect(stateOf(build, 2)).toMatchObject({ state: "built", joined: [{ kind: "not-seen", what: "questions", name: "Pens" }] });
    expect(conditionRecords(build)).toMatchObject([{ state: "not-built" }]);
    expect(endedWell(draft, "section-2")).toBe(true);
  });

  it.each([["an answer", option], ["a column", addColumns("Pens", "Roof")]])("is not built, with a reason, when it gives only %s", (_name, operation) => {
    const draft = record(draftOf(plan), { 1: pens, 2: good({ operations: [operation] }) });
    expect(stateOf(draftBuild(draft), 2)).toMatchObject({ state: "not-built", reason: expect.stringContaining("did not see"), joined: [{ kind: "not-seen" }] });
    expect(endedWell(draft, "section-2")).toBe(true);
  });

  it("never puts a question on its page, and has the same state for the person and for the section that needs it", () => {
    const pages = planOf(["Pens", { 1: [] }], ["Office", { 2: [], 3: [2] }]);
    const draft = record(draftOf(pages), { 1: good({ operations: [addQuestion("PagePens", "Size")] }), 2: good({ operations: [other] }) });
    expect(pagesOf(draftBuild(draft)).PagePens).toEqual(["Size"]);
    expect([stateOf(draftBuild(draft), 2).state, endedWell(draft, "section-2")]).toEqual(["failed", false]);
  });
});

describe("what a section sees", () => {
  it("is the base, the page of the plan, and only the sections that it needs", () => {
    const draft = record(draftOf(PLAN), OUTCOMES, [1, 5, 3, 2]);
    const names = JSON.stringify(placeOf(draft, "section-4").index);
    expect(names).toContain('"columns":["Size","Heated"]');
    for (const other of ["OwnerName", "FenceYN", "ClaimsYN"]) expect(names).not.toContain(other);
    expect(placeOf(draft, "section-4")).toEqual(placeOf(record(draftOf(PLAN), OUTCOMES, [2]), "section-4"));
  });

  it("has the page of the plan with an id of code, also when no section made it yet", () => {
    const place = placeOf(draftOf(PLAN), "section-3");
    expect(place).toMatchObject({ pageTitle: "Pens", pageId: "PagePens" });
    expect(place.index.pages.at(-1)).toEqual({ id: "PagePens", title: "Pens", questions: [] });
    // A reply that uses this id needs no add-page.
    const build = draftBuild(record(draftOf(PLAN), { 3: good({ operations: [addQuestion("PagePens", "FenceYN", yes)] }) }));
    expect(pagesOf(build)).toMatchObject({ PagePens: ["FenceYN"] });
  });

  it("goes with a need of a need", () => {
    const plan = planOf(["Pens", { 1: [], 2: [1], 3: [2] }]);
    const draft = record(draftOf(plan), { 1: good({ operations: [addTable("PagePens", "Pens", ["Size"])] }), 2: good({ operations: [addColumns("Pens", "Roof")] }) });
    expect(JSON.stringify(placeOf(draft, "section-3").index)).toContain('"columns":["Size","Roof"]');
  });
});

describe("a section that failed", () => {
  it("holds only the sections that need it, and a new try goes on with them", () => {
    let draft = record(draftOf(PLAN), { ...OUTCOMES, 2: lost }, [1, 2, 3, 5]);
    const build = draftBuild(draft);
    expect([1, 2, 3, 4, 5].map((n) => stateOf(build, n).state)).toEqual(["built", "failed", "built", "not-run", "built"]);
    expect([endedWell(draft, "section-2"), endedWell(draft, "section-3")]).toEqual([false, true]);
    const needs = planNeeds(PLAN);
    expect(waitsFor(build, needs, {}, "section-4")).toEqual([{ sectionId: "section-2", state: "failed" }]);
    expect(waitsFor(build, needs, { "section-2": "By hand." }, "section-4")).toEqual([]);
    // Run again of the failed one, and Go on.
    expect(sectionsToRun(build, needs, {}, ["section-2"])).toEqual(["section-2", "section-4"]);
    expect(sectionsToRun(build, needs, {})).toEqual(["section-2", "section-4"]);
    expect(sectionsToRun(build, needs, { "section-2": "By hand." })).toEqual(["section-4"]);
    draft = record(draft, OUTCOMES, [2, 4]);
    expect(draftBuild(draft)).toEqual(draftBuild(record(draftOf(PLAN), OUTCOMES)));
  });

  it("holds no other section when the sections run one after the other", () => {
    const { needs: _needs, ...old } = PLAN;
    const build = draftBuild(record(draftOf(old), { 1: lost }));
    expect(waitsFor(build, null, {}, "section-2")).toEqual([]);
    expect(sectionsToRun(build, null, {})).toEqual(["section-2", "section-3", "section-4", "section-5"]);
    expect(sectionsToRun(build, null, {}, ["section-1"])).toEqual(["section-1"]);
  });

  it("gives the place of a change that does not apply as the model wrote it", () => {
    const build = draftBuild(record(draftOf(planOf(["Pens", { 1: [] }])), { 1: good({ operations: [addPage("PagePens", "Pens"), addQuestion("PagePens", "Size"), addQuestion("PageNone", "Lost")] }) }));
    expect(stateOf(build, 1)).toMatchObject({ state: "built", skipped: [{ what: "question", text: "Text of Lost" }] });
    const lostAll = draftBuild(record(draftOf(planOf(["Pens", { 1: [] }])), { 1: good({ operations: [addPage("PagePens", "Pens"), addQuestion("PageNone", "Lost")] }) }));
    expect(stateOf(lostAll, 1)).toMatchObject({ state: "failed", failure: { kind: "not-applied", operations: [{ index: 1 }] } });
  });

  it.each([["at the same time", PLAN], ["one after the other", { ...PLAN, needs: undefined }]])("gives a reserved name a free one, and loses no question, when the sections run %s", (_, plan) => {
    const outcome = good({ operations: [addPage("PageOwner", "Owner"), addQuestion("PageOwner", "CorrespondenceAddress"), addQuestion("PageOwner", "PostYN", yes)], conditions: [when("PostYN", ["Yes"], "CorrespondenceAddress")] });
    const build = draftBuild(record(draftOf(plan as SpecPlan), { 1: outcome }));
    expect(pagesOf(build).PageOwner).toEqual(["CorrespondenceAddress2", "PostYN"]);
    expect(stateOf(build, 1)).toMatchObject({ state: "built", joined: [{ kind: "renamed", from: "CorrespondenceAddress", to: "CorrespondenceAddress2", why: "reserved" }] });
    expect(conditionRecords(build)).toMatchObject([{ target: "CorrespondenceAddress2", state: "built" }]);
  });

  it.each([["at the same time", PLAN], ["one after the other", { ...PLAN, needs: undefined }]])("keeps two questions of one name, and says which condition is not clear, when the sections run %s", (_, plan) => {
    const outcome = good({ operations: [addPage("PageOwner", "Owner"), addQuestion("PageOwner", "PostYN", yes), addQuestion("PageOwner", "PostYN", { ...yes, text: "Post at night?" }), addQuestion("PageOwner", "Hour")], conditions: [when("PostYN", ["Yes"], "Hour")] });
    const build = draftBuild(record(draftOf(plan as SpecPlan), { 1: outcome }));
    expect(pagesOf(build).PageOwner).toEqual(["PostYN", "Post2YN", "Hour"]);
    expect(stateOf(build, 1)).toMatchObject({ state: "built", skipped: [{ what: "condition", text: expect.stringContaining("Text of Hour") }] });
    expect(conditionRecords(build)).toEqual([]);
  });

  it("can run again after the correction started, from the corrected build", () => {
    const corrected = draftBuild(record(draftOf(PLAN), { ...OUTCOMES, 3: lost }, [1, 2, 3, 4, 5]));
    const again = withOutcome(startDraft(corrected, planNeeds(PLAN)), "section-3", OUTCOMES[3]!);
    const build = draftBuild(again);
    expect(pagesOf(build).PagePens).toEqual(["Pens: Size Heated FireCover", "FenceYN", "NotesText3"]);
    expect(stateOf(build, 3).state).toBe("built");
  });
});

it("sends a condition on a question that no section built to the correction as a fault", () => {
  const rows = (...list: string[]) => `| Ref | Question | Answer type | Required | Notes |\n| --- | --- | --- | --- | --- |\n${list.map((row) => `| ${row} |`).join("\n")}\n`;
  const checklist = specChecklist(specSections(`1. Pens\n${rows("A1 | Roof sum | Currency | Conditional | If roof cover selected")}2. Cover\n${rows("B1 | Roof cover | Yes/No | Yes | ")}`));
  const plan = planOf(["Pens", { 1: [] }], ["Cover", { 2: [] }]);
  const sum = addQuestion("PagePens", "RoofSum", { text: "Roof sum", controlType: "Money", required: true });
  const cover = addQuestion("PageCover", "RoofYN", { ...yes, text: "Roof cover", required: true });
  // The model could not see the question of section 2, so it guessed a name.
  const build = draftBuild(record(draftOf(plan), { 1: good({ operations: [sum], conditions: [when("RoofCoverSelected", ["Yes"], "RoofSum")] }), 2: good({ operations: [cover] }) }));
  expect(build.pages[0]!.sections[0]!).toMatchObject({ state: "built" });
  expect(conditionRecords(build)).toMatchObject([{ state: "not-built" }]);
  expect(compareBuild(checklist, build).find(({ sectionId }) => sectionId === "section-1")?.faults).toMatchObject([{ kind: "condition", name: "RoofSum" }]);
});

it("builds as before with no needs: each section sees the ones before it, in the order of arrival", () => {
  const { needs: _needs, ...old } = PLAN;
  const draft = withOutcome(draftOf(old), "section-1", OUTCOMES[1]!);
  expect(placeOf(draft, "section-2")).toMatchObject({ pageId: null });
  expect(JSON.stringify(placeOf(draft, "section-2").index)).toContain("OwnerName");
});

it("fails the section and not the build when the apply code has a fault", () => {
  const broken = { reply: { operations: [{ op: "add-question", page: "Page1" }], notBuilt: null } } as unknown as SectionOutcome;
  const draft = record(draftOf(PLAN, { fault: { kind: "call-failed", error: "fault" } }), { 1: broken, 2: OUTCOMES[2]! });
  expect([1, 2].map((n) => stateOf(draftBuild(draft), n).state)).toEqual(["failed", "built"]);
});

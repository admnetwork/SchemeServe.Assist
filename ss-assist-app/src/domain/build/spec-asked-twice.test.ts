import { describe, expect, it } from "vitest";
import { addPage, addQuestion, addTable, item } from "../../../test/spec-build";
import { kennel, list, q, rows, sectionsOf, when, type Reply } from "../../../test/spec-kennel";
import { askedTwice, notesOfKept, type TwiceChoice } from "./spec-asked-twice";
import { specChecklist } from "./spec-checklist";
import type { Change } from "./spec-changes";
import { newSchemeSet } from "./new-scheme-set";
import { draftBuild, startDraft, withOutcome } from "./spec-assemble";
import { parseSectionReply, startBuild } from "./spec-build";

// Two calls can build one question on two pages (slice 11). All values are synthetic.

const YARD = addPage("PageYard", "Yard");
const onYard = (name: string, text: string, controlType: string, fields: object = {}) => addQuestion("PageYard", name, { text, controlType, required: true, ...fields });
const [HAS, COUNT] = ["Does the kennel keep any geese?", "How many geese does the kennel keep?"];
const first: Reply = { operations: [q("GeeseYN", HAS, "YesNo"), q("GeeseCount", COUNT, "Number")], conditions: [when("GeeseYN", ["Yes"], "GeeseCount")] };
const second: Reply = { operations: [YARD, onYard("HasGeeseYN", HAS, "YesNo"), onYard("NumberOfGeese", COUNT, "Number")], conditions: [when("HasGeeseYN", ["Yes"], "NumberOfGeese")] };
const BODIES = ["The kennel has dogs.\n", "The kennel has a yard.\n", "I forgot the geese. Ask if the kennel keeps any geese, and how many.\n"];

function run(replies: Reply[], { bodies = BODIES, choices = {}, changes }: { bodies?: string[]; choices?: Record<string, TwiceChoice>; changes?: (at: (words: string) => number) => Change[] } = {}) {
  const sections = sectionsOf(...bodies);
  const text = sections.map((one) => one.text);
  const at = (words: string) => sections[text.findIndex((one) => one.includes(words))]!.start + 1;
  const build = kennel(...replies);
  const made = askedTwice({ build, checklist: specChecklist(sections), sections, changes: changes?.(at), choices: new Map(Object.entries(choices)) });
  const names = made.set.questionPages.flatMap(({ questions }) => questions).flatMap((one) => [one.formName!, ...one.columns.map(({ formName }) => `${one.formName}_${formName}`)]);
  return { ...made, gone: made.names, build, names, json: JSON.stringify(made.set) };
}
const LATER = "Ask if the kennel keeps any geese, and how many.";
const later = (at: (words: string) => number): Change[] => [{ text: LATER, start: at("forgot"), end: at("forgot") + 5 } as Change];
const has = (names: readonly string[], ...wanted: string[]) => wanted.map((name) => names.includes(name));

// The person keeps the question of this section in each group.
const keeping = (keep: string, replies: Reply[], more: Parameters<typeof run>[1] = {}) => run(replies, { ...more, choices: Object.fromEntries(run(replies, more).groups.map(({ id }) => [id, { keep }])) });
const nothingGoes = (made: ReturnType<typeof run>) => (expect(made.set).toBe(made.build.set), expect(made.gone.size).toBe(0), made.groups);

describe("a question that two calls built", () => {
  it("asks, keeps both until the answer, and has one group for the question and its follow-up question", () => {
    expect(nothingGoes(run([first, second], { changes: later }))).toMatchObject([{ state: "open", kept: null, differs: false, sides: [{ sectionId: "section-1", page: "Kennel" }, { sectionId: "section-2", page: "Yard" }], questions: [{ text: HAS, later: LATER }, { text: COUNT }] }]);
  });

  it("puts the section that holds the only sentence first", () => {
    const empty: Reply = { operations: [q("DogName", "Name of the dog")] };
    const order = (...replies: Reply[]) => nothingGoes(run(replies, { changes: later }))[0]!.sides.map(({ sectionId }) => sectionId);
    expect(order(first, empty, second)).toEqual(["section-3", "section-1"]);
    // That section built none.
    expect(order(first, second, empty)).toEqual(["section-1", "section-2"]);
  });

  it("does as the person chose", () => {
    const one = keeping("section-1", [first, second], { changes: later });
    expect(has(one.names, "GeeseYN", "GeeseCount", "HasGeeseYN", "NumberOfGeese")).toEqual([true, true, false, false]);
    expect(one.groups).toMatchObject([{ state: "kept", kept: "section-1" }]);
    // The page had only these questions.
    expect(one.json).not.toMatch(/HasGeeseYN|NumberOfGeese|PageYard/);
    const other = keeping("section-2", [first, second], { changes: later });
    expect(has(other.names, "GeeseYN", "GeeseCount", "HasGeeseYN", "NumberOfGeese")).toEqual([false, false, true, true]);
    expect(other.json).not.toMatch(/"GeeseYN|"GeeseCount/);
    expect(nothingGoes(keeping("both", [first, second], { changes: later }))).toMatchObject([{ state: "both", kept: null }]);
  });

  // A section can run again after the choice, and SchemeServe names stay the same then.
  it("asks again when a question of the pair is not the one that the person saw", () => {
    const old = run([first, second]);
    const choices = { [old.groups[0]!.id]: { keep: "section-2" } };
    const stateOf = (...replies: Reply[]) => run(replies, { choices }).groups.map(({ state }) => state);
    expect(stateOf(first, second)).toEqual(["kept"]);
    const pond = onYard("HasPondYN", "Is there a pond?", "YesNo");
    // A question that is not of the pair changes nothing.
    expect(stateOf(first, { ...second, operations: [...second.operations!, pond] })).toEqual(["kept"]);
    expect(nothingGoes(run([first, { operations: [...second.operations!, pond], conditions: [...second.conditions!, when("HasPondYN", ["Yes"], "HasGeeseYN")] }], { choices })).map(({ state }) => state)).toEqual(["open"]);
    const typed = (add: typeof onYard, name: string) => add(name, HAS, "Radio", list("Yes", "No"));
    expect(stateOf({ ...first, operations: [typed(q as typeof onYard, "GeeseYN"), first.operations![1]!] }, { ...second, operations: [YARD, typed(onYard, "HasGeeseYN"), second.operations![2]!] })).toEqual(["open"]);
    // The same names in another section.
    expect(stateOf(first, { operations: [q("DogName", "Name of the dog")] }, second)).toEqual(["open"]);
  });

  it("points each condition of another question and of a page to the one that stays", () => {
    const more: Reply = { ...second, operations: [...second.operations!, onYard("GooseFence", "Is the goose fence high?", "YesNo"), addPage("PagePond", "Pond"), addQuestion("PagePond", "PondDepth", { text: "Depth of the pond", controlType: "Number" })], conditions: [...second.conditions!, when("HasGeeseYN", ["Yes"], "GooseFence")] };
    const build = kennel(first, more);
    const rules = build.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).find(({ targetQuestion }) => targetQuestion === "GooseFence")!.rules;
    const set = { ...build.set, pageTriggers: [{ action: "Show" as const, pageName: "PagePond", rules }] };
    const sections = sectionsOf(...BODIES);
    const input = { build: { ...build, set }, checklist: specChecklist(sections), sections };
    const { groups } = askedTwice({ ...input, choices: new Map() });
    const made = askedTwice({ ...input, choices: new Map([[groups[0]!.id, { keep: "section-1" }]]) });
    expect(JSON.stringify(made.set)).not.toMatch(/HasGeeseYN|NumberOfGeese/);
    const tested = [...made.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers), ...made.set.pageTriggers].map((one) => ["targetQuestion" in one ? one.targetQuestion : one.pageName, one.rules[0]!.testQuestionName]);
    expect(tested).toEqual([["GeeseCount", "GeeseYN"], ["GooseFence", "GeeseYN"], ["PagePond", "GeeseYN"]]);
  });
});

it("gives a note about a question that goes to the one that stays", () => {
  const { gone } = keeping("section-1", [first, second]);
  const note = (name: string, words: string) => ({ name, text: HAS, note: words });
  expect(notesOfKept([note("GeeseYN", "Say what a goose is."), note("HasGeeseYN", "Say what a goose is."), note("HasGeeseYN", "Ask it on the first page.")], gone)).toEqual([note("GeeseYN", "Say what a goose is."), note("GeeseYN", "Ask it on the first page.")]);
});

describe("the questions with one group", () => {
  it("says when the conditions differ", () => {
    const always: Reply = { operations: [YARD, onYard("HasGeeseYN", HAS, "YesNo"), onYard("NumberOfGeese", COUNT, "Number")] };
    const [group] = nothingGoes(run([first, always]));
    expect(group).toMatchObject({ state: "open", differs: true });
    expect(group!.questions[1]!.copies.map(({ shows }) => shows)).toEqual([`"${HAS}" is Yes`, null]);
  });

  it.each([
    ["type", onYard("HasGeese", HAS, "Text")],
    ["options", onYard("HasGeese", HAS, "Radio", list("Yes", "Some"))],
  ])("has no group when the %s differs", (_, other) => {
    const made = run([{ operations: [q("GeeseYN", HAS, "Radio", list("Yes", "No"))] }, { operations: [YARD, other] }]);
    expect(nothingGoes(made)).toEqual([]);
  });

  it("has no group for a question of the policy and a column of a table", () => {
    const [name, text] = ["Coat", "Colour of the coat"];
    const table = addTable("PageYard", "Dogs", [name], { text: "Dogs", columns: [item("DogName", { text: "Name" }), item(name, { text, controlType: "Text" })] });
    expect(nothingGoes(run([{ operations: [q("CoatColour", text)] }, { operations: [YARD, table] }]))).toEqual([]);
  });

  it("joins two columns of one table", () => {
    const table = addTable("PageKennel", "Dogs", [], { text: "Dogs", columns: [item("DogName", { text: "Name" }), item("Coat", { text: "Colour of the coat" })] });
    const more = { op: "add-columns", formName: "Dogs", columns: [item("CoatColour", { text: "Colour of the coat" })] };
    const made = keeping("section-1", [{ operations: [table] }, { operations: [more] }], { bodies: ["Each dog.\n", "Each dog again.\n"] });
    expect(made.groups).toMatchObject([{ state: "kept" }]);
    expect(has(made.names, "Dogs_Coat", "Dogs_CoatColour")).toEqual([true, false]);
  });
});

// The two reviews of 2026-12-31. Two questions with the same words can be about two things, and no text proves that they are one.
describe("two questions with the same words", () => {
  const states = (made: ReturnType<typeof run>) => nothingGoes(made).map(({ state }) => state);
  const pairOf = (text: string, type = "Text"): Reply[] => [{ operations: [q("OwnerFact", text, type)] }, { operations: [YARD, onYard("DriverFact", text, type)] }];
  const sentence = (text: string) => (at: (words: string) => number): Change[] => [{ text, start: at(text), end: at(text) + 5 } as Change];

  it("always asks, also when the texts name two things, because two names can be of one person", () => {
    for (const [text, ...bodies] of [
      ["Full name", "Ask for the full name of the owner.\n", "Ask for the full name of the driver.\n"],
      ["Email address", "Email address of the proposer.\n", "Email address of the client.\n"],
      ["Start date", "Start date of the policy.\n", "Start date of the cover.\n"],
      ["Full name", rows("A1 | Full name | Text | Yes | "), rows("B1 | Full name of the driver | Text | Yes | ")],
    ] as const) expect(states(run(pairOf(text), { bodies: [...bodies] }))).toEqual(["open"]);
  });

  it("asks when a later sentence is about each person", () => {
    const text = "We also need the date of birth of each person.";
    const made = run(pairOf("Date of birth", "DatePicker"), { bodies: ["The owner.\n", "The driver.\n", `${text}\n`], changes: sentence(text) });
    expect(states(made)).toEqual(["open"]);
    expect(made.groups[0]!.questions[0]!.later).toBe(text);
  });

  it("gives the words of each section, and a later sentence only when no section has other words", () => {
    const wordsOf = (made: ReturnType<typeof run>) => made.groups.flatMap(({ questions }) => questions.map(({ later: only, copies }) => [only, ...copies.map(({ words }) => words)]));
    const pair = pairOf("Full name");
    expect(wordsOf(run(pair, { bodies: ["The owner:\n\n- Full name\n", "Dogs.\n"] }))).toEqual([[null, "Full name", null]]);
    const text = "One more: ask for the full name of the driver.";
    expect(wordsOf(run(pair, { bodies: ["The owner.\n\n- Full name\n", `The driver.\n\n${text}\n`], changes: sentence(text) }))).toEqual([[null, "Full name", text]]);
    expect(wordsOf(run(pair, { bodies: ["Dogs.\n", `${text}\n`], changes: sentence(text) }))[0]![0]).toBe(text);
    // A sentence that takes the question back does not ask for it.
    const back = "Do not ask for the full name.";
    expect(wordsOf(run(pair, { bodies: ["Dogs.\n", "Cats.\n", `${back}\n`], changes: sentence(back) }))[0]![0]).toBeNull();
  });

  it("never joins the tick boxes of one question", () => {
    const ticks = (add: typeof onYard, start: string, ...words: string[]) => words.map((word) => add(start + word, word, "CheckBox", { required: false }));
    const boxes = [{ operations: ticks(q as typeof onYard, "Loss", "Fire", "Theft", "Flood") }, { operations: [YARD, ...ticks(onYard, "Want", "Fire", "Theft", "Glass")] }];
    expect(states(run(boxes, { bodies: [rows("A1 | Which losses did you have? | Tick all that apply: Fire, Theft, Flood | No | "), rows("B1 | Which covers do you want? | Tick all that apply: Fire, Theft, Glass | No | ")] }))).toEqual([]);
    expect(states(run(boxes, { bodies: ["Tick each loss: fire, theft.\n", "Tick each cover: fire, theft.\n"] }))).toEqual([]);
  });
});

// The calls do not see each other, but each one chose the same system name.
describe("two questions with nearly the same words", () => {
  const texts = ["Does the kennel buy in any food from a farm outside the county and the coast?", "Does the kennel take food from a farm outside the county and the coast?"] as const;
  const built = (second: string, picked = "FarmFoodYN", type = "YesNo") => {
    const pages = [{ title: "Kennel", sectionIds: ["section-1"] }, { title: "Yard", sectionIds: ["section-2"] }];
    const replyOf = (operations: object[]) => {
      const parsed = parseSectionReply({ operations, conditions: [], notBuilt: null });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
      return { reply: parsed.reply };
    };
    const sections = sectionsOf("Dogs.\n", "Cats.\n");
    let draft = startDraft(startBuild(newSchemeSet(), pages), new Map());
    draft = withOutcome(draft, "section-1", replyOf([addPage("PageKennel", "Kennel"), q("FarmFoodYN", texts[0], "YesNo")]));
    draft = withOutcome(draft, "section-2", replyOf([YARD, onYard(picked, second, type)]));
    const input = { build: draftBuild(draft), checklist: specChecklist(sections), sections };
    return { input, groups: askedTwice({ ...input, choices: new Map() }).groups };
  };

  it("asks when the two calls gave them the same name", () => {
    const { input, groups } = built(texts[1]);
    expect(groups).toMatchObject([{ state: "open", questions: [{ copies: [{ name: "FarmFoodYN", text: texts[0] }, { text: texts[1] }] }] }]);
    const names = groups[0]!.questions[0]!.copies.map(({ name }) => name);
    const made = askedTwice({ ...input, choices: new Map([[groups[0]!.id, { keep: "section-1" }]]) });
    expect([...made.names]).toEqual([[names[1], names[0]]]);
  });

  // Each list has the questions of one section: the name of the call, and the text.
  const three = (...asked: (readonly [string, string])[][]) => {
    const titles = ["Kennel", "Yard", "Barn"];
    const sections = sectionsOf("Dogs.\n", "Cats.\n", "Hens.\n");
    let draft = startDraft(startBuild(newSchemeSet(), asked.map((_, index) => ({ title: titles[index]!, sectionIds: [`section-${index + 1}`] }))), new Map());
    asked.forEach((own, index) => {
      const page = `Page${titles[index]}`;
      const parsed = parseSectionReply({ operations: [addPage(page, titles[index]!), ...own.map(([name, text]) => addQuestion(page, name, { text, controlType: "YesNo", required: name === "FarmYN" }))], conditions: [], notBuilt: null });
      if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
      draft = withOutcome(draft, `section-${index + 1}`, { reply: parsed.reply });
    });
    const input = { build: draftBuild(draft), checklist: specChecklist(sections), sections };
    const { groups } = askedTwice({ ...input, choices: new Map() });
    const textsOf = groups.map(({ questions }) => questions[0]!.copies.map(({ sectionId, text }) => `${sectionId} ${texts.indexOf(text as never) + 1}`).join(", ")).sort();
    // keep: the section to keep, for each line.
    const choose = (keep: (line: string) => string, more: [string, { keep: string }][] = []) => {
      const lines = groups.map((group) => [group.id, { keep: keep(group.questions[0]!.copies.map(({ sectionId }) => sectionId).join()) }] as const);
      const made = askedTwice({ ...input, choices: new Map([...lines, ...more]) });
      return { ...made, left: made.set.questionPages.flatMap(({ questions }) => questions).filter(({ formName }) => ["FarmYN", "FarmYN2", "Farm2YN", "OtherYN", "OutsideYN"].includes(formName ?? "")).map(({ formName, required }) => `${formName} ${required}`) };
    };
    return { textsOf, choose };
  };

  it("keeps the line of two questions with one text beside a near pair", () => {
    expect(three([["FarmYN", texts[0]]], [["OtherYN", texts[0]], ["FarmYN", texts[1]]]).textsOf).toEqual(["section-1 1, section-2 1", "section-1 1, section-2 2"]);
    expect(three([["FarmYN", texts[0]]], [["FarmYN", texts[1]]], [["OutsideYN", texts[1]]]).textsOf).toEqual(["section-1 1, section-2 2", "section-2 2, section-3 2"]);
  });

  it("follows the two choices to the one question that stays, which is then required", () => {
    const { choose } = three([["FarmYN", texts[0]]], [["FarmYN", texts[1]]], [["OutsideYN", texts[1]]]);
    const made = choose((line) => (line.includes("section-3") ? "section-3" : "section-2"));
    expect(made.left).toEqual(["OutsideYN true"]);
    expect(new Set(made.names.values())).toEqual(new Set(["OutsideYN"]));
  });

  it("shows a line for the two questions that stay after two choices about one question", () => {
    const { choose } = three([["FarmYN", texts[0]]], [["FarmYN", texts[1]]], [["OutsideYN", texts[0]]]);
    const each = (line: string) => (line.includes("section-3") ? "section-3" : "section-2");
    const made = choose(each);
    expect(made.left).toHaveLength(2);
    const line = made.groups.at(-1)!;
    expect(made.groups).toHaveLength(3);
    expect([line.state, line.questions[0]!.copies.map(({ sectionId }) => sectionId)]).toEqual(["open", ["section-2", "section-3"]]);
    for (const [keep, name] of [["section-2", "Farm2YN"], ["section-3", "OutsideYN"]] as const) {
      const last = choose(each, [[line.id, { keep }]]);
      expect([last.groups.length, last.groups.at(-1)!.state, last.left]).toEqual([3, "kept", [`${name} true`]]);
      expect(new Set(last.names.values())).toEqual(new Set([name]));
    }
    expect(choose(each, [[line.id, { keep: "both" }]]).groups.at(-1)!.state).toBe("both");
    // With the first question in the two lines, nothing is left.
    expect(choose(() => "section-1").groups).toHaveLength(2);
  });

  it("has no line for another name, another type, or other words", () => {
    for (const other of [built(texts[1], "OutsideFoodYN"), built(texts[1], "FarmFoodYN", "Text"), built("Does a farm dog live in the yard?")]) expect(other.groups).toEqual([]);
  });
});

describe("the question that stays", () => {
  const geese = (name: string, fields: object = {}) => q(name, "Any geese?", "YesNo", fields);
  const pair: Reply[] = [{ operations: [geese("G1", { required: false })] }, { operations: [YARD, onYard("G2", "Any geese?", "YesNo")] }];
  const bodies = ["Dogs.\n", "Yard.\n", "Pond.\n"];
  const choose = (replies: Reply[], keep: string, change = (build: ReturnType<typeof kennel>) => build) => {
    const sections = sectionsOf(...bodies);
    const input = { build: change(kennel(...replies)), checklist: specChecklist(sections), sections };
    const { groups } = askedTwice({ ...input, choices: new Map() });
    return { groups, made: askedTwice({ ...input, choices: new Map(groups.map(({ id }) => [id, { keep }])) }) };
  };
  const pageTrigger = (name: string) => (build: ReturnType<typeof kennel>) => {
    const { rules } = kennel(first).set.questionPages.flatMap(({ questionTriggers }) => questionTriggers)[0]!;
    return { ...build, set: { ...build.set, pageTriggers: [{ action: "Show" as const, pageName: "PageYard", rules: rules.map((rule) => ({ ...rule, testQuestionName: name })) }] } };
  };

  it("is required when one of the two was required", () => {
    const { made } = choose(pair, "section-1");
    expect(made.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "G1")!.required).toBe(true);
  });

  it("cannot be the one whose condition, or whose page, then waits for itself", () => {
    const own = [pair[0]!, { ...pair[1]!, conditions: [when("G1", ["Yes"], "G2")] }];
    for (const { groups, made } of [choose(own, "section-2"), choose(pair, "section-2", pageTrigger("G1"))]) {
      expect(groups[0]!.sides.map(({ canKeep }) => canKeep)).toEqual([true, false]);
      expect([made.groups[0]!.state, made.names.size]).toEqual(["open", 0]);
    }
  });

  it("says which earlier question or page then waits for it", () => {
    const early = [{ operations: [...pair[0]!.operations!, q("Fence", "Is the fence high?", "YesNo")], conditions: [when("G1", ["Yes"], "Fence")] }, pair[1]!];
    expect(choose(early, "both").groups[0]!.sides.map(({ waits }) => waits)).toEqual([[], ["Is the fence high?"]]);
    const pond = addPage("PagePond", "Pond");
    const third = [pair[0]!, { operations: [YARD, onYard("Grass", "Is there grass?", "YesNo")] }, { operations: [pond, addQuestion("PagePond", "G3", { text: "Any geese?", controlType: "YesNo" })] }];
    expect(choose(third, "both", pageTrigger("G1")).groups[0]!.sides.map(({ waits }) => waits)).toEqual([[], ["Yard"]]);
  });

  it("takes a page with only a title away", () => {
    const { made } = choose([pair[0]!, { operations: [YARD, onYard("Head", "The geese", "Title", { required: false }), ...pair[1]!.operations!.slice(1)] }], "section-1");
    expect(made.set.questionPages.map(({ questionPageId }) => questionPageId)).not.toContain("PageYard");
  });

  // A type, an answer, or a column can have the word of a form name.
  it("changes only the fields that name a question", () => {
    const table = addTable("PageYard", "Dogs", ["Trading"], { text: "Dogs" });
    const { made } = choose([{ operations: [q("Postcode", "Postcode of the kennel", "Postcode"), q("VetPc", "Postcode of the vet", "Postcode"), q("Trading", "Trading name"), q("Show", "Kind", "Radio", list("Postcode", "Show"))] }, { operations: [YARD, onYard("Postcode2", "Postcode of the kennel", "Postcode"), onYard("Trading2", "Trading name", "Text"), onYard("Show2", "Kind", "Radio", list("Postcode", "Show")), onYard("Fence", "Is the fence high?", "YesNo"), table], conditions: [when("Show2", ["Show"], "Fence")] }], "section-2");
    const questions = made.set.questionPages.flatMap((page) => page.questions);
    const typeOf = (name: string) => questions.find(({ formName }) => formName === name)?.controlType;
    expect([made.names.size, typeOf("Postcode2"), typeOf("VetPc"), typeOf("Postcode")]).toEqual([3, "Postcode", "Postcode", undefined]);
    expect(questions.find(({ formName }) => formName === "Dogs")!.columns.map(({ formName }) => formName)).toContain("Trading");
    expect(questions.find(({ formName }) => formName === "Show2")!.options!.map(({ value }) => value)).toEqual(["Postcode", "Show"]);
    expect(made.set.questionPages.flatMap(({ questionTriggers }) => questionTriggers).map(({ action, rules }) => [action, rules[0]!.testQuestionName, rules[0]!.testValue])).toEqual([["Show", "Show2", "Show"]]);
  });
});

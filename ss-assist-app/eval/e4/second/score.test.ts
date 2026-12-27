import { describe, expect, it } from "vitest";
import { newColumn, newQuestion } from "../../../src/domain/change/apply";
import type { Question, QuestionSet, TableColumn } from "../../../src/domain/question-set/types";
import { loadE4 } from "../build";
import type { RunFacts } from "../pass-marks";
import { rule, show } from "../perfect-build";
import { plainForm } from "../plain-form";
import { judgePlainMarks, PLAIN_MARKS, plainReport } from "../plain-marks";
import type { SectionReason } from "../score-key";
import { scoreSuggestions } from "../suggest";
import { ANSWER_KEY, HIDDEN_NEEDS } from "./answer-key";
import { moreThan, perfectSecond, showWhen } from "./perfect-build";
import { LIST_REF, scoreSecond } from "./score";
import { SECOND_SUBJECT, SECOND_TRACE } from "./subject";
import { NOT_NEEDED } from "./words";

// The scorer of the second specification with the five pass marks. No test calls a model.

type Change = (set: QuestionSet) => void;
const RUN: RunFacts = { complete: true, failedSections: [], durationMs: 10 * 60_000 };
const FORM = plainForm(loadE4("motor-trade-pdf").sections, SECOND_TRACE);
const said = (reason: string): SectionReason[] => [{ sectionId: "section-1", title: "Start", state: "built", reason }];

const questionsOf = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions);
const ownOf = (set: QuestionSet, ref: string) => questionsOf(set).flatMap((question): (Question | TableColumn)[] => [question, ...question.columns]).find(({ formName }) => formName === `F${ref}`)!;
const tableOf = (set: QuestionSet, name: string) => questionsOf(set).find(({ formName }) => formName === name)!;
const edit = (ref: string, fields: Partial<Question>): Change => (set) => void Object.assign(ownOf(set, ref), fields);
const remove = (...refs: string[]): Change => (set) => {
  const isOther = ({ formName }: { formName: string | null }) => !refs.some((ref) => formName === `F${ref}`);
  for (const page of set.questionPages) {
    page.questions = page.questions.filter(isOther);
    for (const question of page.questions) question.columns = question.columns.filter(isOther);
  }
};
const choices = (...values: string[]) => values.map((value) => ({ key: value, value }));
const add = (text: string, controlType = "YesNo", options: string[] = [], required = true): Change => (set) => void set.questionPages[1]!.questions.push(newQuestion({ formName: `X${questionsOf(set).length}`, text, controlType, required, options: options.map((value) => ({ key: value, value })) }));
const addTo = (table: string, text: string, controlType = "YesNo", options: string[] = []): Change => (set) => void tableOf(set, table).columns.push(newColumn({ formName: `X${tableOf(set, table).columns.length}`, text, controlType, required: true, options: options.map((value) => ({ key: value, value })) }));
const drop = (target: string): Change => (set) => {
  for (const page of set.questionPages) page.questionTriggers = page.questionTriggers.filter(({ targetQuestion }) => targetQuestion !== target);
};
const trigger = (...triggers: ReturnType<typeof show>[]): Change => (set) => void set.questionPages[0]!.questionTriggers.push(...triggers);
const all = (...changes: Change[]): Change => (set) => changes.forEach((change) => change(set));

// The box for notes that each new scheme has.
const editNotes = (fields: Partial<Question>): Change => (set) => void Object.assign(tableOf(set, "AdditionalNotes"), fields);
const removeNotes: Change = (set) => {
  for (const page of set.questionPages) page.questions = page.questions.filter(({ formName }) => formName !== "AdditionalNotes");
};

const scoreAfter = (change: Change, reasons: SectionReason[] = []) => {
  const set = perfectSecond();
  change(set);
  return scoreSecond(set, reasons, FORM);
};
const judge = (change: Change, reasons: SectionReason[] = [], run: Partial<RunFacts> = {}) => judgePlainMarks(scoreAfter(change, reasons), { ...RUN, ...run }, reasons, SECOND_SUBJECT);
// The marks that do not pass.
const statesAfter = (...args: Parameters<typeof judge>) => Object.fromEntries(judge(...args).filter(({ state }) => state !== "pass").map(({ id, state }) => [id, state]));
const aboutOf = (id: string, ...args: Parameters<typeof judge>) => judge(...args).find((mark) => mark.id === id)!.about.join("\n");
const fieldName = ({ ref, place }: { ref: string; place: string }) => (place === "driver" ? `Drivers_F${ref}` : place === "vehicle" ? `Vehicles_F${ref}` : `F${ref}`);

const NO_CLAIMS = ["None", "1", "2", "3", "4", "5 or more"];
const USES = ["Motor trade business only", "Motor trade business plus social, domestic and pleasure"];
const FIVE = "Has the business or any driver had an accident, loss or claim in the last five years, whether or not an insurer paid for it?";

describe("a right build", () => {
  it("passes the five marks, which are those of the plain specification", () => {
    expect(judge(() => undefined).map(({ id, state }) => [id, state])).toEqual(PLAIN_MARKS.map(({ id }) => [id, "pass"]));
    const score = scoreAfter(() => undefined);
    expect(score).toMatchObject({ approved: null, built: { of: 66, passed: 66 }, condition: { of: 19, passed: 19 }, unusable: [], doubts: [], invented: [], supported: [], toCheck: [] });
    expect(plainReport(score, SECOND_SUBJECT)).toEqual({ basicFailures: [], built: { of: 66, passed: 66, withNoFault: 66 }, faults: [], misses: [] });
  });

  it.each<[string, Change]>([
    ["one tick list for the security", all(remove("P4A", "P4B", "P4C", "P4D"), add("Security at the premises", "CheckBox", ["Intruder alarm", "CCTV", "Locked compound", "Key safe"], false))],
    ["a required yes or no question for each kind of security", all(...["P4A", "P4B", "P4C", "P4D"].map((ref) => edit(ref, { controlType: "YesNo", required: true })))],
    ["a required table of the losses", (set) => void (tableOf(set, "FH2").required = true)],
    ["a tick box for the confirmation", edit("H8", { controlType: "CheckBox" })],
    ["a lookup of the registration, with no question for the make and model", all(remove("V2"), edit("V1", { controlType: "DvlaLookup" }))],
    ["the drivers as a table with optional columns", (set) => {
      const table = tableOf(set, "Drivers");
      table.controlType = "TableControl";
      for (const column of table.columns) column.required = false;
    }],
    ["a postcode of the premises as a question of its own", add("Postcode of the premises", "Postcode")],
    ["the years of the bonus in words", all(edit("B17", { options: choices("None", "One", "Two", "Three", "Four", "Five or more") }), drop("FB18"), trigger(...["One", "Two", "Three", "Four", "Five or more"].map((years) => show("FB18", "FB17", years))))],
    ["the building sum insured with a condition on the owned building only", all(drop("FP8"), trigger(show("FP8", "FP6", "Owned")))],
  ])("passes with %s", (_name, change) => {
    expect(statesAfter(change)).toEqual({});
  });

  it("finds a question for the make and one for the model, and leaves the words to a person", () => {
    expect(statesAfter(all(edit("V2", { text: "Make" }), addTo("Vehicles", "Model", "Text")))).toEqual({ basic: "to-check", invented: "to-check" });
    expect(aboutOf("basic", edit("V2", { text: "Make" }))).toContain("does not ask for the model");
    expect(statesAfter(edit("V2", { text: "Make" }))).toMatchObject({ basic: "fail" });
  });
});

describe("a broken build fails the right mark", () => {
  it.each<[string, Change, Record<string, string>, RegExp]>([
    ["a missing basic question", remove("C5"), { basic: "fail", named: "fail" }, /C5 .*Why it is basic/],
    ["the no claims bonus for each driver", all(remove("B17"), addTo("Drivers", "Years of no claims bonus", "DropDown", NO_CLAIMS), drop("FB18"), trigger(...NO_CLAIMS.slice(1).map((years) => show("FB18", "Drivers_X11", years)))), { basic: "fail" }, /B17 .*asked for each driver/],
    ["the use one time for the policy", all(remove("D10"), add("Use", "DropDown", USES)), { basic: "fail" }, /D10 .*one time for the policy/],
    ["the use one time for the policy, in other words", all(remove("D10"), add("Class of use", "DropDown", USES)), { basic: "fail", invented: "to-check" }, /D10 .*one time for the policy/],
    ["five years of losses", edit("H1", { text: FIVE }), { basic: "fail", invented: "to-check", conditions: "to-check" }, /H1 .*wrong question.*three years/],
    ["five years of losses, in digits and other words", edit("H1", { text: "Any claims in the past 5 years?" }), { basic: "fail", invented: "to-check", conditions: "to-check" }, /H1 .*wrong question/],
    ["three years of convictions", edit("D7", { text: "Any motoring convictions in the last three years?" }), { basic: "fail", invented: "to-check", conditions: "to-check" }, /D7 .*wrong question/],
    ["a list with no answer that a rate needs", edit("B10", { options: choices("Vehicle sales", "Servicing and repairs", "Body repairs", "Tyre and exhaust fitting", "Valeting", "Breakdown and recovery") }), { basic: "fail" }, /B10 .*MOT testing/],
    ["a list that sends another answer than its label", edit("V3", { options: [...choices("Car", "Van", "Motorcycle", "Recovery truck").slice(0, 3), { key: "Recovery truck", value: "Van" }] }), { basic: "fail" }, /V3 /],
    ["a missing column of the losses", (set) => void (tableOf(set, "FH2").columns = tableOf(set, "FH2").columns.filter(({ text }) => text !== "Amount outstanding")), { basic: "fail" }, /H2 .*amount outstanding/],
    ["the losses as a text box", all(remove("H2"), drop("FH2"), add("Details of the losses", "TextArea"), (set) => trigger(show(questionsOf(set).find(({ text }) => text === "Details of the losses")!.formName!, "FH1", "Yes"))(set)), { basic: "fail", invented: "to-check", conditions: "to-check" }, /H2 .*no line for each loss/],
    ["a basic question that is not required", edit("D9", { required: false }), { basic: "fail" }, /D9 .*not required/],
    ["a required tick box for a kind of security", edit("P4A", { required: true }), { basic: "fail" }, /P4 .*no such security/],
    ["no question about the alarm", remove("P4A"), { basic: "fail" }, /P4 .*Intruder alarm/],
    ["an amount as text", edit("V4", { controlType: "Text" }), { basic: "fail" }, /V4 .*need a number/],
    ["a birth date as text", edit("D2", { controlType: "Text" }), { basic: "fail" }, /D2 .*need a date/],
    ["a start date of another type", edit("B14", { controlType: "DatePicker" }), { basic: "fail" }, /B14 /],
    ["premises with no postcode", edit("P1", { controlType: "TextArea" }), { basic: "fail" }, /P1 .*postcode/],
    ["the learner's companion for each driver", all(remove("D12"), drop("FD12"), addTo("Drivers", "Name of the person who sits beside the learner", "Text"), trigger(show("Drivers_X11", "Drivers_FD4", "Provisional"))), { basic: "fail" }, /D12 .*for each driver/],
  ])("%s", (_name, change, states, about) => {
    expect(statesAfter(change)).toEqual(states);
    expect(aboutOf("basic", change)).toMatch(about);
  });

  it.each<[string, Change, RegExp]>([
    ["a lost condition", drop("FB9"), /B9/],
    ["a condition with one of its two answers", all(drop("FP8"), trigger(show("FP8", "FP5", "Yes"))), /P8.*FP6 has no answer/],
    ["two answers of which one is sufficient", all(drop("FP8"), trigger(show("FP8", "FP5", "Yes"), show("FP8", "FP6", "Owned"))), /P8/],
    ["a condition with one of the two company types", all(drop("FB3"), trigger(show("FB3", "FB2", "Limited company"))), /B3/],
    ["a condition with the wrong answer", all(drop("FC7"), trigger(show("FC7", "FC6", "No"))), /C7/],
    ["a lower amount", all(drop("Vehicles_FV8"), trigger(showWhen("Vehicles_FV8", moreThan("Vehicles_FV4", "25000")))), /V8/],
    ["a higher amount", all(drop("Vehicles_FV8"), trigger(showWhen("Vehicles_FV8", moreThan("Vehicles_FV4", "35000")))), /V8/],
    ["at least the amount", all(drop("Vehicles_FV8"), trigger(showWhen("Vehicles_FV8", moreThan("Vehicles_FV4", "29999")))), /V8/],
    ["a lost condition in a list", drop("Vehicles_FV7"), /V7/],
    ["a vehicle list that always shows", drop("Vehicles"), new RegExp(LIST_REF)],
  ])("%s", (_name, change, about) => {
    expect(statesAfter(change).conditions).toBe("fail");
    expect(statesAfter(change).basic).toBeUndefined();
    expect(aboutOf("conditions", change)).toMatch(about);
  });

  it.each<[string, Change]>([
    ["an invented question", add("Is there a swimming pool?")],
    ["the policy term, which never changes", add("Policy term", "DropDown", ["12 months"])],
    ["the age beside the date of birth", addTo("Drivers", "Age", "Number")],
    ["a second copy", add("Annual turnover", "Money")],
    ["a column of the losses that the text does not ask for", addTo("FH2", "Name of the adjuster", "Text")],
  ])("%s", (_name, change) => {
    expect(statesAfter(change)).toEqual({ invented: "fail" });
  });

  it("a condition on a question that always applies", () => {
    expect(statesAfter(trigger(show("FC5", "FC4", "Yes")))).toEqual({ invented: "fail", conditions: "fail" });
  });

  it("a question that is not basic and has no message", () => {
    expect(statesAfter(remove("B7"))).toEqual({ named: "fail" });
    expect(statesAfter(remove("B7"), said("Is the postal address of the business necessary?"))).toEqual({ named: "to-check" });
  });

  it("a run that is too long or not complete", () => {
    expect(statesAfter(() => undefined, [], { durationMs: 15 * 60_000 + 1 })).toEqual({ minutes: "fail" });
    expect(statesAfter(() => undefined, [], { complete: false })).toEqual({ named: "fail", minutes: "to-check" });
  });
});

describe("each question of the key", () => {
  // Each score tries many answers, so one build has the same fault for more than one question.
  const basic = ANSWER_KEY.filter((item) => item.basic);
  const refsOf = (items: readonly { ref: string }[]) => items.map(({ ref }) => ref);
  const BATCHES = Array.from({ length: 6 }, (_, batch) => batch);
  const batchOf = <T>(items: readonly T[], batch: number) => items.filter((_, index) => index % BATCHES.length === batch);
  const formRefs = (ref: string) => (ref === "P4" ? ["P4A", "P4B", "P4C", "P4D"] : [ref]);

  it.each(BATCHES)("is missing when the build does not have it, batch %i", (batch) => {
    const items = batchOf(ANSWER_KEY, batch);
    const change = all(remove(...refsOf(items).flatMap(formRefs)), removeNotes);
    expect(refsOf(scoreAfter(change).missingWithoutReason)).toEqual(refsOf(items));
    const about = aboutOf("basic", change);
    expect(refsOf(items.filter((item) => item.basic && !about.includes(`${item.ref} ${item.text} Why it is basic`)))).toEqual([]);
    expect(statesAfter(change)).toMatchObject({ basic: "fail", named: "fail" });
  });

  it.each(BATCHES)("never passes in words that code does not know, batch %i", (batch) => {
    const items = batchOf(basic.filter(({ ref }) => ref !== "P4"), batch);
    const change = all(...items.map(({ ref }, index) => edit(ref, { text: `Zebra crossing ${"abcdefghijkl"[index]}` })));
    const about = aboutOf("basic", change);
    expect(refsOf(items.filter(({ ref, text }) => !about.includes(`${ref} ${text}`)))).toEqual([]);
    expect(statesAfter(change).basic).toBe("to-check");
  });

  it("cannot do its job when a basic one is not required", () => {
    const items = basic.filter(({ required }) => required === true);
    expect(refsOf(scoreAfter(all(...items.map(({ ref }) => edit(ref, { required: false })))).unusable!)).toEqual(refsOf(items));
  });

  it("fails when its condition is lost", () => {
    const items = ANSWER_KEY.filter(({ showWhen: any, showWhenAll }) => any !== undefined || showWhenAll !== undefined);
    expect(items).toHaveLength(18);
    expect(refsOf(scoreAfter(all(...items.map((item) => drop(fieldName(item))))).condition.failed)).toEqual(refsOf(items));
  });

  it("cannot do its job when its list lost a necessary answer, and is to check for another lost answer", () => {
    const lists = ANSWER_KEY.filter(({ ref, options }) => options !== undefined && ref !== "P4");
    for (let index = 0; index < 7; index += 1) {
      const items = lists.filter(({ options }) => options!.length > index);
      const { unusable, doubts } = scoreAfter(all(...items.map(({ ref }): Change => (set) => void ownOf(set, ref).options!.splice(index, 1))));
      const isNeeded = ({ ref, options }: (typeof items)[number]) => !(NOT_NEEDED[ref] ?? []).includes(options![index]![0]!);
      const own = (found: readonly { ref: string }[]) => refsOf(found).filter((ref) => refsOf(items).includes(ref));
      expect(own(unusable!)).toEqual(refsOf(items.filter(isNeeded)));
      expect(own(doubts!)).toEqual(refsOf(items.filter((item) => !isNeeded(item))));
    }
  });
});

describe("what code cannot decide is to check", () => {
  it.each<[string, Change, RegExp]>([
    ["a period with no number", edit("H1", { text: "Has the business had any claims?" }), /H1 .*does not say the number/],
    ["an option that is possibly the missing one", edit("B10", { options: choices("Vehicle sales", "Servicing and repairs", "Body repairs", "Tyre and exhaust fitting", "Valeting", "Breakdown and recovery", "Testing station") }), /B10 .*MOT testing.*Testing station/],
    ["one more option", (set) => void ownOf(set, "D3").options!.push({ key: "Casual driver", value: "Casual driver" }), /D3 .*Casual driver/],
    ["a label that is not the answer", (set) => void (ownOf(set, "P2").options![0]!.key = "Unit"), /P2 .*Unit/],
    ["a column that is possibly the missing one", (set) => void (tableOf(set, "FH2").columns.find(({ text }) => text === "What happened")!.text = "Cause"), /H2 .*what happened.*Cause/],
    ["a column in other words", (set) => void (tableOf(set, "FH2").columns.find(({ text }) => text === "At fault")!.text = "Fault of a third party?"), /H2 .*Fault of a third party/],
    ["a condition on a column of the losses", trigger(show("FH2_FFault", "FC4", "Yes")), /H2 .*hides a column.*At fault/],
    ["a list that takes too few drivers", (set) => void (tableOf(set, "Drivers").maxPageLimit = 10), /D1 .*takes 10 drivers/],
    ["a yes or no question for the owned building", all(edit("P6", { controlType: "YesNo", text: "Does the business own the building?", options: [] }), drop("FP8"), trigger(showWhen("FP8", rule("FP5", "Yes"), rule("FP6", "Yes")))), /P6 .*yes or no question/],
    ["the years of the bonus as a number", all(edit("B17", { controlType: "Number", options: [] }), drop("FB18"), trigger(showWhen("FB18", moreThan("FB17", "0")))), /B17 .*number/],
  ])("%s", (_name, change, about) => {
    const states = statesAfter(change);
    expect(states.basic).toBe("to-check");
    expect(Object.values(states)).not.toContain("fail");
    expect(aboutOf("basic", change)).toMatch(about);
  });

  it("reads the question about the trading time also when it asks the opposite", () => {
    const text = "Has the business been trading for less than three years?";
    expect(statesAfter(all(edit("B8", { text }), drop("FB9"), trigger(show("FB9", "FB8", "Yes"))))).toEqual({ basic: "to-check", invented: "to-check", conditions: "to-check" });
    expect(statesAfter(edit("B8", { text })).conditions).toBe("fail");
  });

  it("does not judge a condition on a list with an answer that code does not know", () => {
    const change: Change = (set) => void ownOf(set, "D4").options!.push({ key: "Learner", value: "Learner" });
    expect(statesAfter(change)).toEqual({ basic: "to-check", conditions: "to-check" });
    expect(aboutOf("conditions", change)).toMatch(/D12.*D4 has an answer/);
  });

  it("fails a lost condition also when the build asks about it", () => {
    expect(statesAfter(drop("FC9"), said("Should the employer reference number show only when the cover is chosen?"))).toEqual({ conditions: "fail" });
  });
});

// One possible build in other words. No real build gave these wordings.
const OTHER_WORDS: Readonly<Record<string, string>> = {
  B1: "What is the company called?", B2: "Legal status of the business", B3: "Companies House registration no.", B4: "Who is the main contact?", B5: "Email", B6: "Contact number", B7: "Correspondence address",
  B8: "Trading for 3 years or more?", B9: "Years the owner has worked in the trade", B10: "Primary trade activity", B11: "Estimated turnover (£)", B12: "Do you spray paint?", B13: "Spray booth used for all work?", B14: "When should cover begin?",
  B15: "Who insures the business at the moment?", B16: "Premium hoped for", B17: "NCB years", B18: "Which kind of policy was the NCB earned on?", C1: "Cover type", C2: "Maximum indemnity per vehicle", C3: "Excess chosen", C4: "Demonstration cover?", C5: "Any driving abroad?",
  C6: "Public/products liability?", C7: "Limit of indemnity for public liability", C8: "Employers' liability?", C9: "ERN", C10: "Trade plates held?", C11: "Number of trade plate sets",
  P1: "Trading address", P2: "What kind of premises is it?", P3: "Most the vehicles on site could be worth at one time", P5: "Do you want to insure the premises?", P6: "Building tenure", P7: "Tools & equipment", P8: "Buildings sum insured",
  D1: "Driver name", D2: "DOB", D3: "Role", D4: "Licence type", D5: "How long has the licence been held?", D6: "Licence no.", D7: "Driving convictions in the past 5 years?", D8: "Conviction details", D9: "Any DVLA notifiable medical conditions?", D10: "Class of use", D11: "Entitled to drive over 3.5 tonnes?", D12: "Who will accompany the provisional driver?",
  V0: "Are there any vehicles owned by the business?", V1: "Vehicle registration", V2: "Vehicle make/model", V3: "Vehicle type", V4: "Current value", V5: "Overnight location", V6: "Any modifications?", V7: "Describe the modifications", V8: "Tracker fitted?",
  H1: "Any accidents, losses or claims in the past 3 years?", H2: "Claims history", H3: "Has any insurer declined, cancelled or applied special terms?", H4: "Give details of the refusal or special terms", H5: "Any bankruptcy, insolvency or CCJs?", H6: "Any unspent criminal convictions?", H7: "Additional information", H8: "I confirm all driving licences were checked",
};

describe("the box for notes that each new scheme has", () => {
  const noBox = remove("H7");
  const matchOf = (change: Change) => scoreAfter(change).matches.find(({ ref }) => ref === "H7");
  const message = said("The optional notes box for anything else the underwriter should know is already on the page as the question AdditionalNotes, so no change adds it.");

  it("answers the question about anything else", () => {
    expect(matchOf(noBox)).toEqual({ ref: "H7", built: "AdditionalNotes", text: "Additional Notes (answered by a question that each new scheme has)", by: "accepted" });
    expect(statesAfter(noBox)).toEqual({});
    expect(statesAfter(noBox, message)).toEqual({});
  });

  it("does not count when the build has a question of its own", () => {
    expect(matchOf(() => undefined)).toMatchObject({ built: "FH7", by: "text" });
  });

  it.each<[string, Change]>([
    ["is not in the set", removeNotes],
    ["is not a text area", editNotes({ controlType: "Text" })],
    ["is required", editNotes({ required: true })],
    ["asks something else", editNotes({ text: "Name of the broker" })],
    ["does not show", editNotes({ showOnFirstPremiumQuote: false })],
  ])("does not answer it when the box %s, also with a message that it does", (_name, change) => {
    expect(matchOf(all(noBox, change))).toBeUndefined();
    expect(statesAfter(all(noBox, change))).toEqual({ named: "fail" });
    expect(statesAfter(all(noBox, change), message)).toEqual({ named: "fail" });
  });
});

describe("a question that is asked twice", () => {
  const CONFIRM = "Confirm that the business has seen the driving licence of every person on the list";

  it.each<[string, Change, RegExp]>([
    ["in the words of the key", add("Annual turnover", "Money"), /^Asked twice, as FB11 and X\d+: "Annual turnover"/m],
    ["in the same other words", all(edit("H8", { text: CONFIRM }), add(CONFIRM)), /^Asked twice, as (FH8 and X\d+|X\d+ and FH8): "Confirm that/m],
    ["in a list too", addTo("Drivers", "Annual turnover", "Money"), /^Asked twice, as FB11 and Drivers_X\d+: /m],
  ])("fails the same mark, with both form names, %s", (_name, change, about) => {
    expect(statesAfter(change).invented).toBe("fail");
    expect(aboutOf("invented", change)).toMatch(about);
  });

  it("does not say so for a question in the words of no other one, or in the same words about another list", () => {
    expect(aboutOf("invented", add("Is there a swimming pool?"))).not.toContain("Asked twice");
    expect(aboutOf("invented", all(edit("V3", { text: "Category" }), addTo("Drivers", "Category", "Text")))).not.toContain("Asked twice");
  });

  it("does not hide a missing question", () => {
    expect(statesAfter(all(remove("C5"), edit("H8", { text: CONFIRM }), add(CONFIRM)))).toMatchObject({ basic: "fail", named: "fail", invented: "fail" });
  });
});

describe("a question that only its options identify", () => {
  const TYPES = ["Sole trader", "Partnership", "Limited company", "Limited liability partnership"];
  const NAMED = "Is the business a sole trader, a partnership, a limited company or a limited liability partnership?";
  const LANDLORD = "Is the landlord a sole trader, a partnership, a limited company or a limited liability partnership?";
  const matchOf = (ref: string, change: Change) => scoreAfter(change).matches.find((match) => match.ref === ref);

  it.each<[string, string]>([
    ["B2", NAMED],
    ["P2", "Are the premises a commercial unit, a railway arch, an open yard or the owner's home?"],
    ["D4", "Is the licence full UK, full EU, provisional or other?"],
    ["V3", "Is the vehicle a car, a van, a motorcycle or a recovery truck?"],
  ])("matches %s, with its wording to check", (ref, text) => {
    const change = edit(ref, { text });
    expect(matchOf(ref, change)).toMatchObject({ text, by: "to-check" });
    expect(statesAfter(change).basic).toBe("to-check");
    expect(Object.values(statesAfter(change))).not.toContain("fail");
  });

  it("judges the condition that the question controls", () => {
    expect(scoreAfter(edit("B2", { text: NAMED })).condition).toMatchObject({ passed: 19, notJudged: [] });
    expect(scoreAfter(all(edit("B2", { text: NAMED }), drop("FB3"))).condition.failed.map(({ ref }) => ref)).toEqual(["B3"]);
  });

  it("does not match a question about something else with the same options", () => {
    const missing = edit("B2", { text: LANDLORD });
    expect(matchOf("B2", missing)).toBeUndefined();
    expect(statesAfter(missing).named).toBe("fail");
    // With the right one beside it, only the right one matches, and the other one is invented.
    const beside = all(edit("B2", { text: NAMED }), add(LANDLORD, "DropDown", TYPES));
    expect(matchOf("B2", beside)).toMatchObject({ text: NAMED });
    expect(scoreAfter(beside).invented.map(({ text }) => text)).toEqual([LANDLORD]);
    expect(statesAfter(beside).invented).toBe("fail");
  });

  it("does not choose between two questions with the same options and the same subject", () => {
    const change = all(edit("B2", { text: NAMED }), add("Is the business of the landlord a sole trader, a partnership, a limited company or a limited liability partnership?", "DropDown", TYPES));
    expect(matchOf("B2", change)).toBeUndefined();
    expect(statesAfter(change).named).toBe("fail");
  });

  it("does not match a list with one more or one less option, or a missing question", () => {
    expect(matchOf("B2", edit("B2", { text: NAMED, options: choices(...TYPES, "Charity") }))).toBeUndefined();
    expect(matchOf("B2", edit("B2", { text: NAMED, options: choices(...TYPES.slice(1)) }))).toBeUndefined();
    expect(statesAfter(remove("B2"))).toMatchObject({ basic: "fail", named: "fail" });
  });
});

describe("a right build in other words", () => {
  const change: Change = (set) => {
    for (const [ref, text] of Object.entries(OTHER_WORDS)) ownOf(set, ref).text = text;
  };
  it("matches each question with the right one, and passes none of the wordings", () => {
    expect(Object.keys(OTHER_WORDS)).toEqual(ANSWER_KEY.map(({ ref }) => ref).filter((ref) => ref !== "P4"));
    const score = scoreAfter(change);
    const wrong = score.matches.filter(({ ref, built }) => ref !== "P4" && !built.split("_").includes(`F${ref}`));
    expect(wrong).toEqual([]);
    expect(score.missingWithoutReason).toEqual([]);
    expect(score.toCheck).toHaveLength(65);
    expect(statesAfter(change)).toEqual({ basic: "to-check", invented: "to-check", conditions: "to-check" });
  });
});

describe("the hidden needs", () => {
  it("have a score of their own: found by a suggestion, or in the build already", () => {
    const suggest = (text: string, table: string | null = null) => ({ text, table, quote: "", reason: "", near: [] }) as unknown as Parameters<typeof scoreSuggestions>[0]["suggestions"][number];
    const set = perfectSecond();
    add("What is the annual wage bill?", "Money")(set);
    const score = scoreSuggestions({ suggestions: [suggest("Do you attend breakdowns on motorways?"), suggest("What is the brake horsepower?", "Vehicles")], dropped: [], notes: [], droppedNotes: 0 }, set, HIDDEN_NEEDS);
    expect(score.found.map(({ about }) => about)).toEqual([HIDDEN_NEEDS[3]!.about, HIDDEN_NEEDS[4]!.about]);
    expect(score.inBuild).toEqual([HIDDEN_NEEDS[0]!.about]);
    expect(score.missed).toHaveLength(3);
  });

  it("are to check in the build, because the words do not prove the meaning", () => {
    expect(statesAfter(add("What is the annual wage bill?", "Money"))).toEqual({ invented: "to-check" });
    expect(scoreAfter(add("Does the business sell petrol?")).supported).toHaveLength(1);
  });

  it("find none in a right build", () => {
    expect(scoreSuggestions({ suggestions: [], dropped: [], notes: [], droppedNotes: 0 }, perfectSecond(), HIDDEN_NEEDS)).toMatchObject({ found: [], inBuild: [], missed: HIDDEN_NEEDS.map(({ about }) => about) });
  });
});

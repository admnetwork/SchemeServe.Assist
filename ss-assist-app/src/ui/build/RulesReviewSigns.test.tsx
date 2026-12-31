// @vitest-environment jsdom
import { cleanup, configure, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { given } from "../../../test/rule-match";
import { test } from "../../../test/rule-result";
import { adds, decline, listSpec, refer } from "../../../test/rules-review";
import { details, open, press, pressIn, row, sourceLines, status, suggestionFor, without } from "../../../test/rules-review-view";
import { ALL_ROWS_TEXT } from "../../domain/build/rules/result";
import { RULES_TEXT } from "./rules-review-text";

// What Assist took from a text by itself, and must show (slice 18 Task 8d): a number, an endorsement that the text does not name, a rule on
// each property, and the notes of a section. Synthetic values only.

beforeEach(() => configure({ reactStrictMode: true }));
afterEach(() => {
  cleanup();
  configure({ reactStrictMode: false });
});

const ROWS = "\n## 2. Endorsements\n\n| Ref | Title | Wording |\n| --- | --- | --- |\n| E1 | Alarm | An alarm is set each night. |\n| E2 | Fence | The fence is two metres. |\n";
const none = { kind: "endorsement-trigger" as const, endorsement: null, reason: null, authorityLevel: null };
const dogs = (quote: string, more: object, ...tests: ReturnType<typeof test>[]) => given(quote, { anyOf: [tests], reason: "Many dogs", ...more });
const NO_NUMBER = { "- Refer over": [dogs("Refer over 20 dogs", { authorityLevel: 5 }, test("Dogs", "more-than"))] };
const NO_NAME = { "- No fence": [given("No fence needs an endorsement", { ...none, anyOf: [[test("FenceYN", "is", "No")]] })] };
const picker = (name: RegExp) => row(name).getByRole<HTMLSelectElement>("combobox", { name: /^Endorsement/ });

it("asks if the number that Assist took from the text is correct, with the quote beside it", async () => {
  await open(listSpec("Refer over 20 dogs"), NO_NUMBER);
  const rule = /^Refers when the answer to “The Dogs” is over 20/;
  expect(status()).toContain("1 decision is open");
  expect(row(rule).getByText(RULES_TEXT.why.number)).toBeTruthy();
  expect(sourceLines(rule)[0]).toMatch(/“Refer over 20 dogs”.+Assist took this number from the text: 20\./);
  pressIn(rule, "Accept the number");
  expect(status()).toContain("No decision is open");
  expect(row(rule).getByText(RULES_TEXT.states.built)).toBeTruthy();
  // The mark stays, because the number is still from Assist.
  expect(sourceLines(rule)[0]).toContain("Assist took this number from the text");
  pressIn(rule, RULES_TEXT.setBack);
  expect(status()).toContain("1 decision is open");
});

it("says that one accept takes the number and builds the rule without its open part", async () => {
  await open(listSpec("Refer over 20 dogs"), { "- Refer over": [dogs("Refer over 20 dogs", { authorityLevel: 5, untested: "Unless agreed", untestedKinds: ["exception"] }, test("Dogs", "more-than"))] });
  pressIn(/^Refers when/, "Accept the number, and build it without that part");
  expect(status()).toContain("No decision is open");
});

it("asks which endorsement a text means, and shows its conditions", async () => {
  const { activity } = await open(`${listSpec("No fence needs an endorsement")}${ROWS}`, NO_NAME);
  const rule = /^Adds an endorsement when the answer to “The FenceYN” is No/;
  expect(row(rule).getByText("Which endorsement does this text mean?")).toBeTruthy();
  expect([...picker(rule).options].map(({ text }) => text)).toEqual(["Choose an endorsement", "Endorsement E1: Alarm", "Endorsement E2: Fence"]);
  // An accept cannot answer this question.
  expect(row(rule).queryByRole("button", { name: /^(Accept|Build)/ })).toBeNull();
  picker(rule).focus();
  fireEvent.change(picker(rule), { target: { value: "E2" } });
  const named = /^Adds endorsement E2 when the answer to “The FenceYN” is No/;
  expect(status()).toMatch(/^Endorsement E2: Fence.+No decision is open/);
  expect(document.activeElement).toBe(picker(named));
  expect(picker(named).value).toBe("E2");
  // The choice counts as a decision that a click can lose.
  expect(activity).toHaveBeenLastCalledWith({ running: false, decisions: 1 });
  pressIn(named, RULES_TEXT.setBack);
  expect(row(rule).getByText("Which endorsement does this text mean?")).toBeTruthy();
  pressIn(rule, RULES_TEXT.leaveOut);
  expect(status()).toContain("No decision is open");
});

it("says what to do when the specification has no endorsement to choose", async () => {
  await open(listSpec("No fence needs an endorsement"), NO_NAME);
  expect(row(/^Adds an endorsement/).getByText(RULES_TEXT.noEndorsements)).toBeTruthy();
  expect(row(/^Adds an endorsement/).queryByRole("combobox", { name: /^Endorsement/ })).toBeNull();
});

it("shows a text with no endorsement at the rule with the same conditions, and the person can take it out", async () => {
  await open(`${listSpec("Add E1 with no fence", "A site with no fence")}${ROWS}`, {
    "- Add E1": [adds("Add E1 with no fence", "E1", { anyOf: [[test("FenceYN", "is", "No")]] })],
    "- A site": [given("A site with no fence", { ...none, anyOf: [[test("FenceYN", "is", "No")]] })],
  });
  press(/^Open the list: Rules that add/);
  const rule = /^Adds endorsement E1/;
  expect(sourceLines(rule)[1]).toMatch(/“A site with no fence”.+This text names no endorsement\. Assist matched it because the conditions are the same\./);
  expect(row(rule).queryByText(RULES_TEXT.covered)).toBeNull();
  pressIn(rule, RULES_TEXT.takeOut);
  expect(row(/^Adds an endorsement when/).getByText("Which endorsement does this text mean?")).toBeTruthy();
});

it("does not say that the conditions are the same when they are narrower", async () => {
  await open(`${listSpec("Add E1 over 30 dogs", "31 to 90 dogs")}${ROWS}`, {
    "- Add E1": [adds("Add E1 over 30 dogs", "E1", { anyOf: [[test("Dogs", "more-than", "30")]] })],
    "- 31 to": [dogs("31 to 90 dogs", none, test("Dogs", "at-least", "31"), test("Dogs", "at-most", "90"))],
  });
  press(/^Open the list: Rules that add/);
  const [, line] = sourceLines(/^Adds endorsement E1/);
  expect(line).toContain("This text names no endorsement. Assist matched it because its conditions are inside the conditions of this rule.");
  expect(line).toMatch(/Adds an endorsement when.+31 or over/);
});

it("says that a rule on each property also applies when only some of them match, at the item and in a group", async () => {
  const words = "This rule also applies when only some of the rows match.";
  const all = { untested: "If all the buildings are empty", untestedKinds: ["all-rows" as const] };
  await open(listSpec("Refer A"), { "- Refer A": [refer("Refer A", "VetYN", all)] });
  expect(row(/The VetYN/).getByText(words)).toBeTruthy();
  cleanup();
  await open(listSpec("Refer A", "Decline B", "Refer C"), { "- Refer A": [refer("Refer A", "VetYN", all)], "- Decline B": [decline("Decline B", "FenceYN", all)], "- Refer C": [refer("Refer C", "AlarmYN")] });
  const group = within(screen.getByRole("group", { name: /^Do you build 2 rules that test only a part/ }));
  expect(group.getAllByText(words)).toHaveLength(2);
  expect(screen.getAllByText(words)).toHaveLength(2);
});

it("shows each note for a full section one time, above the rules and with no click", async () => {
  const note = "These apply unless the owner says that they refer.";
  await open(`## 1. Rules\n\n${note}\n\n- Refer A\n- Nothing here\n`, { "- Refer A": [refer("Refer A", "VetYN", { authorityLevel: null })] });
  const list = screen.getByRole("list", { name: "Notes for a full section" });
  expect(within(list).getByText(note)).toBeTruthy();
  expect(list.textContent).toContain('"1. Rules"');
  expect(list.compareDocumentPosition(row(/The VetYN/).getByRole("combobox")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The list of the texts with no rule does not have it again.
  press(`Open the list: ${RULES_TEXT.noRule}`);
  expect(within(screen.getByRole("list", { name: RULES_TEXT.noRule })).getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getAllByText(note)).toHaveLength(1);
  press("Close the list: Notes for a full section");
  expect(screen.queryByText(note)).toBeNull();
});

const lacksVet = (quote: string) => decline(quote, "VetYN", { anyOf: [], untested: "If a vet visits", untestedKinds: ["missing-fact"] });
const THREE = `${listSpec("Decline A with no vet", "Decline B with no vet", "Decline C on an island")}\n## 2. Notes\n\nA vet must visit each dog.\n`;
const MISSING = { "- Decline A": [lacksVet("Decline A with no vet")], "- Decline B": [lacksVet("Decline B with no vet")], "- Decline C": [lacksVet("Decline C on an island")] };
const OTHER_PLACE = 'From the section "2. Notes": “A vet must visit each dog”';

it("shows the other rules that need the question of a group, and does not repeat the ones of the group", async () => {
  await open(THREE, MISSING, { set: without("VetYN"), suggestions: [suggestionFor(THREE, ["Decline A with no vet", "Decline B with no vet", "A vet must visit each dog"])] });
  const group = within(screen.getByRole("group", { name: "Do you add the question “Does a vet visit?” for 2 rules?" }));
  const others = group.getByRole("list", { name: "1 other text of the specification needs this answer. Assist does not read it again:" });
  expect(within(others).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([OTHER_PLACE]);
});

it("shows each rule that one question is for, where the person chooses the question", async () => {
  await open(THREE, MISSING, { set: without("VetYN"), suggestions: [suggestionFor(THREE, ["Decline A with no vet", "A vet must visit each dog"])] });
  const places = ['From the section "1. Rules": “Decline A with no vet”', OTHER_PLACE];
  const list = () => within(screen.getByRole("list", { name: "One question for 2 rules:" })).getAllByRole("listitem").map(({ textContent }) => textContent);
  const rule = /^If a vet visits|^Decline C/;
  press("Decide each rule: rules that need a fact");
  pressIn(rule, RULES_TEXT.addQuestion);
  expect(list()).toEqual(places);
  pressIn(rule, RULES_TEXT.addQuestion);
  press("Select rules for one question");
  expect(list()).toEqual(places);
});

it("tells two questions with the same words apart by their answers", async () => {
  const [one, two] = [suggestionFor(THREE, ["Decline A with no vet"]), suggestionFor(THREE, ["Decline A with no vet"], { id: "vet-list", type: "DropDown", options: ["Never", "Each month"] })];
  await open(THREE, MISSING, { set: without("VetYN"), suggestions: [one, two] });
  press("Select rules for one question");
  const options = [...screen.getByRole<HTMLSelectElement>("combobox", { name: /^Question for the selected rules/ }).options].slice(1).map(({ text }) => text);
  expect(new Set(options).size).toBe(2);
  expect(options[1]).toMatch(/^Does a vet visit\? \(.*Never, Each month\)$/);
});

it("shows a number that the text does not have, with the numbers of the text, until the person accepts it", async () => {
  await open(listSpec("Refer 5 to 9 dogs"), { "- Refer 5": [refer("Refer 5 to 9 dogs", "Dogs", { anyOf: [[test("Dogs", "at-least", "50")]] })] });
  expect(status()).toContain("1 decision is open");
  const rule = /^Refers when/;
  expect(row(rule).getByText("The rule has the number 50 for “The Dogs”. The text does not have this number. It has 5 and 9.")).toBeTruthy();
  expect(row(rule).getByText(RULES_TEXT.why.number)).toBeTruthy();
  pressIn(rule, RULES_TEXT.acceptNumber);
  expect(status()).toContain("No decision is open");
  // The difference stays on the page.
  expect(row(rule).getByText(/^The rule has the number 50/)).toBeTruthy();
});

it("asks when the limit of a rule is wrong by one, with the words of the text", async () => {
  await open(listSpec("Refer over twenty dogs"), { "- Refer": [dogs("Refer over twenty dogs", { authorityLevel: 5 }, test("Dogs", "at-least", "20"))] });
  expect(row(/^Refers when .*The Dogs/).getByText("The limit of the rule for “The Dogs” is wrong by one. The text says “over twenty”.")).toBeTruthy();
});

it("asks when a rule is on the wrong side of the limit", async () => {
  await open(listSpec("Decline over 20 dogs"), { "- Decline": [dogs("Decline over 20 dogs", { kind: "decline", authorityLevel: null }, test("Dogs", "at-most", "20"))] });
  expect(row(/^Declines when .*The Dogs/).getByText("The rule for “The Dogs” is on the wrong side of the limit. The text says “over 20”.")).toBeTruthy();
});

it("asks if a decline is about one row or about all rows, and says it one time", async () => {
  await open(listSpec("Decline a site with neither heat nor a roof"), { "- Decline": [decline("Decline a site with neither heat nor a roof", "Kennels_HeatedYN")] });
  const rule = /^Declines when .*, in one or more rows/;
  expect(row(rule).getByText(RULES_TEXT.rowsOrAll)).toBeTruthy();
  expect(row(rule).queryByText(RULES_TEXT.allRows)).toBeNull();
  expect(row(rule).getByText(ALL_ROWS_TEXT)).toBeTruthy();
  // Each part of the text has a condition, so the first answer builds the rule, and it says what it does.
  expect(row(rule).queryByText(RULES_TEXT.why.untested)).toBeNull();
  expect(row(rule).getAllByRole("button")[0]!.textContent).toBe("Build it for each row");
  expect(row(rule).getByText(/applies the rule when one or more rows match.+ With no rows, or with an empty answer, this rule does nothing\.$/)).toBeTruthy();
  pressIn(rule, "Build it for each row");
  expect(status()).toContain("No decision is open");
});

it("tells a text about the rules of a section apart from a text that gave no rule", async () => {
  await open("## 0. Purpose\n\nThis is a scheme.\n\n## 1. Rules\n\nThe owner can change each rule.\n\nA kennel with a pool is a high risk.\n\n- Refer A\n", { "- Refer A": [refer("Refer A", "VetYN")] });
  expect(within(screen.getByRole("list", { name: RULES_TEXT.notes })).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([expect.stringContaining("The owner can change each rule.")]);
  // The other text is the first one of the closed list, with a mark. Its section has a rule, so Assist can have missed one there.
  expect(screen.queryByText("A kennel with a pool is a high risk.")).toBeNull();
  press(RULES_TEXT.openGroup(RULES_TEXT.noRule, false));
  const [first, second] = within(screen.getByRole("list", { name: RULES_TEXT.noRule })).getAllByRole("listitem").map(({ textContent }) => textContent);
  expect(first).toContain("A kennel with a pool is a high risk.");
  expect(first).toContain("Assist made no rule from this text, and its section has rules.");
  expect(second).not.toContain("Assist made no rule from this text");
});

it("shows a row with no rule of a decline table open above the rules, and not in the closed list", async () => {
  await open("## 1. Decline rules\n\n| Ref | Text |\n| --- | --- |\n| D1 | No vet |\n| D2 | A pool |\n\nA kennel with a pool is a high risk.\n", { "| D1": [decline("No vet", "VetYN")] });
  const items = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").filter((one) => one.parentElement?.getAttribute("aria-label") === name).map(({ textContent }) => textContent);
  expect(items(RULES_TEXT.missedRows)).toEqual([expect.stringContaining("Text: A pool")]);
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.decline, false));
  const [list, rule] = [screen.getByRole("list", { name: RULES_TEXT.missedRows }), screen.getByRole("group", { name: /^Declines when/ })];
  expect(list.compareDocumentPosition(rule) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("list", { name: RULES_TEXT.notes })).toBeNull();
  press(RULES_TEXT.openGroup(RULES_TEXT.noRule, false));
  expect(items(RULES_TEXT.noRule)).toEqual([expect.stringContaining("A kennel with a pool is a high risk.")]);
  expect(screen.getByText(new RegExp(RULES_TEXT.noRuleNotes))).toBeTruthy();
});

it("shows the sentence above a list at the rule of each item", async () => {
  await open("## 1. Rules\n\nThe scheme is not intended for:\n\n- No vet\n", { "- No vet": [decline("No vet", "VetYN")] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.decline, false));
  expect(sourceLines(/^Declines when/)[0]).toContain("Above the list: “The scheme is not intended for:”");
});

it("says that a rule applies to each case with an answer, and offers the question first", async () => {
  const text = listSpec("Limit of 10 million refers");
  await open(text, { "- Limit": [refer("Limit of 10 million refers", "VetYN", { authorityLevel: 5, untested: "No question asks for the limit.", untestedKinds: ["missing-fact"] })] }, { suggestions: [suggestionFor(text, ["Limit of 10 million refers"], { text: "Which limit?" })] });
  const rule = /^Refers when .*The VetYN/;
  expect(screen.queryByRole("button", { name: /^Build all/ })).toBeNull();
  expect(row(rule).getByText("This rule refers each case with these answers. The text is about only some of them.", { exact: false })).toBeTruthy();
  const names = row(rule).getAllByRole("button").map(({ textContent }) => textContent);
  expect(names.slice(0, 3)).toEqual([RULES_TEXT.addQuestion, "Refer each case with these answers", RULES_TEXT.leaveOut]);
});

it("says above the rules which referrals have no level, with the rule and the level that already refer their cases", async () => {
  await open(listSpec("Refer over 30 dogs", "Refer over 20 dogs"), {
    "- Refer over 30": [dogs("Refer over 30 dogs", { authorityLevel: null }, test("Dogs", "more-than", "30"))],
    "- Refer over 20": [dogs("Refer over 20 dogs", { authorityLevel: 9 }, test("Dogs", "more-than", "20"))],
  });
  const list = within(screen.getByRole("list", { name: "1 referral has no authority level. A rule with a level already refers its cases." }));
  expect(list.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual([expect.stringMatching(/^Refers when .*Dogs.* over 20.* Authority level 9\. Its text with no level: “Refer over 30 dogs”\.$/)]);
});

it("says for which insurer a rule adds an endorsement, when an underwriter must add it for the other ones", async () => {
  await open(`${listSpec("No vet needs E1")}${ROWS}`, { "- No vet": [adds("No vet needs E1", "E1")] }, { insurers: [{ id: 5, name: "Kennel Mutual" }] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.trigger, false));
  details(/^Adds endorsement E1/);
  fireEvent.change(row(/^Adds endorsement E1/).getByRole("combobox", { name: /^Insurer/ }), { target: { value: "5" } });
  expect(within(screen.getByRole("list", { name: RULES_TEXT.byHand(2) })).getAllByRole("listitem")[0]!.textContent).toBe("Endorsement E1: Alarm. Its rule adds it only for Kennel Mutual. Add it by hand for each other insurer.");
});

it("says which endorsements no rule adds, and why", async () => {
  await open(`${listSpec("No vet needs E1")}${ROWS}`, { "- No vet": [adds("No vet needs E1", "E1")] });
  const list = () => within(screen.getByRole("list", { name: RULES_TEXT.byHand(1) })).getAllByRole("listitem").map(({ textContent }) => textContent);
  expect(list()).toEqual(["Endorsement E2: Fence. The specification gives no rule for it that Assist can build."]);
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.trigger, false));
  pressIn(/^Adds endorsement E1/, RULES_TEXT.leaveOut);
  expect(within(screen.getByRole("list", { name: RULES_TEXT.byHand(2) })).getAllByRole("listitem")[0]!.textContent).toBe("Endorsement E1: Alarm. You left out its rule.");
});

it("shows a wide and a narrow rule for one endorsement as a pair with the two quotes, and no button to keep both", async () => {
  const [wide, narrow] = ["No fence needs E1", "No fence and over 30 dogs adds E1"];
  const fence = test("FenceYN", "is", "No");
  await open(listSpec(wide, narrow), { [`- ${wide}`]: [adds(wide, "E1", { anyOf: [[fence]] })], [`- ${narrow}`]: [adds(narrow, "E1", { anyOf: [[fence, test("Dogs", "more-than", "30")]] })] });
  const pair = within(screen.getByRole("group", { name: RULES_TEXT.pair.wider }));
  expect(pair.getByText(new RegExp(`“${wide}”`))).toBeTruthy();
  expect(pair.getByText(new RegExp(`“${narrow}”`))).toBeTruthy();
  expect(pair.getAllByRole("button")).toHaveLength(2);
});

it("says at a pair that opens again which rule the person already left out", async () => {
  const [wide, dogsToo, vetToo] = ["No fence needs E1", "No fence and over 30 dogs adds E1", "No fence and no vet adds E1"];
  const fence = test("FenceYN", "is", "No");
  await open(listSpec(wide, dogsToo, vetToo), {
    [`- ${wide}`]: [adds(wide, "E1", { anyOf: [[fence]] })],
    [`- ${dogsToo}`]: [adds(dogsToo, "E1", { anyOf: [[fence, test("Dogs", "more-than", "30")]] })],
    [`- ${vetToo}`]: [adds(vetToo, "E1", { anyOf: [[fence, test("VetYN", "is", "No")]] })],
  });
  const keep = (own: string, other: string) => {
    const pair = within(screen.getAllByRole("group", { name: RULES_TEXT.pair.wider }).find(({ textContent }) => textContent!.includes(`“${other}”`))!);
    fireEvent.click(pair.getAllByRole("button").find((one) => document.getElementById(one.getAttribute("aria-describedby")!)!.textContent!.startsWith(`“${own}”`))!);
  };
  keep(wide, vetToo);
  expect(screen.queryByText(/^You already left out/)).toBeNull();
  keep(dogsToo, dogsToo);
  expect(screen.getByText(/^You already left out “Adds endorsement E1.*” for “Adds endorsement E1.*30.*”\.$/)).toBeTruthy();
});

it("shows the narrower referral with a level at a wide referral with no level", async () => {
  const [wide, narrow] = ["Refer a site with no fence", "Refer no fence and over 30 dogs"];
  const fence = test("FenceYN", "is", "No");
  await open(listSpec(wide, narrow), { [`- ${wide}`]: [refer(wide, "FenceYN", { anyOf: [[fence]], authorityLevel: null })], [`- ${narrow}`]: [refer(narrow, "FenceYN", { anyOf: [[fence, test("Dogs", "more-than", "30")]], authorityLevel: 9 })] });
  expect(row(/The FenceYN” is No$/).getByText(new RegExp(`^Another text already refers some of these cases, at authority level 9: “${narrow}”`))).toBeTruthy();
});

it("shows the quotes of both texts at one rule when two texts give the same rule in other words", async () => {
  const [first, both] = ["Ask the insurer when no fence is there", "No fence or no alarm is for the insurer"];
  await open(listSpec(first, both), {
    "- Ask": [refer(first, "FenceYN", { authorityLevel: 5, anyOf: [[test("FenceYN", "is", "No"), test("VetYN", "is", "Yes")]] })],
    "- No fence": [refer(both, "FenceYN", { authorityLevel: 5, anyOf: [[test("VetYN", "is", "Yes"), test("FenceYN", "is", "No")], [test("AlarmYN", "is", "No")]] })],
  });
  press(/^Open the list: Referrals/);
  const rule = /^Assist makes one rule for each|^Refers when/;
  expect(row(rule).getByText(RULES_TEXT.coveredSame)).toBeTruthy();
  expect(row(rule).queryByText(RULES_TEXT.covered)).toBeNull();
  expect(sourceLines(rule).join("\n")).toContain(first);
  expect(sourceLines(rule).join("\n")).toContain(both);
});

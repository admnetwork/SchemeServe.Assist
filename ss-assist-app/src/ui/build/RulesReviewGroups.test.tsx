// @vitest-environment jsdom
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { deferred, json } from "../../../test/fake-fetch";
import { given, replyFor } from "../../../test/rule-match";
import { age, dated, datedSet } from "../../../test/rule-dates";
import { test } from "../../../test/rule-result";
import { adds, decline, listSpec, refer, type Replies } from "../../../test/rules-review";
import { choose, count, FULL, open, press, pressIn, row, rows, sourceLines, status, VET, without, type Answer } from "../../../test/rules-review-view";
import type { UntestedKind } from "../../domain/build/rules/result";
import { GROUP_TEXT } from "./rules-groups-text";
import { RULES_TEXT } from "./rules-review-text";

// The groups of the decisions in the view of the review (slice 18 Task 8c). Synthetic values only. The tests have the words of the page,
// because the person reads them before one choice for many rules.

// The page uses StrictMode (src/ui/main.tsx). It calls each updater two times, so one that is not pure fails here.
configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
afterEach(cleanup);

const lacks = (untested: string, ...untestedKinds: UntestedKind[]) => ({ untested, untestedKinds });
const NAMES = ["VetYN", "FenceYN", "AlarmYN", "LicenceYN", "TruthYN", "InsuredYN"];
const ruleOf = (name: string) => `Declines when the answer to “The ${name}” is Yes`;
// One decline for each question, with an exception that no question tests.
const exceptions = (count: number): [string, Replies] => {
  const names = NAMES.slice(0, count);
  return [listSpec(...names.map((name) => `Decline ${name}, unless agreed`)), Object.fromEntries(names.map((name) => [`- Decline ${name}`, [decline(`Decline ${name}, unless agreed`, name, lacks(`An agreement about ${name}`, "exception"))]]))];
};
const group = (name: string | RegExp) => within(screen.getByRole("group", { name }));
const EXCEPTION = /^\d+ rules? ha(s|ve) an exception that no question tests/;
const lines = (name: string | RegExp) => group(name).getAllByRole("listitem").filter((one) => one.dataset.member !== undefined);
const pressOf = (name: string | RegExp, action: string | RegExp) => {
  const target = group(name).getByRole("button", { name: action });
  target.focus();
  fireEvent.click(target);
};
const headings = () => screen.getAllByRole("heading", { level: 3 }).map(({ textContent }) => textContent);

it("asks one question for the rules with an exception, above the single decisions, and shows each rule with its quoted words", async () => {
  const [text, replies] = exceptions(3);
  await open(`${text}- Refer it\n`, { ...replies, "- Refer": [refer("Refer it", "InsuredYN", { authorityLevel: null })] });
  expect(headings()[0]).toMatch(/^3 rules have an exception that no question tests\. Do you build them without it\?/);
  expect(headings()[1]).toBe("Rules to decide (1), 1 decision open");
  expect(status()).toContain("2 decisions are open");
  const shown = lines(EXCEPTION).map(({ textContent }) => textContent);
  expect(shown).toHaveLength(3);
  expect(shown[0]).toContain(ruleOf("VetYN"));
  expect(shown[0]).toContain("“Decline VetYN, unless agreed”");
  expect(shown[0]).toContain('From the section "1. Rules"');
  expect(shown[0]).toContain("An agreement about VetYN");
  // Each rule has one place, so the list of single decisions does not repeat it.
  expect(rows(RULES_TEXT.groups.decisions)).toHaveLength(1);
});

it("builds all with one choice, keeps the group with the answer, and lets the person change it", async () => {
  await open(...exceptions(3));
  pressOf(EXCEPTION, /^Build all without the exception/);
  expect(count(RULES_TEXT.count.built)).toBe("3");
  expect(status()).toContain("No decision is open");
  expect(group(EXCEPTION).getByText("Your answer: build 3.")).toBeTruthy();
  expect(group(EXCEPTION).queryByRole("button", { name: /^Leave all out/ })).toBeNull();
  // The button is gone, so the focus is on the heading of the group.
  expect(document.activeElement?.textContent).toMatch(EXCEPTION);
  pressOf(EXCEPTION, /^Change/);
  expect(lines(EXCEPTION)).toHaveLength(3);
  pressOf(EXCEPTION, /^Leave all out/);
  expect(count(RULES_TEXT.count.leftOut)).toBe("3");
  expect(group(EXCEPTION).getByText("Your answer: leave out 3.")).toBeTruthy();
});

it("opens the group one by one, with the actions of each rule, and one choice then answers the others", async () => {
  await open(...exceptions(3));
  pressOf(EXCEPTION, /^Decide each rule/);
  pressIn(ruleOf("FenceYN"), RULES_TEXT.leaveOut);
  expect(row(ruleOf("FenceYN")).getByText(RULES_TEXT.states["left-out"])).toBeTruthy();
  expect(status()).toContain("1 decision is open");
  // The person must know how many rules the choice changes.
  expect(group(EXCEPTION).getByText(/^This choice changes 2 of the 3 rules\./)).toBeTruthy();
  pressOf(EXCEPTION, /^Build 2 of the 3 without the exception/);
  expect(group(EXCEPTION).getByText("Your answer: build 2, leave out 1.")).toBeTruthy();
  // A choice that builds does not take back a rule that the person left out.
  pressOf(EXCEPTION, /^Change/);
  expect(group(EXCEPTION).getByRole("button", { name: /^Build 2 of the 3/ })).toBeTruthy();
  expect(group(EXCEPTION).getByRole("button", { name: /^Leave all out/ })).toBeTruthy();
});

it("shows each part that no question tests of a rule that tests only a part, and does not cut a long group", async () => {
  const names = Array.from({ length: 25 }, (_, index) => 21 + index);
  // Each rule has a different answer of a number, so no two of them are a pair.
  const text = listSpec(...names.map((one) => `Refer exactly ${one} dogs`));
  const replies = Object.fromEntries(names.map((one) => [`- Refer exactly ${one} `, [given(`Refer exactly ${one} dogs`, { anyOf: [[test("Dogs", "is", String(one))]], reason: `Dogs ${one}`, authorityLevel: 5, ...lacks(`Part of ${one}`, "missing-fact") })]]));
  await open(text, replies);
  const PARTLY = /^Do you build 25 rules that test only a part of their text/;
  expect(lines(PARTLY)).toHaveLength(25);
  for (const one of names) expect(group(PARTLY).getByText(`Part of ${one}`)).toBeTruthy();
  expect(group(PARTLY).getByText(/can apply to too many cases, or miss some/)).toBeTruthy();
  expect(group(PARTLY).queryByRole("button", { name: /^Leave all out/ })).toBeNull();
  pressOf(PARTLY, /^Build all as they are/);
  expect(status()).toContain("No decision is open");
});

it("leaves out the rules that depend on a decision of the underwriter, and the texts about a step", async () => {
  const none = { anyOf: [] };
  await open(listSpec("Decline A", "Decline B", "Refer C", "Refer D"), {
    "- Decline A": [decline("Decline A", "VetYN", { ...none, ...lacks("The view of A", "underwriter-decision") })],
    "- Decline B": [decline("Decline B", "VetYN", { ...none, ...lacks("The view of B", "underwriter-decision") })],
    "- Refer C": [refer("Refer C", "VetYN", { ...none, ...lacks("The renewal of C", "process") })],
    "- Refer D": [refer("Refer D", "VetYN", { ...none, ...lacks("The renewal of D", "process") })],
  });
  pressOf(/^Do you leave out 2 rules that depend on a decision of the underwriter/, /^Leave all out/);
  pressOf(/^2 rules apply only at a step, such as a renewal\. Do you leave them out/, /^Leave all out/);
  expect(count(RULES_TEXT.count.leftOut)).toBe("4");
  expect(status()).toContain("No decision is open");
});

it("keeps the rules of each pair whose one limit is inside the other one", async () => {
  const over = (quote: string, ...tests: ReturnType<typeof test>[]) => given(quote, { anyOf: [tests], reason: quote, authorityLevel: 5 });
  await open(listSpec("Refer over 30", "Refer 31 to 90", "Refer a load over 5", "Refer a load 6 to 9"), {
    "- Refer over 30": [over("Refer over 30", test("Dogs", "more-than", "30"))],
    "- Refer 31": [over("Refer 31 to 90", test("Dogs", "at-least", "31"), test("Dogs", "at-most", "90"))],
    "- Refer a load over": [over("Refer a load over 5", test("Load", "more-than", "5"))],
    "- Refer a load 6": [over("Refer a load 6 to 9", test("Load", "at-least", "6"), test("Load", "at-most", "9"))],
  });
  const LIMITS = /^Do you keep both rules in 2 pairs/;
  expect(lines(LIMITS)).toHaveLength(2);
  expect(lines(LIMITS)[0]!.textContent).toMatch(/“Refer over 30”.+“Refer 31 to 90”/);
  pressOf(LIMITS, /^Decide each rule/);
  expect(group(LIMITS).getAllByRole("group", { name: RULES_TEXT.pair.limits })).toHaveLength(2);
  pressOf(LIMITS, /^Keep all/);
  expect(count(RULES_TEXT.count.built)).toBe("4");
  expect(group(LIMITS).getByText("Your answer: keep both rules in 2 pairs.")).toBeTruthy();
});

it("sets one authority level for the referrals that have none", async () => {
  await open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", { authorityLevel: null })], "- Refer B": [refer("Refer B", "FenceYN", { authorityLevel: null })] });
  const LEVEL = /^Which authority level do 2 referrals get/;
  const set = () => group(LEVEL).getByRole<HTMLButtonElement>("button", { name: /^Set the level/ });
  expect(set().disabled).toBe(true);
  fireEvent.change(group(LEVEL).getByRole("combobox"), { target: { value: "4" } });
  fireEvent.click(set());
  expect(count(RULES_TEXT.count.built)).toBe("2");
  expect(group(LEVEL).getByText("Your answer: authority level 4 for 2.")).toBeTruthy();
});

it("draws the actions of a rule with two questions at one place only", async () => {
  await open(listSpec("Refer A", "Refer B"), {
    "- Refer A": [refer("Refer A", "VetYN", { authorityLevel: null, ...lacks("Exception A", "exception") })],
    "- Refer B": [refer("Refer B", "FenceYN", { authorityLevel: null, ...lacks("Exception B", "exception") })],
  });
  pressOf(EXCEPTION, /^Decide each rule/);
  pressOf(/^Which authority level/, /^Decide each rule/);
  expect(screen.getAllByRole("group", { name: "Refers when the answer to “The VetYN” is Yes" })).toHaveLength(1);
  expect(group(/^Which authority level/).getAllByText(/Its actions are in a group above/)).toHaveLength(2);
});

it("opens an answered group again for a new rule, says why, and asks only about the new one", async () => {
  const [text, replies] = exceptions(3);
  let isWrong = true;
  const answer: Answer = () => (isWrong ? { ...replies, "- Decline AlarmYN": [decline("Decline AlarmYN, unless agreed", "Ghost")] } : replies);
  await open(text, {}, { answer });
  pressOf(/^2 rules have an exception/, /^Build all without the exception/);
  isWrong = false;
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.openGroup(RULES_TEXT.groups.decline, false) }));
  press(new RegExp(`^${RULES_TEXT.readAgain}`));
  await screen.findByRole("group", { name: /^3 rules have an exception/ });
  expect(group(EXCEPTION).getByText(/^This question is open again/).textContent).toMatch(/1 rule is new/);
  expect(group(EXCEPTION).getByText("Your answer: build 2.")).toBeTruthy();
  expect(lines(EXCEPTION).filter(({ textContent }) => /New after your answer/.test(textContent ?? ""))).toHaveLength(1);
  pressOf(EXCEPTION, /^Build 1 of the 3 without the exception/);
  expect(group(EXCEPTION).getByText("Your answer: build 3.")).toBeTruthy();
});

const RECORD = "\n## 2. Endorsements\n\n| ID | Title | Wording |\n| --- | --- | --- |\n| 0001 | Fence | The site must have a fence. |\n";
const FENCE = /0001/;

it("shows a default as a default and not as a decision, and the person can change it", async () => {
  await open(`${listSpec("Add 0001 for an accepted alarm")}${RECORD}`, { "- Add": [adds("Add 0001", "0001", lacks("The underwriter accepted the alarm", "acceptance"))] });
  expect(status()).toContain("No decision is open");
  const DEFAULT = /^1 rule adds an endorsement/;
  expect(group(DEFAULT).getByText("Assist adds the endorsement each time the answer is given. It does not check that the underwriter accepted it.")).toBeTruthy();
  pressOf(DEFAULT, /^Change/);
  pressOf(DEFAULT, /^Decide each rule/);
  expect(within(group(DEFAULT).getAllByRole("group", { name: /VetYN|AlarmYN|0001/ })[0]!).getByText(/^Assist adds the endorsement each time/)).toBeTruthy();
  pressOf(DEFAULT, /^Leave all out/);
  expect(count(RULES_TEXT.count.leftOut)).toBe("1");
  expect(group(DEFAULT).queryByText(/^Assist adds the endorsement each time/)).toBeNull();
  expect(FENCE.test(document.body.textContent ?? "")).toBe(true);
});

it("reads the texts of several rules again with one question that the person chooses", async () => {
  const none = (quote: string) => decline(quote, "VetYN", { anyOf: [], ...lacks(`The fact of ${quote}`, "missing-fact") });
  const texts = ["Decline A", "Decline B", "Decline C"];
  const { bodies } = await open(listSpec(...texts), Object.fromEntries(texts.map((one) => [`- ${one}`, [none(one)]])), { set: without("VetYN"), suggestions: [VET] });
  // They are also one group, with one choice to leave them out.
  expect(status()).toContain("1 decision is open");
  press(/^Select rules for one question/);
  const form = group(/^Can one suggested question give the fact for some of these 3 rules/);
  const add = () => form.getByRole<HTMLButtonElement>("button", { name: /^Add the question/ });
  expect(add().disabled).toBe(true);
  fireEvent.click(form.getByRole("checkbox", { name: /Decline A/ }));
  fireEvent.click(form.getByRole("checkbox", { name: /Decline C/ }));
  expect(add().textContent).toBe("Add the question and read 2 texts again");
  fireEvent.click(add());
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[1]!.units.map(({ text }) => text)).toEqual(["- Decline A", "- Decline C"]);
  expect(document.activeElement).not.toBe(document.body);
});

it("counts one decision for each choice of the person, for a group and for one rule", async () => {
  const { activity } = await open(...exceptions(4));
  const decided = (count: number) => expect(activity).toHaveBeenLastCalledWith({ running: false, decisions: count });
  pressOf(EXCEPTION, /^Decide each rule/);
  pressIn(ruleOf("VetYN"), RULES_TEXT.leaveOut);
  decided(1);
  pressOf(EXCEPTION, /^Build 3 of the 4 without the exception/);
  decided(2);
  // The person takes one rule out of the answer for the group.
  pressIn(ruleOf("FenceYN"), RULES_TEXT.leaveOut);
  decided(3);
  pressIn(ruleOf("FenceYN"), RULES_TEXT.setBack);
  decided(2);
  pressOf(EXCEPTION, /^Leave 1 of the 4 out/);
  pressOf(EXCEPTION, /^Change/);
  pressOf(EXCEPTION, /^Leave all out/);
  decided(1);
});

it("says what the person can do when rules miss a fact and there is no suggestion", async () => {
  const missing = { "- Decline A": [decline("Decline A", "VetYN", { anyOf: [], ...lacks("The fact", "missing-fact") })] };
  await open(listSpec("Decline A"), missing);
  const note = group("1 rule needs a fact that no question asks for");
  expect(note.getByText(/no suggested question/).textContent).toMatch(/Use “Add a question” at the rule, and write the question\. Or leave the rule out\./);
  expect(note.queryByRole("button")).toBeNull();
  // An answer closes the note.
  pressIn("Decline A", RULES_TEXT.leaveOut);
  expect(screen.queryByText(/no suggested question/)).toBeNull();
  cleanup();
  await open(listSpec("Decline A"), missing, { set: without("VetYN"), suggestions: [VET] });
  expect(screen.queryByText(/no suggested question/)).toBeNull();
});

it("asks to add the suggested question that several rules need", async () => {
  const text = "## 1. Rules\n\n| Rule | Note |\n| --- | --- |\n| Decline A and B | |\n";
  const none = (quote: string, more: string) => decline(quote, "VetYN", { anyOf: [], reason: more, ...lacks(`The fact of ${more}`, "missing-fact") });
  const { bodies } = await open(text, { "| Decline": [none("Decline A", "A"), none("Decline A and B", "B")] }, { set: without("VetYN"), suggestions: [{ ...VET, at: text.indexOf("Decline A") }] });
  const MISSING = /^Do you add the question “Does a vet visit\?”/;
  expect(lines(MISSING)).toHaveLength(2);
  // The two rules are in one text.
  pressOf(MISSING, /^Add the question and read 1 text again/);
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[1]!.units.map(({ text }) => text)).toEqual(["| Decline A and B | |"]);
  expect(document.activeElement).not.toBe(document.body);
});

it("shows a rule inside a wider rule with its words, its reason, and its level, and takes it out", async () => {
  const over = (quote: string, answers: ReturnType<typeof test>[], reason: string) => given(quote, { kind: "decline", authorityLevel: null, anyOf: [answers], reason });
  await open(listSpec("Decline no vet", "Decline no vet and no fence"), {
    "- Decline no vet and": [over("Decline no vet and no fence", [test("VetYN", "is", "Yes"), test("FenceYN", "is", "Yes")], "The narrow reason")],
    "- Decline no vet": [over("Decline no vet", [test("VetYN", "is", "Yes")], "The wide reason")],
  });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.decline, false));
  expect(rows(RULES_TEXT.groups.decline)).toHaveLength(1);
  const wide = ruleOf("VetYN");
  expect(sourceLines(wide)[1]).toMatch(/The FenceYN/);
  expect(row(wide).getByText(/The narrow reason/)).toBeTruthy();
  pressIn(wide, "Take it out");
  expect(rows(RULES_TEXT.groups.decline)).toHaveLength(2);
  expect(document.activeElement?.textContent).toBe(wide);
});

it("keeps the focus when the person reads a text again", async () => {
  const gate = deferred<void>();
  const good = [decline("Decline no vet", "VetYN")];
  let isLost = true;
  const answer: Answer = async (body) => {
    if (isLost) return { "- Decline": null };
    await gate.promise;
    return json(200, { reply: replyFor(body.units, { "- Decline": good }), model: "synth-model", durationMs: 1, issues: [] });
  };
  await open(listSpec("Decline no vet"), {}, { answer });
  isLost = false;
  press(new RegExp(`^${RULES_TEXT.readAgain}`));
  await screen.findByRole("button", { name: RULES_TEXT.stop });
  gate.resolve();
  await waitFor(() => expect(document.activeElement?.textContent).toBe(ruleOf("VetYN")));
});

it("shows a remark with no click", async () => {
  await open(listSpec("Refer no vet"), { "- Refer": [refer("Refer no vet", "VetYN", lacks("The text also names a fee", "remark"))] });
  expect(screen.getByText("The text also names a fee")).toBeTruthy();
  expect(screen.getByText(/not a part of the rule/)).toBeTruthy();
  expect(status()).toContain("No decision is open");
});

it("asks about a remark on a decline, and marks it as a remark", async () => {
  await open(listSpec("Decline no vet"), { "- Decline": [decline("Decline no vet", "VetYN", lacks("The text also names a fee", "remark"))] });
  const REMARK = /^Do you build 1 rule with a remark/;
  expect(status()).toContain("1 decision is open");
  expect(lines(REMARK)[0]!.textContent).toMatch(/not a part of the rule.+The text also names a fee/);
  pressOf(REMARK, /^Build all/);
  expect(count(RULES_TEXT.count.built)).toBe("1");
  // A remark stays on the page after the choice.
  expect(group(REMARK).getByText("The text also names a fee")).toBeTruthy();
});

it("keeps the level that the person set for one referral when the group gets another level", async () => {
  await open(listSpec("Refer A", "Refer B", "Refer C"), Object.fromEntries(["A", "B", "C"].map((one, index) => [`- Refer ${one}`, [refer(`Refer ${one}`, NAMES[index]!, { authorityLevel: null })]])));
  const LEVEL = /^Which authority level do 3 referrals get/;
  const setAll = (value: string) => {
    fireEvent.change(group(LEVEL).getByRole("combobox", { name: "Authority level: referrals with no level" }), { target: { value } });
    pressOf(LEVEL, /^Set the level/);
  };
  pressOf(LEVEL, /^Decide each rule/);
  fireEvent.change(row(/The VetYN/).getByRole("combobox"), { target: { value: "2" } });
  setAll("4");
  pressOf(LEVEL, /^Change/);
  expect(group(LEVEL).getByText(/^This choice changes 2 of the 3 rules\./)).toBeTruthy();
  setAll("5");
  expect(group(LEVEL).getByText("Your answer: authority level 2 for 1, authority level 5 for 2.")).toBeTruthy();
});

// One text that gives two rules with the same action and different reasons.
const twoRules = (...kinds: UntestedKind[]) => ["VetYN", "FenceYN"].map((name) => decline("Decline no vet or no fence", name, { reason: name, ...(kinds.length === 0 ? {} : lacks("An agreement", ...kinds)) }));

it("shows the rules of one text as one block with one quoted text", async () => {
  await open(listSpec("Decline no vet or no fence"), { "- Decline": twoRules() });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.decline, false));
  const block = within(screen.getByRole("listitem", { name: "2 rules from one text" }));
  expect(block.getAllByText(/“Decline no vet or no fence”/)).toHaveLength(1);
  expect(block.getAllByRole("group", { name: /^Declines when/ })).toHaveLength(2);
});

it("shows the rules of one text with one quoted text in a group, too", async () => {
  await open(listSpec("Decline no vet or no fence"), { "- Decline": twoRules("exception") });
  expect(lines(EXCEPTION)).toHaveLength(1);
  expect(lines(EXCEPTION)[0]!.textContent).toMatch(/The VetYN.+The FenceYN.+“Decline no vet or no fence”/);
  expect(group(EXCEPTION).getAllByText(/“Decline no vet or no fence”/)).toHaveLength(1);
  expect(group(EXCEPTION).getAllByText("An agreement")).toHaveLength(1);
});

it("shows the untested text of a narrower rule at the wider item, which asks", async () => {
  const over = (quote: string, more: string[], reason: string, untested = {}) => given(quote, { kind: "decline", authorityLevel: null, anyOf: [["VetYN", ...more].map((name) => test(name, "is", "Yes"))], reason, ...untested });
  await open(listSpec("Decline no vet", "Decline no vet and no fence"), { "- Decline no vet and": [over("Decline no vet and no fence", ["FenceYN"], "Narrow", lacks("Another option", "other-option"))], "- Decline no vet": [over("Decline no vet", [], "Wide")] });
  expect(status()).toContain("1 decision is open");
  expect(row(ruleOf("VetYN")).getByText("Another option")).toBeTruthy();
  pressIn(ruleOf("VetYN"), RULES_TEXT.acceptWithout);
  expect(status()).toContain("No decision is open");
});

it("says that a rule works for each row of a table", async () => {
  await open(listSpec("Decline a thatch roof"), { "- Decline": [given("Decline a thatch roof", { kind: "decline", authorityLevel: null, anyOf: [[test("Kennels_Roof", "is", "Thatch")]], reason: "Thatch" })] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.decline, false));
  expect(row(/The Roof/).getByText('This rule works for each row of "The Kennels", and not for the full policy.')).toBeTruthy();
});

it("names the texts that Assist did not read beside no open decision, and never says that all is done", async () => {
  const answer: Answer = (_body, call) => (call === 1 ? new Response("", { status: 500 }) : {});
  await open(listSpec("Refer no vet"), {}, { answer });
  expect(status()).toContain("No decision is open so far. Assist did not read 1 text.");
  expect(rows(RULES_TEXT.groups.text)).toHaveLength(1);
});

// The review of c9b76a20.

it("has a place for each open decision, also when its group has one rule only", async () => {
  // A remark shows as a group, and the level is a question for this one rule.
  await open(listSpec("Refer A"), { "- Refer": [refer("Refer A", "VetYN", { authorityLevel: null, ...lacks("A fee", "remark") })] });
  expect(status()).toContain("1 decision is open");
  const level = () => row(/The VetYN/).getByRole<HTMLSelectElement>("combobox", { name: /^Authority level/ });
  fireEvent.change(level(), { target: { value: "4" } });
  expect(status()).toContain("No decision is open");
  // The rule keeps its place after the answer.
  expect(level().value).toBe("4");
});

it("has a place for the level of one rule of an answered group", async () => {
  await open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", { authorityLevel: null, ...lacks("Exception A", "exception") })], "- Refer B": [refer("Refer B", "FenceYN", lacks("Exception B", "exception"))] });
  pressOf(EXCEPTION, /^Build all/);
  expect(status()).toContain("1 decision is open");
  expect(row(/The VetYN/).getByRole("combobox", { name: /^Authority level/ })).toBeTruthy();
  pressIn(/The VetYN/, RULES_TEXT.leaveOut);
  expect(row(/The VetYN/).getByText(RULES_TEXT.states["left-out"])).toBeTruthy();
});

it("shows each condition of a rule and the full quote in a group, with no cut", async () => {
  const long = `Decline ${"a very old and wet kennel ".repeat(8)}, unless agreed`;
  const replies = { "- Decline a very": [decline(long, "VetYN", { reason: "Too old", anyOf: ["VetYN", "FenceYN", "AlarmYN"].map((name) => [test(name, "is", "Yes")]), ...lacks("One", "exception") })], "- Decline B": [decline("Decline B", "TruthYN", lacks("Two", "exception"))] };
  await open(listSpec(long, "Decline B"), replies);
  const [first] = lines(EXCEPTION);
  for (const name of ["VetYN", "FenceYN", "AlarmYN"]) expect(first!.textContent).toContain(`The ${name}`);
  expect(first!.textContent).toContain(`“${long}”`);
  expect(first!.textContent).not.toMatch(/…|\(\+/);
});

it("shows a covered rule at its wide rule in a group", async () => {
  const over = (quote: string, more: string[], option: string) => given(quote, { kind: "decline", authorityLevel: null, anyOf: [["VetYN", ...more].map((name) => test(name, "is", "Yes"))], reason: quote, ...lacks(option, "other-option") });
  await open(listSpec("Decline no vet", "Decline no vet and no fence", "Decline C"), {
    "- Decline no vet and": [over("Decline no vet and no fence", ["FenceYN"], "Option 1")],
    "- Decline no vet": [over("Decline no vet", [], "Option 2")],
    "- Decline C": [decline("Decline C", "TruthYN", lacks("Option 3", "other-option"))],
  });
  const [wide] = lines(/^Do you build 2 rules that test only a part/);
  expect(wide!.textContent).toMatch(/narrower rule.+The FenceYN.+“Decline no vet and no fence”/);
});

it("shows the rules of a default with no click", async () => {
  await open(`${listSpec("Add 0001 for an accepted alarm")}${RECORD}`, { "- Add": [adds("Add 0001", "0001", lacks("The underwriter accepted the alarm", "acceptance"))] });
  expect(lines(/^1 rule adds an endorsement/)[0]!.textContent).toMatch(/“Add 0001”.+The underwriter accepted the alarm/);
});

it("says so when a change of the group has no choice for all", async () => {
  await open(listSpec("Refer A", "Refer B"), { "- Refer A": [refer("Refer A", "VetYN", { authorityLevel: null })], "- Refer B": [refer("Refer B", "FenceYN", { authorityLevel: null })] });
  const LEVEL = /^Which authority level do 2 referrals get/;
  pressOf(LEVEL, /^Decide each rule/);
  for (const name of [/The VetYN/, /The FenceYN/]) fireEvent.change(row(name).getByRole("combobox"), { target: { value: "2" } });
  pressOf(LEVEL, /^Close the single rules/);
  pressOf(LEVEL, /^Change/);
  expect(group(LEVEL).getByText("You set the level of each rule yourself. To change one, use “Decide each rule”.")).toBeTruthy();
  cleanup();
  await open(...exceptions(2));
  pressOf(EXCEPTION, /^Leave all out/);
  pressOf(EXCEPTION, /^Change/);
  expect(group(EXCEPTION).queryByRole("button", { name: /^Leave/ })).toBeNull();
  expect(group(EXCEPTION).getByRole("button", { name: /^Build all/ })).toBeTruthy();
});

it("says what the person must do for a decision of the underwriter, and has good words for one rule", () => {
  const { kinds } = GROUP_TEXT;
  expect(kinds["underwriter-decision"].note).toBe("The underwriter decides this on each case, so SchemeServe cannot. If you leave it out, the underwriter must do it by hand.");
  expect(kinds["partly-tested"].title(1, "")).toBe("Do you build 1 rule that tests only a part of its text?");
  expect(kinds["underwriter-decision"].title(1, "")).toBe("Do you leave out 1 rule that depends on a decision of the underwriter?");
  expect(kinds.process.title(1, "")).toBe("1 rule applies only at a step, such as a renewal. Do you leave it out?");
  expect(kinds.exception.title(1, "")).toBe("1 rule has an exception that no question tests. Do you build it without the exception?");
  expect(kinds.level.title(1, "")).toBe("Which authority level does 1 referral get?");
  expect([RULES_TEXT.setBack, RULES_TEXT.acceptNotBuilt]).toEqual(["Undo my answer", "Continue without this rule"]);
});

const underAge = (number: number, kind: "refer" | "decline") =>
  given(`${kind === "refer" ? "Refer" : "Decline"} a keeper under ${number}`, { kind, authorityLevel: kind === "refer" ? 3 : null, reason: `A keeper is under ${number}`, anyOf: [[age("less-than", number, "not-said")]] });
const AGE = /^On which date do the ages and the periods of 2 rules count/;

it("asks one time on which date the ages count, shows each rule with its age, and keeps the answer", async () => {
  const [send, stop] = [underAge(21, "refer"), underAge(18, "decline")];
  await open(listSpec(send.quote, stop.quote), { "- Refer": [send], "- Decline": [stop] }, { set: datedSet() });
  expect(status()).toContain("1 decision is open");
  expect(group(AGE).getByText(/On an adjustment, the start of the policy is the start of the current term\./)).toBeTruthy();
  expect(lines(AGE)[1]!.textContent).toContain("Declines when the age from “Date of birth” in “Keepers” is under 18 at the start of the policy");
  pressOf(AGE, /^Use the start of the policy for all/);
  expect(status()).toContain("No decision is open");
  expect(count(RULES_TEXT.count.built)).toBe("2");
  expect(group(AGE).getByText("Your answer: the start of the policy for 2.")).toBeTruthy();
  pressOf(AGE, /^Change/);
  pressOf(AGE, /^Use the day of the quote for all/);
  expect(group(AGE).getByText("Your answer: the day of the quote for 2.")).toBeTruthy();
});

it("asks for the date at the rule when only one rule needs it", async () => {
  const stop = underAge(18, "decline");
  await open(listSpec(stop.quote), { "- Decline": [stop] }, { set: datedSet() });
  expect(screen.getByText("On which date does the age or the period count? The text does not say it. On an adjustment, the start of the policy is the start of the current term.")).toBeTruthy();
  choose(/^Date of the age or the period/, "today");
  expect(status()).toContain("No decision is open");
  expect(row(/^Declines when the age from/).getByText(/is under 18 today/)).toBeTruthy();
});

it("says at each rule on a date what an empty date does, and says it more clearly for a decline", async () => {
  const visit = { ...underAge(2, "refer"), quote: "Refer a visit of less than 2 years ago", anyOf: [[dated({ question: "LastVisit", measure: "years-since", test: "less-than", number: 2 })]] };
  const stop = { ...underAge(18, "decline"), anyOf: [[age("less-than", 18, "start")]] };
  await open(listSpec(visit.quote, stop.quote), { "- Refer": [visit], "- Decline": [stop] }, { set: datedSet() });
  for (const name of screen.getAllByRole("button", { name: /^Open the list: (Declines|Refer)/ })) fireEvent.click(name);
  expect(row(/^Declines when the age from/).getByText("This rule never declines when “Date of birth” is empty. The question is not mandatory, so a person can leave it empty.")).toBeTruthy();
  expect(row(/^Refers/).getByText("When “Last visit of the vet” is empty, this rule does nothing. The question is mandatory in the question set.")).toBeTruthy();
});

const WAGES = /^Which question gives the amount for \d rules?\?/;
const [LAST, NEXT] = ["Wages for the last completed year", "Estimated wages for the coming year"];
const wageSet = () => {
  const [page, ...others] = FULL.questionPages;
  const fee = page!.questions.find(({ formName }) => formName === "Fee")!;
  return { ...FULL, questionPages: [{ ...page!, questions: [...page!.questions, { ...fee, formName: "WagesLast", text: LAST }, { ...fee, formName: "WagesNext", text: NEXT }] }, ...others] };
};
const wages = (limit: string, authorityLevel = 2) => given(`Refer wages over £${limit}`, { reason: "High wages", authorityLevel, anyOf: [[test("WagesLast", "more-than", limit)]] });

it("asks one time which question gives an amount, shows both questions, and keeps the answer", async () => {
  await open(listSpec("Refer wages over £500", "Refer wages over £900"), { "- Refer wages over £500": [wages("500")], "- Refer wages over £900": [wages("900", 3)] }, { set: wageSet() });
  expect(status()).toContain("1 decision is open");
  expect(lines(WAGES)[0]!.textContent).toContain(LAST);
  expect(group(WAGES).getByRole("button", { name: new RegExp(`^Use “${LAST}” for all`) })).toBeTruthy();
  pressOf(WAGES, new RegExp(`^Use “${NEXT}” for all`));
  expect(status()).toContain("No decision is open");
  expect(group(WAGES).getByText(`Your answer: “${NEXT}” for 2.`)).toBeTruthy();
  expect(document.activeElement?.textContent).toMatch(WAGES);
  pressOf(WAGES, /^Change/);
  expect(group(WAGES).queryByRole("button", { name: new RegExp(`^Use “${NEXT}”`) })).toBeNull();
  pressOf(WAGES, new RegExp(`^Use “${LAST}” for all`));
  expect(group(WAGES).getByText(`Your answer: “${LAST}” for 2.`)).toBeTruthy();
});

it("names the number of each amount when a rule asks for two of them alone", async () => {
  const quote = "Refer wages over £900 or wages under £500 with a claim last year";
  await open(listSpec(quote), { "- Refer": [given(quote, { reason: "Wages", authorityLevel: 2, anyOf: [[test("WagesLast", "more-than", "900")], [test("WagesLast", "less-than", "500")]] })] }, { set: wageSet() });
  expect(screen.queryByText(WAGES)).toBeNull();
  choose(/^Question for the amount 500:/, "WagesNext");
  expect(status()).toContain("1 decision is open");
  choose(/^Question for the amount 900:/, "WagesLast");
  expect(status()).toContain("No decision is open");
});

it("shows the other sentences with a period at the question of the group", async () => {
  const text = `## 1. Guide\n\nThe wages are of last year.\n\n${listSpec("Refer wages over £500", "Refer wages over £900").replace("1. Rules", "2. Rules")}`;
  await open(text, { "- Refer wages over £500": [wages("500")], "- Refer wages over £900": [wages("900", 3)] }, { set: wageSet() });
  const said = within(group(WAGES).getByRole("list", { name: "The specification also says" }));
  expect(said.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["“The wages are of last year.” (1. Guide)"]);
  expect(group(WAGES).queryByText(/do not say which question/)).toBeNull();
  expect(group(WAGES).getByText(/^Other text of the specification gives a period/)).toBeTruthy();
});

it("shows the words with a period beside the question for an amount", async () => {
  await open("## 3. Last year's figures\n\n- Refer wages over £500\n", { "- Refer": [wages("500")] }, { set: wageSet() });
  const words = "A title above gives a period: “3. Last year's figures”.";
  expect(screen.getByText(words)).toBeTruthy();
  const picker = screen.getByRole("combobox", { name: /^Question for the amount/ });
  expect(document.getElementById(picker.getAttribute("aria-describedby")!)?.textContent).toContain(words);
});

it("says that a text names both periods", async () => {
  const quote = "Refer if actual or estimated wages are over £500";
  await open(listSpec(quote), { "- Refer": [given(quote, { reason: "High wages", authorityLevel: 2, anyOf: [[test("WagesNext", "more-than", "500")]] })] }, { set: wageSet() });
  expect(screen.getByText("The text names both periods, and the rule tests only one of them.")).toBeTruthy();
});

it("lets the person choose the question of an amount at one rule", async () => {
  await open(listSpec("Refer wages over £500"), { "- Refer": [wages("500")] }, { set: wageSet() });
  expect(screen.getByText(RULES_TEXT.why.amount)).toBeTruthy();
  choose(/^Question for the amount/, "WagesNext");
  expect(status()).toContain("No decision is open");
  expect(status()).toContain(`The amount comes from “${NEXT}”`);
  expect(count(RULES_TEXT.count.built)).toBe("1");
});

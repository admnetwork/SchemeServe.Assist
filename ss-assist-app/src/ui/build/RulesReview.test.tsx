// @vitest-environment jsdom
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { deferred, json } from "../../../test/fake-fetch";
import { KENNEL_SPEC, given, replyFor, THATCH } from "../../../test/rule-match";
import { test } from "../../../test/rule-result";
import { adds, decline, listSpec, refer, type Replies } from "../../../test/rules-review";
import { FULL, VET, button, choose, count, details, expectSum, open, press, pressIn, row, rows, sourceLines, status, type Answer, without } from "../../../test/rules-review-view";
import { specSections } from "../../domain/build/spec-sections";
import { writeQuestion } from "../../domain/build/spec-suggest";
import { GROUP_TEXT, QUESTION_TEXT } from "./rules-groups-text";
import { RULES_TEXT } from "./rules-review-text";
import { WARNING_TEXT } from "./RulesReviewWarning";
import { WARNING_REASON } from "../../domain/build/rules/warning-questions";
import { PAGE_ROWS } from "./rules-review-list";

// The view of the review of the rules (slice 18 Task 8b). Synthetic values only.

// The page uses StrictMode (src/ui/main.tsx). It calls each updater two times, so one that is not pure fails here.
configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
afterEach(cleanup);

const NO_VET = "Refers when the answer to “The VetYN” is Yes";
const DECLINES_VET = "Declines when the answer to “The VetYN” is Yes";

// Two decisions with different questions, so no group has them.
const SINGLES: Replies = { "| K2": [{ ...THATCH, authorityLevel: 5, untested: "An earlier agreement" }] };

it("makes no call before the person asks for it, and says what the import has today", async () => {
  const { bodies } = await open(KENNEL_SPEC, {}, {}, false);
  expect(bodies).toEqual([]);
  expect(screen.getByText(RULES_TEXT.today)).toBeTruthy();
  expect(RULES_TEXT.today).toMatch(/writes nothing to SchemeServe.+import creates the rules, declines, warnings, and endorsements that are ready to build/);
  expect(screen.getByText(RULES_TEXT.enabled)).toBeTruthy();
  expect(RULES_TEXT.enabled).toMatch(/creates the rules enabled.+immediately after you press Confirm/);
});

it("cannot start while the build is not complete, and says why", async () => {
  await open(KENNEL_SPEC, {}, { isReady: false }, false);
  expect(button(RULES_TEXT.start).disabled).toBe(true);
  expect(screen.getByText(RULES_TEXT.notReady)).toBeTruthy();
});

it("shows the decisions first and open, and each kind of the other items closed with its count", async () => {
  await open(KENNEL_SPEC, SINGLES);
  expect(rows(RULES_TEXT.groups.decisions).map((one) => one.getAttribute("aria-label"))).toEqual([expect.stringContaining("The Dogs"), expect.stringContaining("The Roof")]);
  expect(status()).toContain("2 decisions are open");
  const headings = screen.getAllByRole("heading", { level: 3 }).map(({ textContent }) => textContent);
  expect(headings).toEqual([RULES_TEXT.heading(RULES_TEXT.groups.decisions, 2, 2), RULES_TEXT.heading(RULES_TEXT.groups.decline, 3, 0), RULES_TEXT.heading(RULES_TEXT.noRule, 2, 0)]);
  expect(screen.queryByRole("group", { name: /The Region/ })).toBeNull();
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.decline, false));
  expect(rows(RULES_TEXT.groups.decline)).toHaveLength(3);
});

it("counts the texts that are not built apart from the texts with no rule", async () => {
  await open(listSpec("Refer a flat roof", "Refer no vet", "This is the general part"), { "- Refer a flat": [refer("Refer a flat roof", "NoSuchQuestion")], "- Refer no": [refer("Refer no vet", "VetYN")] });
  expect(count(RULES_TEXT.count.built)).toBe("1");
  expect(count(RULES_TEXT.count.notBuilt)).toBe("1");
  expect(count(RULES_TEXT.count.noRule)).toBe("1");
  expect(screen.queryByText("- This is the general part")).toBeNull();
  press(RULES_TEXT.openGroup(RULES_TEXT.noRule, false));
  expect(within(screen.getByRole("list", { name: RULES_TEXT.noRule })).getByText("- This is the general part")).toBeTruthy();
});

it("shows the rule in words, its text with the place and the marked words, the level, and its state", async () => {
  await open(KENNEL_SPEC, { "| K1": [given("Refer over 20", { anyOf: [[test("Dogs", "more-than", "20")]], reason: "More than 20 dogs", authorityLevel: 5 })] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.refer, false));
  const item = row(/The Dogs.+20/);
  expect(item.getByText(RULES_TEXT.states.built)).toBeTruthy();
  // The quoted words and their place show at once, and the text of them opens on a click.
  expect(sourceLines(/The Dogs.+20/)).toEqual(['“Refer over 20”. From the section "3. Limits", K1. Authority level 5.']);
  expect(item.queryByText("Refer over 20")).toBeNull();
  expect(item.queryByText(/More than 20 dogs/)).toBeNull();
  details(/The Dogs.+20/);
  expect(item.getByText("Refer over 20").tagName).toBe("MARK");
  // A row of a table shows its cells with their headings.
  expect(within(item.getByRole("list", { name: RULES_TEXT.row })).getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Ref: K1", "Limit: Number of dogs", "Note: Refer over 20. Decline over 50"]);
  expect(document.body.textContent).not.toContain("|");
  expect(item.getByText(/More than 20 dogs/)).toBeTruthy();
});

it("shows what no question tests, and an accept builds the rule with no such test", async () => {
  await open(listSpec("Decline a dog unless agreed", "Refer no fence"), { "- Decline": [decline("Decline a dog", "VetYN", { untested: "An earlier agreement" })], "- Refer": [refer("Refer no fence", "FenceYN", { authorityLevel: null })] });
  const item = () => row(DECLINES_VET);
  expect(item().getByText("An earlier agreement")).toBeTruthy();
  expect(item().getByText(RULES_TEXT.why.untested)).toBeTruthy();
  pressIn(DECLINES_VET, RULES_TEXT.acceptWithout);
  expect(item().getByText(RULES_TEXT.states.built)).toBeTruthy();
  // The button is gone, so the focus is on the name of the same item.
  expect(document.activeElement?.textContent).toBe(DECLINES_VET);
  expect(status()).toContain("1 decision is open");
  expect(status()).toContain(RULES_TEXT.done.accept(DECLINES_VET));
  pressIn(DECLINES_VET, RULES_TEXT.setBack);
  expect(item().getByText(RULES_TEXT.states.decision)).toBeTruthy();
});

it("sets the level of one referral", async () => {
  await open(listSpec("Refer no vet"), { "- Refer": [refer("Refer no vet", "VetYN", { authorityLevel: null })] });
  choose(`${RULES_TEXT.levelLabel}: ${NO_VET}`, "4");
  expect(row(NO_VET).getByText(RULES_TEXT.states.built)).toBeTruthy();
  expect(status()).toContain(RULES_TEXT.noDecision);
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: `${RULES_TEXT.levelLabel}: ${NO_VET}` }).value).toBe("4");
});

it("leaves an item out and sets it back", async () => {
  await open(listSpec("Refer no vet"), { "- Refer": [refer("Refer no vet", "VetYN", { authorityLevel: null })] });
  pressIn(NO_VET, RULES_TEXT.leaveOut);
  expect(row(NO_VET).getByText(RULES_TEXT.states["left-out"])).toBeTruthy();
  expect(count(RULES_TEXT.count.leftOut)).toBe("1");
  pressIn(NO_VET, RULES_TEXT.setBack);
  expect(row(NO_VET).getByText(RULES_TEXT.states.decision)).toBeTruthy();
});

it("changes the insurer only when the reference scheme has one", async () => {
  const replies = { "- Refer": [refer("Refer no vet", "VetYN", { authorityLevel: null })] };
  await open(listSpec("Refer no vet"), replies);
  expect(screen.queryByRole("combobox", { name: new RegExp(`^${RULES_TEXT.insurerLabel}`) })).toBeNull();
  expect(screen.getByText(RULES_TEXT.anyInsurerOnly)).toBeTruthy();
  cleanup();
  await open(listSpec("Refer no vet"), replies, { insurers: [{ id: 5, name: "Synth Mutual" }] });
  const select = () => screen.getByRole<HTMLSelectElement>("combobox", { name: `${RULES_TEXT.insurerLabel}: ${NO_VET}` });
  expect(within(select()).getAllByRole("option").map(({ textContent }) => textContent)).toEqual([RULES_TEXT.anyInsurer, "Synth Mutual"]);
  fireEvent.change(select(), { target: { value: "5" } });
  expect(select().value).toBe("5");
});

it("shows two rules that disagree side by side, with one choice for the two", async () => {
  await open(listSpec("Refer no vet", "Decline no vet"), { "- Refer": [refer("Refer no vet", "VetYN")], "- Decline": [decline("Decline no vet", "VetYN")] });
  const pair = within(screen.getByRole("listitem", { name: RULES_TEXT.pairTitle(2) }));
  expect(pair.getByRole("group", { name: NO_VET }).parentElement).toBe(pair.getByRole("group", { name: DECLINES_VET }).parentElement);
  const choice = within(pair.getByRole("group", { name: RULES_TEXT.pair.conflict }));
  const keep = choice.getByRole("button", { name: RULES_TEXT.keep(DECLINES_VET) });
  keep.focus();
  fireEvent.click(keep);
  expect(keep.getAttribute("aria-pressed")).toBe("true");
  expect(document.activeElement).toBe(keep);
  expect(row(NO_VET).getByText(RULES_TEXT.states["left-out"])).toBeTruthy();
  expect(row(NO_VET).getByText(RULES_TEXT.lostPair)).toBeTruthy();
  fireEvent.click(choice.getByRole("button", { name: RULES_TEXT.keepBothOf([DECLINES_VET, NO_VET]) }));
  expect(count(RULES_TEXT.count.built)).toBe("2");
});

it.each([
  ["Refer no vet", "Decline no vet"],
  ["Decline no vet", "Refer no vet"],
])("puts the rule that declines first in a pair, with the words of each rule at its button, when the text starts with %s", async (...texts) => {
  await open(listSpec(...texts), { "- Refer": [refer("Refer no vet", "VetYN")], "- Decline": [decline("Decline no vet", "VetYN")] });
  const pair = within(screen.getByRole("listitem", { name: RULES_TEXT.pairTitle(2) }));
  const names = pair.getAllByRole("group").map((group) => group.getAttribute("aria-label")).filter((name) => name === NO_VET || name === DECLINES_VET);
  expect(names).toEqual([DECLINES_VET, NO_VET]);
  const buttons = within(pair.getByRole("group", { name: RULES_TEXT.pair.conflict })).getAllByRole("button");
  expect(buttons.map(({ textContent }) => textContent)).toEqual([RULES_TEXT.keep(DECLINES_VET), RULES_TEXT.keep(NO_VET), RULES_TEXT.keepBoth]);
  // Nothing is chosen before the person decides.
  expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "false"]);
  const wordsAt = (button: HTMLElement) => document.getElementById(button.getAttribute("aria-describedby") ?? "")?.textContent;
  expect(wordsAt(buttons[0]!)).toMatch(/^“Decline no vet”\. .*1\. /);
  expect(wordsAt(buttons[1]!)).toMatch(/^“Refer no vet”\. .*1\. /);
  fireEvent.click(buttons[0]!);
  expect(row(NO_VET).getByText(RULES_TEXT.lostPair)).toBeTruthy();
});

it("says that the limits of two rules are different", async () => {
  const over = (quote: string, limit: string) => given(quote, { anyOf: [[test("Dogs", "more-than", limit)]], reason: quote });
  await open(listSpec("Refer over 20", "Refer over 30"), { "- Refer over 20": [over("Refer over 20", "20")], "- Refer over 30": [over("Refer over 30", "30")] });
  expect(screen.getByRole("group", { name: RULES_TEXT.pair.limits })).toBeTruthy();
  expect(RULES_TEXT.pair.limits).toMatch(/limits are different/);
});

it("divides an item with two texts and joins it again, and the focus stays in the list", async () => {
  await open(listSpec("Refer no vet", "Refer a missing vet"), { "- Refer no vet": [refer("Refer no vet", "VetYN", { authorityLevel: 3 })], "- Refer a": [refer("Refer a missing vet", "VetYN", { authorityLevel: 5 })] });
  expect(row(NO_VET).getByText(RULES_TEXT.levels([3, 5]))).toBeTruthy();
  pressIn(NO_VET, RULES_TEXT.divide);
  // The two parts have the same words, so the name also has the place or a number.
  const parts = screen.getAllByRole("group", { name: new RegExp(`^${NO_VET}`) });
  expect(new Set(parts.map((one) => one.getAttribute("aria-label"))).size).toBe(2);
  const join = within(parts[1]!).getByRole("button", { name: new RegExp(`^${RULES_TEXT.join}`) });
  join.focus();
  fireEvent.click(join);
  expect(screen.getAllByRole("group", { name: NO_VET })).toHaveLength(1);
  expect(document.activeElement?.textContent).toBe(NO_VET);
});

it("adds a suggested question for a missing one, and reads only that text again", async () => {
  const text = listSpec("Decline no vet", "Refer no fence");
  const missing = decline("Decline no vet", "VetYN", { anyOf: [], untested: "If a vet visits" });
  const fence = refer("Refer no fence", "FenceYN");
  const at = text.indexOf("Decline no vet");
  const answer: Answer = (_body, call) => ({ "- Decline": [call === 1 ? missing : decline("Decline no vet", "VetYN")], "- Refer": [fence] });
  const { bodies } = await open(text, {}, { answer, set: without("VetYN"), suggestions: [{ ...VET, id: "other", at: 0, text: "Another question?" }, { ...VET, at }] });
  press(new RegExp(`^${RULES_TEXT.addQuestion}`));
  const select = screen.getByRole<HTMLSelectElement>("combobox", { name: new RegExp(`^${RULES_TEXT.questionLabel}`) });
  // Only the suggestion that comes from the same text.
  expect(within(select).getAllByRole("option").map(({ textContent }) => textContent)).toEqual([VET.text]);
  press(new RegExp(`^${RULES_TEXT.askAgain}`));
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[1]!.units.map(({ text: own }) => own)).toEqual(["- Decline no vet"]);
  expect(await screen.findByRole("group", { name: DECLINES_VET })).toBeTruthy();
});

it("offers each suggestion when none comes from the text, and says when there is none", async () => {
  const replies = { "- Decline": [decline("Decline no vet", "VetYN", { anyOf: [], untested: "If a vet visits" })] };
  await open(listSpec("Decline no vet"), replies, { suggestions: [{ ...VET, at: 0 }] });
  press(new RegExp(`^${RULES_TEXT.addQuestion}`));
  expect(screen.getByText(RULES_TEXT.otherQuestions)).toBeTruthy();
  // The rule has no other condition, so the item does not offer to build it without that part.
  expect(screen.getByText(RULES_TEXT.untestedOnly)).toBeTruthy();
  expect(screen.queryByText(RULES_TEXT.why.untested)).toBeNull();
  expect(screen.getByRole("option", { name: VET.text })).toBeTruthy();
  cleanup();
  await open(listSpec("Decline no vet"), replies);
  press(new RegExp(`^${RULES_TEXT.addQuestion}`));
  expect(screen.getByText(RULES_TEXT.noQuestions)).toBeTruthy();
});

it("shows first a rule that Assist could build before a change of the questions", async () => {
  const { use } = await open(listSpec("Refer no vet", "Refer no fence"), { "- Refer no vet": [refer("Refer no vet", "VetYN")], "- Refer no fence": [refer("Refer no fence", "FenceYN", { authorityLevel: null })] });
  expect(screen.queryByRole("list", { name: RULES_TEXT.groups.broken })).toBeNull();
  use(without("VetYN"));
  expect(screen.getAllByRole("heading", { level: 3 })[0]!.textContent).toBe(RULES_TEXT.heading(RULES_TEXT.groups.broken, 1, 0));
  const [item] = rows(RULES_TEXT.groups.broken);
  expect(within(item!).getByText(RULES_TEXT.states.broken)).toBeTruthy();
  expect(within(item!).getByText(RULES_TEXT.broken)).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe(RULES_TEXT.brokenCount(1));
  use(FULL);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("asks about a warning whose question has no place, with the reason, and the person can leave it out", async () => {
  await open(listSpec("Warn about a flat roof"), { "- Warn": [given("Warn about a flat roof", { kind: "warning", anyOf: [[{ ...test("Kennels", "more-than", "2"), measure: "row-count" }]], reason: "Is the roof flat?" })] });
  const [item] = rows(RULES_TEXT.groups.decisions);
  expect(within(item!).getByText(RULES_TEXT.why.place)).toBeTruthy();
  expect(within(item!).getByText(WARNING_REASON.count("The Kennels"))).toBeTruthy();
  expect(within(item!).queryByRole("button", { name: /accept|build/i })).toBeNull();
  fireEvent.click(within(item!).getByRole("button", { name: new RegExp(`^${RULES_TEXT.leaveOut}`) }));
  expect(status()).toContain(RULES_TEXT.noDecision);
});

it("shows where the question of a warning goes, and the person can change its kind of answer", async () => {
  await open(listSpec("Warn with no alarm"), { "- Warn": [given("Warn with no alarm", { kind: "warning", anyOf: [[test("AlarmYN", "is", "No")]], reason: "Please confirm the bell is on." })] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.warning, false));
  const own = () => within(rows(RULES_TEXT.groups.warning)[0]!);
  const page = FULL.questionPages.find(({ questions }) => questions.some(({ formName }) => formName === "AlarmYN"))!.pageTitle!;
  expect(own().getByText(WARNING_TEXT.onPage(page))).toBeTruthy();
  const kind = () => own().getByRole<HTMLSelectElement>("combobox", { name: new RegExp(`^${WARNING_TEXT.kind}`) });
  expect(kind().value).toBe("confirm");
  fireEvent.change(kind(), { target: { value: "details" } });
  expect(kind().value).toBe("details");
  expect(own().getByRole("button", { name: new RegExp(`^${RULES_TEXT.accept}`) })).toBeTruthy();
});

it("says that the broker can go on with no answer when the question of a warning in a table is not required", async () => {
  const tests = [test("Region", "is", "North"), test("Claims_Inspected", "is-not", "ticked")];
  await open(listSpec("Warn with no inspection"), { "- Warn": [given("Warn with no inspection", { kind: "warning", anyOf: [tests], reason: "Give the date of the next inspection" })] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.warning, false));
  const text = rows(RULES_TEXT.groups.warning)[0]!.textContent;
  expect(text).toMatch(/can go on with no answer/);
  expect(text).not.toMatch(/must answer/);
});

it("does not say that Assist builds a text that the model gave no result for", async () => {
  await open(listSpec("Refer no vet"), { "- Refer": null });
  const accept = within(rows(RULES_TEXT.groups.decisions)[0]!).getByRole("button", { name: new RegExp(`^${RULES_TEXT.acceptRead}`) });
  expect(accept.textContent).not.toMatch(/build/i);
  fireEvent.click(accept);
  expect(status()).toContain(RULES_TEXT.noDecision);
  expect(screen.getByText(RULES_TEXT.wasRead)).toBeTruthy();
});

it("says that an endorsement needs its wording, and that a rule has no endorsement", async () => {
  const text = "## 8. Endorsements\n\n| ID | Title | Summary |\n| --- | --- | --- |\n| 0001 | Kennel fire | A summary of the fire terms. |\n\n## 9. Triggers\n\n- Add 0001 with no alarm\n";
  await open(text, { "- Add": [adds("Add 0001", "0001")] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.endorsement, false));
  expect(row(/0001.+Kennel fire/).getByText(RULES_TEXT.needsWording)).toBeTruthy();
  pressIn(/0001.+Kennel fire/, RULES_TEXT.leaveOut);
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.trigger, false));
  expect(row(/^Adds endorsement 0001/).getByText(RULES_TEXT.why.record)).toBeTruthy();
});

it("gives its own words for a part that is too large, and leaves out its texts", async () => {
  await open(listSpec("Refer no vet", "Refer no fence"), {}, { answer: () => json(413, { error: "too-large", message: "x" }) });
  expect(screen.getByText(RULES_TEXT.tooLarge(2))).toBeTruthy();
  expect(screen.queryByRole("button", { name: RULES_TEXT.goOn })).toBeNull();
  press(RULES_TEXT.leaveOutPart(2));
  expect(count(RULES_TEXT.count.leftOut)).toBe("2");
});

it("stops the calls, keeps the results, and goes on", async () => {
  const gate = deferred<Response>();
  let isHeld = true;
  const { activity } = await open(listSpec("Refer no vet"), {}, { answer: () => (isHeld ? gate.promise : { "- Refer": [refer("Refer no vet", "VetYN")] }) }, false);
  press(RULES_TEXT.start);
  await waitFor(() => expect(activity).toHaveBeenLastCalledWith({ running: true }));
  press(RULES_TEXT.stop);
  expect(status()).toContain(RULES_TEXT.stopped.person);
  expect(count(RULES_TEXT.count.notRead)).toBe("1");
  isHeld = false;
  press(RULES_TEXT.goOn);
  await waitFor(() => expect(count(RULES_TEXT.count.built)).toBe("1"));
  expect(activity).toHaveBeenLastCalledWith({ running: false, decisions: 0 });
});

it("filters by state, kind, and words, and a decided item stays until the filter changes", async () => {
  await open(KENNEL_SPEC, SINGLES);
  choose(RULES_TEXT.stateLabel, "decision");
  expect(screen.getAllByRole("group").filter((one) => one.dataset.rule !== undefined)).toHaveLength(2);
  choose(new RegExp(`^${RULES_TEXT.levelLabel}: .+Dogs`), "3");
  expect(row(/The Dogs/).getByText(RULES_TEXT.states.built)).toBeTruthy();
  press(RULES_TEXT.toFirst);
  expect(screen.queryByRole("group", { name: /The Dogs/ })).toBeNull();
  expect(document.activeElement?.textContent).toMatch(/The Roof/);
  choose(RULES_TEXT.stateLabel, "all");
  choose(RULES_TEXT.kindLabel, "decline");
  // A filter opens the groups.
  expect(screen.getAllByRole("group").filter((one) => one.dataset.rule !== undefined)).toHaveLength(3);
  fireEvent.change(screen.getByRole("searchbox", { name: RULES_TEXT.searchLabel }), { target: { value: "LICENCE" } });
  expect(screen.getAllByRole("group").filter((one) => one.dataset.rule !== undefined)).toHaveLength(1);
  fireEvent.change(screen.getByRole("searchbox", { name: RULES_TEXT.searchLabel }), { target: { value: "no such words" } });
  expect(screen.getByText(RULES_TEXT.noMatch)).toBeTruthy();
});

it("shows a part of a long list, and the focus goes to the first new item", async () => {
  const numbers = Array.from({ length: PAGE_ROWS + 5 }, (_, index) => index + 1);
  const over = (n: number) => given(`Decline ${n}.`, { kind: "decline", anyOf: [[test("Dogs", "is", String(n))]], reason: `Dogs ${n}`, authorityLevel: null, untested: "An agreement" });
  await open(listSpec(...numbers.map((n) => `Decline ${n}.`)), Object.fromEntries(numbers.map((n) => [`- Decline ${n}.`, [over(n)]])));
  expect(rows(RULES_TEXT.groups.decisions)).toHaveLength(PAGE_ROWS);
  press(RULES_TEXT.more(5));
  expect(rows(RULES_TEXT.groups.decisions)).toHaveLength(PAGE_ROWS + 5);
  expect(rows(RULES_TEXT.groups.decisions)[PAGE_ROWS]!.contains(document.activeElement)).toBe(true);
});

it("reports the results and the decisions of the person", async () => {
  const { activity } = await open(KENNEL_SPEC, SINGLES);
  expect(activity).toHaveBeenLastCalledWith({ running: false, decisions: 0 });
  choose(new RegExp(`^${RULES_TEXT.levelLabel}: .+Dogs`), "3");
  expect(activity).toHaveBeenLastCalledWith({ running: false, decisions: 1 });
  cleanup();
  expect(activity).toHaveBeenLastCalledWith(undefined);
});

it("has no word of the code, and shows text of the model as text only", async () => {
  await open(
    listSpec("Refer no vet", "Refer no fence", "Warn", "Decline 1"),
    { "- Refer no vet": [refer("Refer no vet", "VetYN", { untested: "A <b>vet</b>" })], "- Refer no fence": [refer("Refer no fence", "Missing")], "- Warn": [given("Warn", { kind: "warning", reason: "W" })], "- Decline": null },
  );
  choose(RULES_TEXT.stateLabel, "not-built");
  choose(RULES_TEXT.stateLabel, "all");
  for (const name of [RULES_TEXT.groups.refer, RULES_TEXT.groups.warning]) {
    const closed = screen.queryByRole("button", { name: RULES_TEXT.openGroup(name, false) });
    if (closed !== null) fireEvent.click(closed);
  }
  expect(document.body.textContent).not.toMatch(/\bunits?\b|endorsement-trigger|is-not|group-\d|untested|not-built|multi-?page|VetYN"|\[object/i);
  expect(screen.getByText("A <b>vet</b>")).toBeTruthy();
  expect(document.querySelector("b")).toBeNull();
});

// The review of 2026-12-30.

const FAILED: [string, () => Response][] = [
  ["a call that fails", () => json(500, { error: "x", message: "The call failed." })],
  ["a part that is too large", () => json(413, { error: "too-large", message: "x" })],
  ["a reply that Assist cannot read", () => json(200, { reply: 5 })],
];
it.each(FAILED)("gives the number of texts that Assist did not read after %s", async (_name, answer) => {
  const { activity } = await open(listSpec("Refer no vet", "Refer no fence"), {}, { answer });
  expect(status()).toBe(`${RULES_TEXT.noDecisionYet} ${RULES_TEXT.unfinished(2)}`);
  expect(count(RULES_TEXT.count.notRead)).toBe("2");
  expectSum();
  // Nothing was read, so a click that leaves the review loses nothing.
  expect(activity).toHaveBeenLastCalledWith({ running: false });
});

it("stops after too many failed calls, and says how many texts stay", async () => {
  const long = Array.from({ length: 400 }, (_, index) => `Refer number ${index} ${"word ".repeat(60)}`);
  const { bodies } = await open(listSpec(...long), {}, { answer: () => json(500, { error: "x", message: "The call failed." }) });
  expect(bodies.reduce((sum, { units }) => sum + units.length, 0)).toBeLessThan(400);
  expect(status()).toBe(`${RULES_TEXT.stopped.failures} ${RULES_TEXT.noDecisionYet} ${RULES_TEXT.unfinished(400)}`);
  expect(button(RULES_TEXT.goOn).disabled).toBe(false);
});

it("has counts that agree while Assist reads a text again, and after a stop", async () => {
  const gate = deferred<Response>();
  const text = listSpec("Decline no vet", "Refer no fence");
  const untested = decline("Decline no vet", "FenceYN", { untested: "If a vet visits" });
  const answer: Answer = (_body, call) => (call === 1 ? { "- Decline": [untested], "- Refer": [refer("Refer no fence", "AlarmYN")] } : gate.promise);
  await open(text, {}, { answer, set: without("VetYN"), suggestions: [{ ...VET, at: text.indexOf("Decline no vet") }] });
  expectSum();
  press(new RegExp(`^${RULES_TEXT.addQuestion}`));
  press(new RegExp(`^${RULES_TEXT.askAgain}`));
  await screen.findByRole("button", { name: RULES_TEXT.stop });
  expectSum();
  press(RULES_TEXT.stop);
  expectSum();
  expect(status()).toContain(RULES_TEXT.unfinished(1));
  expect(status()).not.toContain(RULES_TEXT.noDecision);
});

it("does not promise a call for a question that does not fit the build", async () => {
  const missing = decline("Decline no vet", "VetYN", { anyOf: [], untested: "If a vet visits" });
  const { bodies } = await open(listSpec("Decline no vet"), { "- Decline": [missing] }, { set: without("VetYN"), suggestions: [VET], fits: false });
  press(new RegExp(`^${RULES_TEXT.addQuestion}`));
  press(new RegExp(`^${RULES_TEXT.askAgain}`));
  expect(status()).toContain(RULES_TEXT.done.notAdded(VET.text));
  expect(status()).not.toContain(RULES_TEXT.done.question(VET.text));
  expect(bodies).toHaveLength(1);
});

it("keeps the focus in the review after the start, and opens the closed list of the first decision", async () => {
  await open(KENNEL_SPEC, SINGLES, {}, false);
  press(RULES_TEXT.start);
  expect(document.activeElement).toBe(screen.getByRole("status", { name: RULES_TEXT.statusLabel }));
  expect(status()).toBe(RULES_TEXT.done.start);
  await waitFor(() => expect(status()).toContain("2 decisions are open"));
  for (let turn = 0; turn < 2; turn += 1) {
    press(RULES_TEXT.toFirst);
    expect(document.activeElement?.textContent).toMatch(/The Dogs/);
    press(RULES_TEXT.openGroup(RULES_TEXT.groups.decisions, true));
  }
  press(RULES_TEXT.toFirst);
  expect(document.activeElement?.textContent).toMatch(/The Dogs/);
});

it("counts a pair as one decision, and gives each button its own name", async () => {
  const { activity } = await open(listSpec("Refer no vet", "Decline no vet", "Refer no fence", "Decline no fence"), {
    "- Refer no vet": [refer("Refer no vet", "VetYN")],
    "- Decline no vet": [decline("Decline no vet", "VetYN")],
    "- Refer no fence": [refer("Refer no fence", "FenceYN")],
    "- Decline no fence": [decline("Decline no fence", "FenceYN")],
  });
  expect(status()).toContain(RULES_TEXT.decisions(2));
  const names = screen.getAllByRole("button").map((one) => one.getAttribute("aria-label") ?? one.textContent);
  expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`^${RULES_TEXT.keepBoth}`) })[0]!);
  expect(activity).toHaveBeenLastCalledWith({ running: false, decisions: 1 });
  expect(status()).toContain(RULES_TEXT.decisions(1));
});

it("shows all of a long text that the model gave no result for", async () => {
  await open(listSpec(`Refer no vet ${"x ".repeat(300)}and the limit is 500`), { "- Refer": null });
  expect(screen.getByText(/and the limit is 500/)).toBeTruthy();
});

it("has the number of open decisions in the heading of a closed list", async () => {
  const text = "## 8. Endorsements\n\n| ID | Title | Summary |\n| --- | --- | --- |\n| 0001 | Kennel fire | A summary of the fire terms. |\n\n## 9. Triggers\n\n- Add 0001 with no alarm\n";
  await open(text, { "- Add": [adds("Add 0001", "0001")] });
  press(RULES_TEXT.openGroup(RULES_TEXT.groups.endorsement, false));
  pressIn(/0001.+Kennel fire/, RULES_TEXT.leaveOut);
  expect(screen.getByRole("heading", { name: RULES_TEXT.heading(RULES_TEXT.groups.trigger, 1, 1) })).toBeTruthy();
  expect(RULES_TEXT.heading("X", 3, 1)).toBe("X (3), 1 decision open");
});

it("has a compact decision: the rule, the question, the place, and the actions", async () => {
  await open(listSpec("Decline a dog unless agreed"), { "- Decline": [decline("Decline a dog", "VetYN", { untested: "An earlier agreement", reason: "Has a vet" })] });
  const item = row(DECLINES_VET);
  expect(item.getByText(RULES_TEXT.why.untested)).toBeTruthy();
  expect(item.getByText("An earlier agreement")).toBeTruthy();
  expect(sourceLines(DECLINES_VET)).toEqual(['“Decline a dog”. From the section "1. Rules".']);
  expect(item.queryByText(/Has a vet/)).toBeNull();
  details(DECLINES_VET);
  expect(item.getByText(/Has a vet/)).toBeTruthy();
  expect(item.getByText("Decline a dog").tagName).toBe("MARK");
  // An action keeps the details open.
  pressIn(DECLINES_VET, RULES_TEXT.acceptWithout);
  expect(row(DECLINES_VET).getByText(/Has a vet/)).toBeTruthy();
});

it("offers to continue without a rule that Assist can no longer build", async () => {
  const { use } = await open(listSpec("Refer no vet"), { "- Refer": [refer("Refer no vet", "VetYN", { authorityLevel: null })] });
  choose(`${RULES_TEXT.levelLabel}: ${NO_VET}`, "4");
  use(without("VetYN"));
  press(new RegExp(`^${RULES_TEXT.acceptNotBuilt}`));
  expect(RULES_TEXT.acceptNotBuilt).toBe("Continue without this rule");
  expect(status()).toContain(RULES_TEXT.noDecision);
});

it("adds no question while the build is not ready", async () => {
  const replies = { "- Decline": [decline("Decline no vet", "VetYN", { anyOf: [], untested: "If a vet visits" })] };
  const { ready } = await open(listSpec("Decline no vet"), replies, { set: without("VetYN"), suggestions: [VET] });
  press(new RegExp(`^${RULES_TEXT.addQuestion}`));
  expect(button(new RegExp(`^${RULES_TEXT.askAgain}`)).disabled).toBe(false);
  ready(false);
  expect(button(new RegExp(`^${RULES_TEXT.askAgain}`)).disabled).toBe(true);
});

it("has one number for the decisions that the person must make, and names the other counts as texts", async () => {
  await open(listSpec("Refer no vet", "Decline no vet"), { "- Refer": [refer("Refer no vet", "VetYN")], "- Decline": [decline("Decline no vet", "VetYN")] });
  // Two rules and two texts, but one choice.
  expect(status()).toContain("1 decision is open.");
  expect(screen.getByRole("heading", { name: "Rules to decide (2), 1 decision open" })).toBeTruthy();
  expect(screen.getByText(RULES_TEXT.countsNote).textContent).toMatch(/^Count of the texts\./);
  expect(count("Texts with an open decision")).toBe("2");
  expect(document.body.textContent).not.toMatch(/Needs? a decision:? ?\(?\d/);
});

// The second review.

it("shows the quoted words in the closed item, so that the person sees a wrong limit, and counts a text from a picture", async () => {
  const text = listSpec("Refer over 30 dogs");
  const wrong = given("Refer over 30 dogs", { anyOf: [[test("Dogs", "more-than", "20")]], reason: "Over 30", authorityLevel: 9 });
  await open(text, { "- Refer": [wrong] }, { pictures: [{ page: 4, start: 0, end: text.length }] });
  // The number is not in the text, so the rule is a decision.
  expect(row(/The Dogs.+20/).getByText("The rule has the number 20 for “The Dogs”. The text does not have this number. It has 30.")).toBeTruthy();
  expect(sourceLines(/The Dogs.+20/)).toEqual(['“Refer over 30 dogs”. From the section "1. Rules". Authority level 9.']);
  expect(row(/The Dogs.+20/).getByText(RULES_TEXT.toCheck(1))).toBeTruthy();
});

it("says which text gives which level", async () => {
  await open(listSpec("Refer no vet", "Refer a missing vet"), { "- Refer no vet": [refer("Refer no vet", "VetYN", { authorityLevel: 3 })], "- Refer a": [refer("Refer a missing vet", "VetYN", { authorityLevel: 5 })] });
  expect(sourceLines(NO_VET)).toEqual(['“Refer no vet”. From the section "1. Rules". Authority level 3.', '“Refer a missing vet”. From the section "1. Rules". Authority level 5.']);
});

async function readAgain(reply: Replies) {
  const gate = deferred<void>();
  const text = listSpec("Decline no vet", "Refer no fence");
  const first = decline("Decline no vet", "FenceYN", { untested: "If a vet visits" });
  const answer: Answer = async (body, call) => {
    if (call === 1) return { "- Decline": [first], "- Refer": [refer("Refer no fence", "AlarmYN")] };
    await gate.promise;
    return json(200, { reply: replyFor(body.units, reply), model: "synth-model", durationMs: 1, issues: [] });
  };
  await open(text, {}, { answer, set: without("VetYN"), suggestions: [{ ...VET, at: text.indexOf("Decline no vet") }] });
  press(new RegExp(`^${RULES_TEXT.addQuestion}`));
  press(new RegExp(`^${RULES_TEXT.askAgain}`));
  await screen.findByRole("button", { name: RULES_TEXT.stop });
  return async () => {
    gate.resolve();
    await waitFor(() => expect(screen.queryByRole("button", { name: RULES_TEXT.stop })).toBeNull());
  };
}

it("moves the focus to the new result of the text that got a question", async () => {
  const end = await readAgain({ "- Decline": [decline("Decline no vet", "VetYN")] });
  await end();
  await waitFor(() => expect(document.activeElement?.textContent).toBe(DECLINES_VET));
});

it("moves the focus to the status when the item of the text is in a closed list", async () => {
  const end = await readAgain({ "- Decline": [decline("Decline no vet", "VetYN")] });
  fireEvent.click(button(RULES_TEXT.openGroup(RULES_TEXT.groups.decisions, true)));
  expect(document.activeElement).toBe(document.body);
  await end();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("status", { name: RULES_TEXT.statusLabel })));
});

it("does not move the focus of a person who works at another place", async () => {
  const end = await readAgain({ "- Decline": [decline("Decline no vet", "VetYN")] });
  const search = screen.getByRole("searchbox");
  search.focus();
  await end();
  await screen.findByRole("group", { name: DECLINES_VET });
  expect(document.activeElement).toBe(search);
});

it("has one number for the texts that Assist did not read, also for a text with an open decision", async () => {
  await readAgain({});
  expect(status()).not.toContain(RULES_TEXT.noDecision);
  press(RULES_TEXT.stop);
  expect(status()).toContain(RULES_TEXT.unfinished(1));
  expect(count(RULES_TEXT.count.notRead)).toBe("1");
  expectSum();
});

it("keeps open details when the person goes to the first open decision", async () => {
  await open(KENNEL_SPEC, SINGLES);
  details(/The Dogs/);
  press(RULES_TEXT.toFirst);
  expect(row(/The Dogs/).getByRole("button", { name: new RegExp(`^${RULES_TEXT.details(true)}`) })).toBeTruthy();
  press(RULES_TEXT.toFirst);
  expect(row(/The Dogs/).getByRole("button", { name: new RegExp(`^${RULES_TEXT.details(true)}`) })).toBeTruthy();
});

it("lets a keyboard user scroll a long text, and adds no stop for a short one", async () => {
  await open(listSpec(`Refer no vet ${"x ".repeat(300)}`, "Refer it"), { "- Refer": null });
  const texts = screen.getAllByRole("region", { name: new RegExp(`^${RULES_TEXT.wholeText}`) });
  expect(texts.map(({ tabIndex }) => tabIndex)).toEqual([0]);
});

// A suggested or a written question that can repeat a question of the build. The person says which one gives the fact.
describe("a question that can repeat one of the build", () => {
  const FENCE = FULL.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "FenceYN")!.text!;
  const AGAIN = `${FENCE.replace(/\?$/, "")} now?`;
  const WHY = "The question about the fence does not show for this case";
  const missing = decline("Decline no vet", "FenceYN", { anyOf: [], untested: WHY });
  const openWith = (second: ReturnType<typeof decline>, suggestions = [{ ...VET, text: AGAIN }]) => open(listSpec("Decline no vet"), {}, { answer: (_body, call) => ({ "- Decline": [call === 1 ? missing : second] }), set: without("VetYN"), suggestions });
  const pressAdd = () => {
    if (screen.queryByRole("button", { name: new RegExp(`^${RULES_TEXT.askAgain}`) }) === null) press(new RegExp(`^${RULES_TEXT.addQuestion}`));
    press(new RegExp(`^${RULES_TEXT.askAgain}`));
  };
  const box = () => screen.queryByRole("alertdialog");

  it("shows the two texts and the reason of the reading, and builds the rule with the question of the build", async () => {
    const { bodies } = await openWith(decline("Decline no vet", "FenceYN"));
    pressAdd();
    for (const words of [`The build asks "${FENCE}"`, AGAIN, WHY]) expect(box()!.textContent).toContain(words);
    press("Use the question of the build");
    expect(status()).toContain(RULES_TEXT.done.question(FENCE));
    await waitFor(() => expect(bodies).toHaveLength(2));
    // Only this text, and the model gets the name of the question.
    expect(bodies[1]!.units.map(({ text }) => text)).toEqual(["- Decline no vet"]);
    expect(JSON.stringify(bodies[1]!.units)).toContain("FenceYN");
    expect(JSON.stringify(bodies[1]!.pages)).not.toContain(AGAIN);
    await waitFor(() => expect(count(RULES_TEXT.count.built)).toBe("1"));
    expect(screen.queryByText(RULES_TEXT.stillUntested(FENCE))).toBeNull();
  });

  it("leaves the rule open with its actions when the next reading does not use the question, and says why", async () => {
    const { bodies } = await openWith({ ...missing, untested: "The answer about the fence says nothing about a vet" });
    pressAdd();
    press("Use the question of the build");
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(await screen.findByText(RULES_TEXT.stillUntested(FENCE))).toBeTruthy();
    expect(document.body.textContent).toContain("The answer about the fence says nothing about a vet");
    expect([button(new RegExp(`^${RULES_TEXT.addQuestion}`)), button(new RegExp(`^${RULES_TEXT.leaveOut}`))]).toHaveLength(2);
    // The person can still add the question.
    pressAdd();
    press("Add this question too");
    await waitFor(() => expect(bodies).toHaveLength(3));
    await waitFor(() => expect(screen.queryByText(RULES_TEXT.stillUntested(FENCE))).toBeNull());
  });

  it("says that the text was read again only after a result", async () => {
    const wait = deferred<Replies>();
    const { bodies } = await open(listSpec("Decline no vet"), {}, { answer: (_body, call) => (call === 1 ? { "- Decline": [missing] } : wait.promise), set: without("VetYN"), suggestions: [{ ...VET, text: AGAIN }] });
    pressAdd();
    press("Use the question of the build");
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(screen.queryByText(RULES_TEXT.stillUntested(FENCE))).toBeNull();
    press(RULES_TEXT.stop);
    await waitFor(() => expect(screen.queryByRole("button", { name: RULES_TEXT.stop })).toBeNull());
    expect(screen.queryByText(RULES_TEXT.stillUntested(FENCE))).toBeNull();
    expect(bodies).toHaveLength(2);
    wait.resolve({ "- Decline": [missing] });
  });

  it("keeps the selected rules when the person closes the box, and clears them after an answer", async () => {
    const both = { "- Decline a": [{ ...missing, quote: "Decline a" }], "- Decline b": [{ ...missing, quote: "Decline b" }] };
    const { bodies } = await open(listSpec("Decline a", "Decline b"), both, { set: without("VetYN"), suggestions: [{ ...VET, text: AGAIN, at: 0, more: [] }] });
    const opener = screen.queryByRole("button", { name: GROUP_TEXT.select.open(false) });
    expect(opener).not.toBeNull();
    fireEvent.click(opener!);
    const boxes = () => screen.getAllByRole<HTMLInputElement>("checkbox").filter((one) => one.closest(".rule-group__form") !== null);
    for (const one of boxes()) fireEvent.click(one);
    const send = () => fireEvent.submit(document.querySelector(".rule-group__form")!);
    send();
    expect(box()).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(boxes().map(({ checked }) => checked)).toEqual([true, true]);
    send();
    press("Use the question of the build");
    expect(document.querySelector(".rule-group__form")).toBeNull();
    await waitFor(() => expect(bodies).toHaveLength(2));
  });

  it("sends a second question that waits for a reading one time, also when its reply has no delay", async () => {
    const gate = deferred<void>();
    const texts = ["Decline no vet", "Decline no cat"];
    const answer: Answer = async (body, call) => {
      if (call === 2) await gate.promise;
      // A loop stops here, so that the test ends.
      if (call > 6) await new Promise(() => undefined);
      const own = texts.filter((text) => body.units.some((unit) => unit.text.includes(text)));
      return Object.fromEntries(own.map((text) => [`- ${text}`, [call === 1 ? { ...missing, quote: text } : decline(text, "FenceYN", { reason: text })]]));
    };
    const { bodies } = await open(listSpec(...texts), {}, { answer, set: without("VetYN"), suggestions: [{ ...VET, text: AGAIN }] });
    const add = (text: string) => {
      if (screen.queryByRole("button", { name: new RegExp(`^${RULES_TEXT.askAgain}.*${text}`) }) === null) press(new RegExp(`^${RULES_TEXT.addQuestion}.*${text}`));
      press(new RegExp(`^${RULES_TEXT.askAgain}.*${text}`));
      press("Use the question of the build");
    };
    // Not in act, because React then renders the start and the end of a fast call together, as in the browser.
    const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
    add(texts[0]!);
    await settle();
    add(texts[1]!);
    await settle();
    expect(bodies).toHaveLength(2);
    gate.resolve();
    await settle();
    await settle();
    expect(bodies.slice(1).map(({ units }) => units.map(({ text }) => text))).toEqual(texts.map((text) => [`- ${text}`]));
    expect(count(RULES_TEXT.count.built)).toBe("2");
  });

  it("does nothing on the Escape key", async () => {
    const { bodies } = await openWith(missing);
    pressAdd();
    fireEvent.keyDown(document, { key: "Escape" });
    expect([box(), bodies.length]).toEqual([null, 1]);
  });

  const writeIt = (words: string) => {
    fireEvent.change(screen.getByLabelText(QUESTION_TEXT.text), { target: { value: words } });
    fireEvent.change(screen.getByLabelText(QUESTION_TEXT.type), { target: { value: "YesNo" } });
    const place = screen.getByLabelText<HTMLSelectElement>(QUESTION_TEXT.place);
    fireEvent.change(place, { target: { value: [...place.options].find(({ value }) => value.startsWith("page:"))!.value } });
    fireEvent.submit(screen.getByLabelText(QUESTION_TEXT.text).closest("form")!);
  };

  it("asks for a question that the person writes too, and keeps the words with the question of the build", async () => {
    const { bodies, written } = await openWith(missing, []);
    press(new RegExp(`^${RULES_TEXT.addQuestion}`));
    writeIt(AGAIN);
    expect(box()!.textContent).toContain(FENCE);
    expect(written).toEqual([]);
    press("Use the question of the build");
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(written).toEqual([]);
    expect(await screen.findByText(RULES_TEXT.stillUntested(FENCE))).toBeTruthy();
    if (screen.queryByLabelText(QUESTION_TEXT.text) === null) press(new RegExp(`^${RULES_TEXT.addQuestion}`));
    expect(screen.getByLabelText<HTMLInputElement>(QUESTION_TEXT.text).value).toBe(AGAIN);
    writeIt(AGAIN);
    press("Add this question too");
    // One question, and no second box for the question that is now in the build.
    expect([box(), written.map(({ question }) => question)]).toEqual([null, [AGAIN]]);
    await waitFor(() => expect(bodies).toHaveLength(3));
  });

  // After an undo, the question is a suggestion that nobody accepted. The person writes it again, and answers the box one time.
  it("opens one box only for a question that the person wrote before and took out", async () => {
    const page = FULL.questionPages[0]!.questionPageId!;
    const before = writeQuestion(undefined, without("VetYN"), specSections(listSpec("Decline no vet")), { question: AGAIN, controlType: "YesNo", options: [], table: null, page }, [{ start: 0, end: 5 }]);
    if (!("id" in before)) throw new Error(before.why);
    const { bodies, written } = await openWith(missing, [{ ...VET, id: before.id, text: AGAIN }]);
    press(new RegExp(`^${RULES_TEXT.addQuestion}`));
    writeIt(AGAIN);
    press("Add this question too");
    expect([box(), written.length]).toEqual([null, 1]);
    await waitFor(() => expect(bodies).toHaveLength(2));
  });

  it("asks nothing for a written question that no question is near", async () => {
    const { written } = await openWith(missing, []);
    press(new RegExp(`^${RULES_TEXT.addQuestion}`));
    writeIt("Who feeds the hamsters at weekends?");
    expect([box(), written.length]).toEqual([null, 1]);
  });
});

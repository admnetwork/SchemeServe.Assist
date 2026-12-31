// @vitest-environment jsdom
import { cleanup, configure, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { test } from "../../../test/rule-result";
import { adds, decline, listSpec, refer, type Replies } from "../../../test/rules-review";
import { FULL, open, press, pressIn, row, status, suggestionFor, without } from "../../../test/rules-review-view";
import type { UntestedKind } from "../../domain/build/rules/result";
import { GROUP_TEXT } from "./rules-groups-text";
import { RULES_TEXT } from "./rules-review-text";

// The texts that name a risk and give no action, and the rules that need a fact that no question asks for (slice 18). Synthetic values only.

beforeEach(() => configure({ reactStrictMode: true }));
afterEach(() => {
  cleanup();
  configure({ reactStrictMode: false });
});

const group = (name: RegExp) => within(screen.getByRole("group", { name }));
const lines = (name: RegExp) => group(name).getAllByRole("listitem").filter((one) => one.dataset.member !== undefined).map(({ textContent }) => textContent);
const pressOf = (name: RegExp, action: RegExp) => fireEvent.click(group(name).getByRole("button", { name: action }));
const unclear = (quote: string, question: string, ...kinds: UntestedKind[]) => refer(quote, question, { authorityLevel: null, untested: `No action: ${quote}`, untestedKinds: ["doubt", ...kinds] });
const NO_ACTION = /^3 texts do not say what to do\. Is each one a rule\?/;
const THREE = () => open(listSpec("Risk A", "Risk B", "Risk C"), { "- Risk A": [unclear("Risk A", "VetYN")], "- Risk B": [unclear("Risk B", "FenceYN")], "- Risk C": [unclear("Risk C", "AlarmYN", "missing-fact")] });

it("asks one time what to do with the texts that give no action, and says what each choice builds", async () => {
  await THREE();
  expect(group(NO_ACTION).getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Leave all out", "Refer 2 of the 3", "Decline 2 of the 3", "Decide each rule"]);
  expect(group(NO_ACTION).getByText("“Refer” and “Decline” do not change 1 rule, because no question tests a part of its text. The rule would then apply to too many cases. To build it, use “Decide each rule”.")).toBeTruthy();
  expect(lines(NO_ACTION)).toHaveLength(3);
  pressOf(NO_ACTION, /^Decline 2 of the 3/);
  expect(lines(NO_ACTION)[0]).toMatch(/^Declines when the answer to “The VetYN” is Yes Ready to build\./);
  expect(lines(NO_ACTION)[2]).toMatch(/^Refers when/);
  expect(group(NO_ACTION).getByText("Your answer: decline 2.")).toBeTruthy();
  // The last rule, and its level.
  expect(status()).toContain("2 decisions are open");
  pressOf(NO_ACTION, /^Leave 1 of the 3 out/);
  expect(status()).toContain("No decision is open");
  expect(group(NO_ACTION).getByText("Your answer: decline 2, leave out 1.")).toBeTruthy();
  expect(lines(NO_ACTION)).toHaveLength(3);
});

it("lets the person choose the action of one rule, and marks it as a choice of the person", async () => {
  await THREE();
  pressOf(NO_ACTION, /^Decide each rule/);
  expect(row(/^Refers when .*The AlarmYN/).getByText("The text does not say what to do. Do you refer or decline such a case?")).toBeTruthy();
  pressIn(/^Refers when .*The AlarmYN/, "Decline it");
  const declined = row(/^Declines when .*The AlarmYN/);
  expect(declined.getByText("You chose to decline. The text gives no action.")).toBeTruthy();
  expect(declined.queryByRole("button", { name: /^Decline it/ })).toBeNull();
  pressIn(/^Declines when .*The AlarmYN/, "Refer it");
  expect(row(/^Refers when .*The AlarmYN/).getByText("You chose to refer. The text gives no action.")).toBeTruthy();
  expect(row(/^Refers when .*The AlarmYN/).getByRole("combobox", { name: /^Authority level/ })).toBeTruthy();
});

it("has a text with no condition open after “Refer all”, and says so before the choice", async () => {
  await open(listSpec("Risk A", "Risk B"), { "- Risk A": [unclear("Risk A", "VetYN")], "- Risk B": [{ ...unclear("Risk B", "FenceYN"), anyOf: [] }] });
  const two = /^2 texts do not say/;
  expect(group(two).getByText("Assist cannot build 1 rule, because it has no condition. It stays open until you leave it out.")).toBeTruthy();
  pressOf(two, /^Refer 1 of the 2/);
  expect(lines(two)[1]).toContain("Risk B");
  expect(status()).toContain("2 decisions are open");
});

it("offers no action for all of them when no question tests a part of each text", async () => {
  await open(listSpec("Risk A", "Risk B"), { "- Risk A": [unclear("Risk A", "VetYN", "missing-fact")], "- Risk B": [unclear("Risk B", "FenceYN", "missing-fact")] });
  const two = group(/^2 texts do not say/);
  expect(two.getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Leave all out", "Decide each rule"]);
  expect(two.queryByText(/“Refer”|“Decline”/)).toBeNull();
  expect(two.getByText("No question tests a part of each text. To build one of these rules, use “Decide each rule”.")).toBeTruthy();
});

it("says at which rule a text is after the choice of its action", async () => {
  await open(listSpec("Risk A", "Decline B"), { "- Risk A": [unclear("Risk A", "VetYN")], "- Decline B": [decline("Decline B", "VetYN", { reason: "No vet" })] });
  pressIn(/^Refers when/, "Decline it");
  const joined = row(/^Declines when/);
  expect(joined.getByText("You chose to decline for this text. Assist put it at this rule, because the answers are the same.")).toBeTruthy();
  expect(status()).toMatch(/You chose to decline: Refers when .*\. It is now one rule with another text: Declines when /);
});

it("shows a long text with no rule one time, and does not cut it", async () => {
  const long = `Decline a kennel that is ${"very ".repeat(30)}old`;
  await open(listSpec(long, "Decline B"), { "- Decline a": [{ ...missing(decline, long), reason: "Old", untested: "The age" }], "- Decline B": [missing(decline, "Decline B")] });
  const [line] = lines(/^2 rules need a fact/);
  expect(line!.split("Decline a kennel that is")).toHaveLength(2);
  expect(line).toContain(long);
});

const FACT = /^3 rules need a fact that no question asks for\. Do you add a question\?/
const missing = (make: typeof refer, quote: string) => make(quote, "VetYN", { anyOf: [], untested: `A fact about ${quote}`, untestedKinds: ["missing-fact"] });
const FACTS: [string, Replies] = [listSpec("Refer an island", "Decline a ruin", "Decline a swamp"), { "- Refer an": [missing(refer, "Refer an island")], "- Decline a ruin": [missing(decline, "Decline a ruin")], "- Decline a swamp": [missing(decline, "Decline a swamp")] }];

it("asks one time about the rules that need a fact, says what happens then, and keeps each decline on the page", async () => {
  await open(...FACTS);
  expect(status()).toContain("1 decision is open");
  expect(group(FACT).getByText(/SchemeServe does not check a fact with no question\. If you leave a rule out, the underwriter must check it by hand on each case\./)).toBeTruthy();
  expect(group(FACT).getByText("2 of these rules decline a case. With no such rule, SchemeServe can give a price for that case.")).toBeTruthy();
  expect(lines(FACT)[1]).toMatch(/Decline a ruin.*The text declines the case\..*A fact about Decline a ruin/);
  expect(lines(FACT)[0]).toContain("The text asks for a referral.");
  // The group has the text about the missing suggestion, so no other box repeats it.
  expect(screen.getAllByText(/Assist has no suggested question/)).toHaveLength(1);
  pressOf(FACT, /^Leave all out/);
  expect(status()).toContain("No decision is open");
  expect(lines(FACT)).toHaveLength(3);
  for (const line of lines(FACT)) expect(line).toContain("Left out.");
  expect(group(FACT).getByText("You left out 2 declines. SchemeServe can now give a price for such a case.")).toBeTruthy();
});

it("still offers one question for these rules when the build has a suggestion", async () => {
  await open(FACTS[0], FACTS[1], { set: without("VetYN"), suggestions: [suggestionFor(FACTS[0], [""], { at: -1 })] });
  expect(group(FACT).queryByText(/Assist has no suggested question/)).toBeNull();
  expect(screen.getByRole("group", { name: "Can one suggested question give the fact for some of these 3 rules?" })).toBeTruthy();
  press("Select rules for one question");
  expect(screen.getAllByRole("checkbox")).toHaveLength(3);
});

it("tells the rules that test a part apart from the ones that Assist cannot build", async () => {
  await open(`${FACTS[0].trimEnd()}\n- Refer a part\n`, { ...FACTS[1], "- Refer a part": [refer("Refer a part", "FenceYN", { untested: "A part", untestedKinds: ["missing-fact"] })] });
  expect(group(FACT)).toBeTruthy();
  expect(screen.getByRole("group", { name: "1 rule tests only a part of its text, and no question asks for the other part" })).toBeTruthy();
});

it("keeps a decline that goes out with its group on the page", async () => {
  await open(listSpec("Decline A", "Refer B"), { "- Decline A": [decline("Decline A", "VetYN", { untested: "An agreement", untestedKinds: ["exception"] })], "- Refer B": [refer("Refer B", "FenceYN", { untested: "Another one", untestedKinds: ["exception"] })] });
  const exception = /^2 rules have an exception/;
  pressOf(exception, /^Leave all out/);
  expect(lines(exception)).toEqual([expect.stringMatching(/^Declines when .+ Left out\./)]);
});

it("says that another text gives the action, when the rule needs no question", async () => {
  await open(listSpec("Risk A", "Refer A"), { "- Risk A": [unclear("Risk A", "VetYN")], "- Refer A": [refer("Refer A", "VetYN")] });
  expect(status()).toContain("No decision is open");
  expect(lines(/^1 referral with a remark/)[0]).toMatch(/Another text of this rule gives the action\. About this text:.*No action: Risk A/);
  expect(screen.queryByText(RULES_TEXT.remark)).toBeNull();
});

it("shows the sentence above the list in the group with no action, and in the group with a missing fact", async () => {
  const text = "## 1. Rules\n\nThe scheme is not intended for:\n\n- Risk A\n- Risk B\n- Risk C\n- Risk D\n";
  const lacks = (quote: string) => decline(quote, "VetYN", { anyOf: [], untested: `A fact: ${quote}`, untestedKinds: ["missing-fact"] });
  await open(text, { "- Risk A": [unclear("Risk A", "VetYN")], "- Risk B": [unclear("Risk B", "FenceYN")], "- Risk C": [lacks("Risk C")], "- Risk D": [lacks("Risk D")] });
  const all = screen.getAllByRole("listitem").filter((one) => one.dataset.member !== undefined).map(({ textContent }) => textContent);
  // The two rules with no action are also in the group about the authority level.
  expect(all).toHaveLength(6);
  for (const line of all) expect(line).toContain("Above the list: “The scheme is not intended for:”");
});

const VET_CLAUSE = "Add the Visiting vet clause when there is no alarm";
const NO_WORDING: [string, Replies] = [listSpec(VET_CLAUSE), { [`- ${VET_CLAUSE}`]: [adds(VET_CLAUSE, "Visiting vet clause")] }];
const CLAUSE = /^Adds endorsement (Visiting vet clause|VET-1) when/;
const type = (label: RegExp, value: string) => fireEvent.change(row(CLAUSE).getByLabelText(label), { target: { value } });

it("lets the person paste the wording of an endorsement at its rule, and the rule is then ready", async () => {
  await open(...NO_WORDING);
  expect(row(CLAUSE).getByText(RULES_TEXT.noWording)).toBeTruthy();
  pressIn(CLAUSE, RULES_TEXT.typeWording);
  // Assist writes no wording. The name of the text is a start for the identifier and the title.
  expect(row(CLAUSE).getByLabelText<HTMLTextAreaElement>(/^Wording/).value).toBe("");
  expect(row(CLAUSE).getByLabelText<HTMLInputElement>(/^Title/).value).toBe("Visiting vet clause");
  pressIn(CLAUSE, RULES_TEXT.saveWording);
  expect(row(CLAUSE).getByRole("alert").textContent).toMatch(/no wording/i);
  expect(document.activeElement).toBe(row(CLAUSE).getByLabelText(/^Wording/));
  type(/^Identifier/, "VET-1");
  type(/^Wording/, "The vet must visit each month.");
  pressIn(CLAUSE, RULES_TEXT.saveWording);
  expect(status()).toContain("No decision is open");
  expect(row(CLAUSE).queryByText(RULES_TEXT.noWording)).toBeNull();
});

it("puts an endorsement with no wording in the list to add by hand, with the answers that need it", async () => {
  await open(...NO_WORDING);
  pressIn(CLAUSE, RULES_TEXT.leaveOut);
  const line = screen.getAllByRole("listitem").map(({ textContent }) => textContent).find((text) => text?.startsWith("Endorsement Visiting vet clause"));
  expect(line).toContain("The import does not create it, because it has no wording.");
  expect(line).toContain("when the answer to “The AlarmYN” is No");
});

const NOISE = "Add the Night noise clause when there is no fence";
const VET_TOO = "Add the visiting vet clause when there is no licence";
const adding = (...quotes: string[]): [string, Replies] => {
  const all: Replies = { [`- ${VET_CLAUSE}`]: [adds(VET_CLAUSE, "Visiting vet clause")], [`- ${NOISE}`]: [adds(NOISE, "Night noise clause", { anyOf: [[test("FenceYN", "is", "No")]] })], [`- ${VET_TOO}`]: [adds(VET_TOO, "visiting vet clause", { anyOf: [[test("LicenceYN", "is", "No")]] })] };
  return [listSpec(...quotes), Object.fromEntries(quotes.map((quote) => [`- ${quote}`, all[`- ${quote}`]!]))];
};
const NO_WORDINGS = /^2 rules add endorsements that have no wording/;
const VET_RULE = /^Adds endorsement (Visiting vet clause|VET-1) when.*Alarm/;
const VET_TOO_RULE = /^Adds endorsement (visiting vet clause|VET-1) when.*Licence/i;
const NOISE_RULE = /^Adds endorsement Night noise clause when/;
const typeIn = (name: RegExp, value: string) => {
  pressIn(name, RULES_TEXT.typeWording);
  fireEvent.change(row(name).getByLabelText(/^Wording/), { target: { value } });
};
const textIn = (name: RegExp) => row(name).getByLabelText<HTMLTextAreaElement>(/^Wording/).value;

it("keeps a wording that the person did not use, when the person closes the group, searches, or filters", async () => {
  const { activity } = await open(...adding(VET_CLAUSE, NOISE));
  expect(activity.mock.lastCall![0]).not.toHaveProperty("drafts");
  pressOf(NO_WORDINGS, /^Decide each rule/);
  typeIn(VET_RULE, "The vet must visit.");
  expect(activity.mock.lastCall![0]).toMatchObject({ drafts: 1 });
  pressOf(NO_WORDINGS, /^Close the single rules/);
  expect(screen.queryByRole("group", { name: VET_RULE })).toBeNull();
  expect(activity.mock.lastCall![0]).toMatchObject({ drafts: 1 });
  pressOf(NO_WORDINGS, /^Decide each rule/);
  expect(row(VET_RULE).getByText(RULES_TEXT.typed.notUsed)).toBeTruthy();
  expect(textIn(VET_RULE)).toBe("The vet must visit.");
  const search = screen.getByRole("searchbox", { name: RULES_TEXT.searchLabel });
  fireEvent.change(search, { target: { value: "no such words" } });
  fireEvent.change(search, { target: { value: "" } });
  expect(textIn(VET_RULE)).toBe("The vet must visit.");
});

it("keeps the wording of one endorsement when the person uses that of another one", async () => {
  const { activity } = await open(...adding(VET_CLAUSE, NOISE));
  pressOf(NO_WORDINGS, /^Decide each rule/);
  typeIn(VET_RULE, "The vet must visit.");
  typeIn(NOISE_RULE, "No noise at night.");
  expect(activity.mock.lastCall![0]).toMatchObject({ drafts: 2 });
  pressIn(NOISE_RULE, RULES_TEXT.saveWording);
  expect(activity.mock.lastCall![0]).toMatchObject({ drafts: 1 });
  expect(textIn(VET_RULE)).toBe("The vet must visit.");
});

it("shows one wording at each rule of the same endorsement, so that no rule has other words", async () => {
  const { activity } = await open(...adding(VET_CLAUSE, VET_TOO));
  pressOf(NO_WORDINGS, /^Decide each rule/);
  typeIn(VET_RULE, "The vet must visit.");
  expect(textIn(VET_TOO_RULE)).toBe("The vet must visit.");
  expect(activity.mock.lastCall![0]).toMatchObject({ drafts: 1 });
  pressIn(VET_TOO_RULE, RULES_TEXT.typeWording);
  pressIn(VET_TOO_RULE, RULES_TEXT.saveWording);
  expect(status()).toContain("No decision is open");
  expect(activity.mock.lastCall![0]).not.toHaveProperty("drafts");
});

it("does not count a form that has only the first words of Assist", async () => {
  const { activity } = await open(...NO_WORDING);
  pressIn(CLAUSE, RULES_TEXT.typeWording);
  type(/^Wording/, "The vet");
  type(/^Wording/, "");
  expect(activity.mock.lastCall![0]).not.toHaveProperty("drafts");
});

it("asks before it removes a wording", async () => {
  await open(...NO_WORDING);
  pressIn(CLAUSE, RULES_TEXT.typeWording);
  type(/^Wording/, "The vet must visit each month.");
  pressIn(CLAUSE, RULES_TEXT.saveWording);
  for (const list of screen.queryAllByRole("button", { name: /^Open the list/ })) fireEvent.click(list);
  const remove = () => fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${RULES_TEXT.removeWording}`) }));
  remove();
  expect(screen.getByRole("alertdialog").textContent).toContain("You have a wording that you gave. Remove it?");
  fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
  expect(status()).toContain("No decision is open");
  remove();
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove it" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(status()).toContain("1 decision is open");
});

describe("a decline for a client who wants a cover", () => {
  const set = { ...FULL, questionPages: FULL.questionPages.map((page) => ({ ...page, questions: page.questions.map((question) => (question.formName === "VetYN" ? { ...question, text: "Vet fees cover required?" } : question)) })) };
  const stops = (text: string, name: string) => decline(text, name, { anyOf: [[test("VetYN", "is", "Yes"), test(name, "is", "No")]] });
  const TITLE = /^2 declines apply only when the client wants a cover\. Do they stop the cover, or the whole case\?/;

  it("asks if the texts stop the cover or the case, and says which rules a referral makes weaker", async () => {
    const texts = ["Vet fees are excluded with no fence", "No vet fees with no alarm"];
    await open(listSpec(...texts), { [`- ${texts[0]}`]: [stops(texts[0]!, "FenceYN")], [`- ${texts[1]}`]: [stops(texts[1]!, "AlarmYN")] }, { set });
    expect(lines(TITLE).every((line) => line!.startsWith("Declines when"))).toBe(true);
    expect(group(TITLE).queryByText(/weaker\. Each such case/)).toBeNull();
    pressOf(TITLE, /^Refer all, and decline none of them/);
    expect(group(TITLE).getByText("Your answer: refer 2.")).toBeTruthy();
    expect(group(TITLE).getByText(GROUP_TEXT.weaker(2, 0))).toBeTruthy();
    expect(lines(TITLE).map((line) => line!.startsWith("Refers when"))).toEqual([true, true]);
  });

  it("also counts a decline that joined a referral of another text", async () => {
    const texts = ["Vet fees are excluded with no fence", "No vet fees with no alarm", "Vet fees with no fence go to the head office"];
    const same = refer(texts[2]!, "VetYN", { anyOf: [[test("VetYN", "is", "Yes"), test("FenceYN", "is", "No")]], authorityLevel: 3 });
    await open(listSpec(...texts), { [`- ${texts[0]}`]: [stops(texts[0]!, "FenceYN")], [`- ${texts[1]}`]: [stops(texts[1]!, "AlarmYN")], [`- ${texts[2]}`]: [same] }, { set });
    pressOf(TITLE, /^Refer all, and decline none of them/);
    expect(screen.getByText(GROUP_TEXT.weaker(2, 1))).toBeTruthy();
  });

  it("says it also when each such decline joined a referral, so that no group is there", async () => {
    const texts = ["Vet fees are excluded with no fence", "Vet fees with no fence go to the head office"];
    const same = refer(texts[1]!, "VetYN", { anyOf: [[test("VetYN", "is", "Yes"), test("FenceYN", "is", "No")]], authorityLevel: 3 });
    await open(listSpec(...texts), { [`- ${texts[0]}`]: [stops(texts[0]!, "FenceYN")], [`- ${texts[1]}`]: [same] }, { set });
    pressIn(/^Declines when .*The FenceYN/, "Refer it");
    expect(screen.getByText(GROUP_TEXT.weaker(1, 1))).toBeTruthy();
  });

  it("asks the same at a single rule, and marks the weaker rule", async () => {
    const text = "Vet fees are excluded with no fence";
    await open(listSpec(text), { [`- ${text}`]: [stops(text, "FenceYN")] }, { set });
    expect(row(/^Declines when .*The FenceYN/).getByText(RULES_TEXT.oneCover)).toBeTruthy();
    expect(row(/^Declines when .*The FenceYN/).queryByRole("button", { name: /^Accept/ })).toBeNull();
    pressIn(/^Declines when .*The FenceYN/, "Refer it");
    expect(row(/^Refers when .*The FenceYN/).getByText(RULES_TEXT.choseOneCover.refer)).toBeTruthy();
    pressIn(/^Refers when .*The FenceYN/, "Decline it");
    expect(row(/^Declines when .*The FenceYN/).getByText(RULES_TEXT.choseOneCover.decline)).toBeTruthy();
  });

  it("asks about the missing fact too, when the rule is too wide", async () => {
    const text = "Vet fees are excluded near water";
    await open(listSpec(text), { [`- ${text}`]: [decline(text, "VetYN", { untested: "The site is near water.", untestedKinds: ["missing-fact"] })] }, { set });
    const rule = row(/^Declines when .*Vet fees cover required/);
    expect(rule.getByText(RULES_TEXT.tooWide.decline)).toBeTruthy();
    expect(rule.getByText(RULES_TEXT.oneCover)).toBeTruthy();
    expect(rule.getByRole("button", { name: /^Decline it/ })).toBeTruthy();
  });
});

it("asks if two texts are one rule when their reasons name different levels", async () => {
  await open(listSpec("Risk A", "Risk B"), { "- Risk A": [refer("Risk A", "VetYN", { reason: "For level 3", authorityLevel: null })], "- Risk B": [refer("Risk B", "VetYN", { reason: "For level 5", authorityLevel: null })] });
  const rule = row(/^Refers when .*The VetYN/);
  expect(rule.getByText(RULES_TEXT.why.reasons)).toBeTruthy();
  expect(rule.getByRole("button", { name: new RegExp(`^${RULES_TEXT.divide}`) })).toBeTruthy();
  pressIn(/^Refers when .*The VetYN/, RULES_TEXT.acceptReasons);
  expect(screen.queryByText(RULES_TEXT.why.reasons)).toBeNull();
});

it("says when the reason of a rule has no room for the reason of another text", async () => {
  const [one, two] = ["a".repeat(120), "b".repeat(120)];
  await open(listSpec("Risk A", "Risk B"), { "- Risk A": [refer("Risk A", "VetYN", { reason: one, authorityLevel: null })], "- Risk B": [refer("Risk B", "VetYN", { reason: two, authorityLevel: null })] });
  expect(screen.getByText(RULES_TEXT.noRoom(two))).toBeTruthy();
});

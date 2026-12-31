// @vitest-environment jsdom
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { test } from "../../../test/rule-result";
import { decline, listSpec, refer } from "../../../test/rules-review";
import { RULES_TEXT } from "./rules-review-text";
import { FULL, open, row, status, without } from "../../../test/rules-review-view";

// The question that a person writes for the rules that need a fact (slice 18). Synthetic values only.

configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
afterEach(cleanup);

const lacking = (make: typeof refer, quote: string) => make(quote, "VetYN", { anyOf: [], untested: `No question gives the port of ${quote}`, untestedKinds: ["missing-fact"] });
const TEXTS = ["Decline a boat outside the home waters", "Refer a boat outside the north ports", "Decline a boat with a red sail"];
const [WATERS, PORTS] = [TEXTS[0]!, TEXTS[1]!];
const first = { [`- ${TEXTS[0]}`]: [lacking(decline, TEXTS[0]!)], [`- ${TEXTS[1]}`]: [lacking(refer, TEXTS[1]!)], [`- ${TEXTS[2]}`]: [lacking(decline, TEXTS[2]!)] };
const again = { ...first, [`- ${WATERS}`]: [decline(WATERS, "VetYN")], [`- ${PORTS}`]: [refer(PORTS, "VetYN", { anyOf: [[test("VetYN", "is", "No")]] })] };
const FACT = /^\d rules need a fact that no question asks for\. Do you add a question\?/;
const group = () => within(screen.getByRole("group", { name: FACT }));
const type = (name: RegExp, value: string) => fireEvent.change(group().getByLabelText(name), { target: { value } });
const start = () => open(listSpec(...TEXTS), first, { set: without("VetYN"), answer: (_body, call) => (call === 1 ? first : again) });
const openForm = () => {
  const button = group().getByRole("button", { name: /^Add one question for these rules/ });
  button.focus();
  fireEvent.click(button);
};

it("offers a question as the first answer for the declines that need a fact", async () => {
  await start();
  expect(group().getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Add one question for these rules", "Leave all out", "Decide each rule"]);
});

it("adds one question for the rules that the person selects, and reads their texts again", async () => {
  const { bodies, written } = await start();
  openForm();
  const send = () => group().getByRole<HTMLButtonElement>("button", { name: /^Add the question/ });
  expect(send().disabled).toBe(true);
  type(/^Question/, "In which waters is the boat?");
  type(/^Answer$/, "DropDown");
  type(/^Answers to choose/, "Home\nNorth\nOther");
  type(/^Place/, "table:Kennels");
  expect(send().disabled).toBe(true);
  for (const name of [WATERS, PORTS]) fireEvent.click(group().getByRole("checkbox", { name: new RegExp(name) }));
  expect(send().textContent).toBe("Add the question and read 2 texts again");
  fireEvent.click(send());
  expect(written).toHaveLength(1);
  expect(written[0]).toMatchObject({ question: "In which waters is the boat?", controlType: "DropDown", options: ["Home", "North", "Other"], table: "Kennels", page: null, places: [{}, {}] });
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(bodies[1]!.units.map(({ text }) => text)).toEqual([`- ${WATERS}`, `- ${PORTS}`]);
  await waitFor(() => expect(screen.getByRole("group", { name: /^1 rule needs a fact/ })).toBeTruthy());
  expect(status()).not.toBe("");
});

it("asks Assist one time for the missing questions after the reading, with the declines first, and offers the question that it gives", async () => {
  const seen: unknown[] = [];
  const { bodies } = await open(listSpec(...TEXTS), first, { set: without("VetYN"), answer: (_body, call) => (call === 1 ? first : again), onFacts: (facts) => void seen.push(facts), gives: [WATERS, PORTS] });
  await waitFor(() => expect(screen.getByRole("group", { name: "Do you add the question “Does a vet visit?” for 2 rules?" })).toBeTruthy());
  expect(seen).toMatchObject([[{ text: `- ${WATERS}`, fact: `No question gives the port of ${WATERS}` }, { text: `- ${TEXTS[2]}` }, { text: `- ${PORTS}` }]]);
  const box = within(screen.getByRole("group", { name: /^Do you add the question/ }));
  const [add] = box.getAllByRole("button");
  expect(add!.textContent).toBe("Add the question and read 2 texts again");
  fireEvent.click(add!);
  await waitFor(() => expect(bodies).toHaveLength(2));
  await waitFor(() => expect(screen.queryByRole("group", { name: /^Do you add the question/ })).toBeNull());
  expect(seen).toHaveLength(1);
});

it("keeps the typed words when the form closes, and says why a question cannot be in the build", async () => {
  const { bodies } = await start();
  openForm();
  type(/^Question/, "The FenceYN");
  type(/^Answer$/, "YesNo");
  type(/^Place/, `page:${FULL.questionPages[0]!.questionPageId}`);
  fireEvent.click(group().getByRole("checkbox", { name: new RegExp(WATERS) }));
  openForm();
  expect(group().queryByLabelText(/^Question/)).toBeNull();
  openForm();
  expect(group().getByLabelText<HTMLInputElement>(/^Question/).value).toBe("The FenceYN");
  fireEvent.click(group().getByRole("button", { name: /^Add the question and read 1 text again/ }));
  // The question is in the build, so the box offers it first. The message comes only when the person still adds the copy.
  expect(group().queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add this question too" }));
  expect(group().getByRole("alert").textContent).toBe("The build already asks “The FenceYN” at this place.");
  expect(group().getByLabelText<HTMLInputElement>(/^Question/).value).toBe("The FenceYN");
  expect(bodies).toHaveLength(1);
});

it.each([["a group", TEXTS], ["one rule", [WATERS]]])("says at %s that the call for the questions did not end, and asks again", async (_name, texts) => {
  const seen: unknown[] = [];
  await open(listSpec(...texts), first, { set: without("VetYN"), failsFacts: 1, onFacts: (facts) => void seen.push(facts) });
  const box = () => within(screen.getByRole("group", { name: /^\d rules? needs? a fact that no question asks for/ }));
  expect(box().getByText(/^The call for the missing questions did not end\./)).toBeTruthy();
  expect(box().queryByText(/no suggested question/)).toBeNull();
  expect(seen).toHaveLength(1);
  const again = box().getByRole("button", { name: /^Ask Assist again for the questions/ });
  again.focus();
  fireEvent.click(again);
  expect(seen).toEqual([seen[0], seen[0]]);
  expect(box().getByText(/no suggested question/)).toBeTruthy();
  expect(status()).toContain("Assist asks again for the questions.");
  expect(document.activeElement).not.toBe(document.body);
});

it("counts the question that the person typed until it is in the build", async () => {
  const { activity } = await start();
  const now = () => activity.mock.lastCall![0];
  openForm();
  type(/^Place/, "table:Kennels");
  expect(now()).not.toHaveProperty("questions");
  type(/^Answers to choose/, "Home");
  expect(now()).toMatchObject({ questions: 1 });
  type(/^Answers to choose/, "");
  expect(now()).not.toHaveProperty("questions");
  type(/^Question/, "In which waters is the boat?");
  expect(now()).toMatchObject({ questions: 1 });
  openForm();
  expect(now()).toMatchObject({ questions: 1 });
  expect(group().getByText("You typed a question here and did not add it yet.")).toBeTruthy();
  openForm();
  expect(group().queryByText("You typed a question here and did not add it yet.")).toBeNull();
  type(/^Answers to choose/, "Home\nOther");
  fireEvent.click(group().getByRole("checkbox", { name: new RegExp(WATERS) }));
  fireEvent.click(group().getByRole("button", { name: /^Add the question and read/ }));
  await waitFor(() => expect(now()).not.toHaveProperty("questions"));
});

it("offers the same form at one rule", async () => {
  const quote = "Decline a boat with a red sail at sea";
  const { activity } = await open(listSpec(quote), { [`- ${quote}`]: [decline(quote, "FenceYN", { untested: "The colour of the sail", untestedKinds: ["missing-fact"] })] });
  const item = () => row(/^Declines when the answer to “The FenceYN”/);
  fireEvent.click(item().getByRole("button", { name: /^Add a question/ }));
  fireEvent.change(item().getByLabelText(/^Question/), { target: { value: "What colour is the sail?" } });
  expect(activity.mock.lastCall![0]).toMatchObject({ questions: 1 });
  const search = screen.getByRole("searchbox", { name: RULES_TEXT.searchLabel });
  fireEvent.change(search, { target: { value: "no such words" } });
  expect(activity.mock.lastCall![0]).toMatchObject({ questions: 1 });
  fireEvent.change(search, { target: { value: "" } });
  if (item().queryByLabelText(/^Question/) === null) fireEvent.click(item().getByRole("button", { name: /^Add a question/ }));
  expect(item().getByLabelText<HTMLInputElement>(/^Question/).value).toBe("What colour is the sail?");
  expect(item().queryByRole("checkbox")).toBeNull();
  expect(item().getByRole("button", { name: /^Add the question and read 1 text again/ })).toBeTruthy();
});

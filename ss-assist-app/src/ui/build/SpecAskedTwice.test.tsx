// @vitest-environment jsdom
import { StrictMode } from "react";
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs, noHandOver } from "../../../test/build-hand-over";
import { json } from "../../../test/fake-fetch";
import { importWithNoRules } from "../../../test/no-rules";
import { given, replyFor } from "../../../test/rule-match";
import { test } from "../../../test/rule-result";
import { addQuestion, REPLIES, sectionReply, SPEC, specAct } from "../../../test/spec-build";
import type { TwiceGroup } from "../../domain/build/spec-asked-twice";
import type { RulesInput } from "../../domain/build/rules/match-reply";
import { BuildPanel } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { RULES_TEXT } from "./rules-review-text";
import { ASKED_TWICE_TEXT, SpecAskedTwice } from "./SpecAskedTwice";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { CORRECTION_TEXT } from "./SpecCorrection";

// The questions that two sections built, in the build panel (slice 11). Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(cleanup);

const TEXT = "Does the site keep any geese?";
const twice = (title: string) => {
  const reply = REPLIES[title]!;
  const fields = { text: TEXT, controlType: "YesNo" };
  return title.startsWith("1.") ? { ...reply, operations: [...reply.operations, addQuestion("Page1", "GeeseYN", fields)] } : title.startsWith("2.") ? { ...reply, operations: [...reply.operations, addQuestion("PagePremises", "HasGeeseYN", fields)] } : reply;
};
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const list = () => within(screen.getByRole("region", { name: ASKED_TWICE_TEXT.title }));

// The same parts with no heading. The call that finds them also gives the later sentence, which is the only text that asks for the geese.
const FILLER = "It also says why the fact is needed. ".repeat(30).trim();
const LATER = "Ask if the site keeps any geese.";
const PARTS = [["Say who proposes.", "1. Proposer"], ["Ask each property: its address.", "2. Premises"], ["The heating is a type.", "3. Heating"], ["I forgot a thing.", "4. Notes for the team"]] as const;
const PLAIN = PARTS.map(([start, title]) => `${start} ${title.startsWith("4.") ? `${LATER} ` : ""}${FILLER}\n\n`).join("");
const divide = () => json(200, { starts: PARTS.map(([quote, title]) => ({ quote, title, asks: true })), general: [], changes: [LATER], model: "synth-model", durationMs: 1, issues: [] });

async function build(sectionOf: (title: string) => object = twice, text = SPEC) {
  const quote = "Refer a property over 100 years old";
  const api = specAct({
    divide,
    section: (body) => sectionReply(sectionOf(body.section.title)),
    rules: (body) => json(200, { reply: replyFor((body as unknown as RulesInput).units, { "Ask each property": [given(quote, { anyOf: [[test("GeeseYN", "is", "Yes")]], reason: quote, authorityLevel: 5 })] }), model: "synth-model", durationMs: 1, issues: [] }),
  });
  render(<StrictMode><BuildPanel handOver={noHandOver()} jobs={buildJobs(api.fetch)} onSessionEnded={vi.fn()} onActivity={vi.fn()} /></StrictMode>);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
  await waitFor(() => expect(screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent).toContain(SPEC_BUILD_TEXT.done));
  await waitFor(() => expect(button(RULES_TEXT.start).disabled).toBe(false));
  return api;
}

it("asks with the later sentence, keeps both until the answer, and does not list the pair again", async () => {
  const api = await build(twice, PLAIN);
  expect(list().getByText(/These two questions have the same words\. Do they ask for the same thing\?/)).toBeTruthy();
  expect(list().getByText(ASKED_TWICE_TEXT.later(["1. Proposer", "2. Premises"], LATER))).toBeTruthy();
  expect(list().getAllByRole("button").map(({ textContent }) => textContent)).toEqual(['Keep the one on page "Client Details"', 'Keep the one on page "Premises"', ASKED_TWICE_TEXT.keepBoth]);
  expect(screen.queryByRole("list", { name: CORRECTION_TEXT.unsure })?.textContent ?? "").not.toContain(TEXT);
  fireEvent.click(button(RULES_TEXT.start));
  await waitFor(() => expect(api.bodies("build-rules")).toHaveLength(1));
  const sent = JSON.stringify(api.bodies("build-rules")[0]);
  expect([sent.includes('"GeeseYN"'), sent.includes('"HasGeeseYN"')]).toEqual([true, true]);
});

it("changes the question at once before the reading, and asks first after it", async () => {
  await build();
  expect(list().getByText(/These two questions have the same words\. Do they ask for the same thing\?/)).toBeTruthy();
  expect(list().getByText(/Section "1\. Proposer": Assist found no words/)).toBeTruthy();
  fireEvent.click(button('Keep the one on page "Premises"'));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(list().getByText(/You kept the one on page "Premises"/)).toBeTruthy();
  fireEvent.click(button('Keep the one on page "Client Details"'));
  fireEvent.click(button(RULES_TEXT.start));
  await waitFor(() => expect(screen.queryByRole("button", { name: RULES_TEXT.stop })).toBeNull());
  await screen.findByRole("group", { name: RULES_TEXT.counts });
  const rules = () => screen.getByRole("status", { name: RULES_TEXT.statusLabel }).textContent;
  const before = rules();
  fireEvent.click(button(ASKED_TWICE_TEXT.keepBoth));
  expect(screen.getByRole("alertdialog").textContent).toMatch(/Assist read the rules with the other question/);
  fireEvent.click(button("Stay here"));
  expect(list().getByText(/You kept the one on page "Client Details"/)).toBeTruthy();
  fireEvent.click(button('Keep the one on page "Premises"'));
  fireEvent.click(button("Yes, change the question"));
  expect(list().getByText(/You kept the one on page "Premises"/)).toBeTruthy();
  // The rule names the question that went, and the person can read it again.
  await screen.findByRole("heading", { name: new RegExp(RULES_TEXT.groups.broken) });
  expect(screen.getAllByRole("button", { name: new RegExp(RULES_TEXT.readAgain) }).length).toBeGreaterThan(0);
  fireEvent.click(button('Keep the one on page "Client Details"'));
  fireEvent.click(button("Yes, change the question"));
  await waitFor(() => expect(rules()).toBe(before));
});

it("asks when the conditions differ, counts it as a decision, and does not block the import", async () => {
  await build((title) => {
    const reply = twice(title);
    if (!title.startsWith("2.")) return reply;
    const yard = addQuestion("PagePremises", "HasYardYN", { text: "Is there a yard?", controlType: "YesNo" });
    return { ...reply, operations: [...reply.operations, yard], conditions: [{ show: ["HasGeeseYN"], question: "HasYardYN", test: "is", answers: ["Yes"] }] };
  });
  expect(list().getByText(/Do they ask for the same thing\?/)).toBeTruthy();
  expect(list().getByText(/The one on page "Client Details": .* always shows\./)).toBeTruthy();
  expect(list().getByText(/The one on page "Premises": .* shows when "Is there a yard\?" is Yes\./)).toBeTruthy();
  const decide = () => screen.queryByRole("button", { name: CORRECTION_TEXT.toDecide(1) });
  expect(decide()).not.toBeNull();
  importWithNoRules();
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
  fireEvent.click(button(ASKED_TWICE_TEXT.keepBoth));
  expect(decide()).toBeNull();
});

it("asks again after Run again when the question that stays has a new condition", async () => {
  const yard = addQuestion("PagePremises", "HasYardYN", { text: "Is there a yard?", controlType: "YesNo" });
  const fence = (controlType: string) => addQuestion("PagePremises", "FenceKind", { text: "Which fence?", controlType });
  let runs = 0;
  await build((title) => {
    const reply = twice(title);
    if (!title.startsWith("2.")) return reply;
    runs += 1;
    const operations = [...reply.operations, yard, fence(runs === 1 ? "NoSuchType" : "Text")];
    return runs === 1 ? { ...reply, operations } : { ...reply, operations, conditions: [{ show: ["HasGeeseYN"], question: "HasYardYN", test: "is", answers: ["Yes"] }] };
  });
  fireEvent.click(button('Keep the one on page "Premises"'));
  expect(list().getByText(/You kept the one on page "Premises"/)).toBeTruthy();
  fireEvent.click(button(/Run again: 2/));
  await waitFor(() => expect(runs).toBe(2));
  expect(await screen.findByText(/Do they ask for the same thing\?/)).toBeTruthy();
  expect(list().getByText(/The one on page "Premises": .* shows when "Is there a yard\?" is Yes\./)).toBeTruthy();
});

it("keeps both for each open pair with one button, and changes no choice of the person", () => {
  const side = (sectionId: string, page: string) => ({ sectionId, page, canKeep: true, waits: [] });
  const group = (id: string, state: TwiceGroup["state"], kept: string | null = null): TwiceGroup => ({ id, state, kept, differs: false, sides: [side("a", "Barn"), side("b", "Yard")], questions: [{ text: `Text ${id}`, later: null, copies: [{ sectionId: "a", name: id, text: `Text ${id}`, shows: null, words: null }] }] });
  const onKeep = vi.fn();
  const show = (...groups: TwiceGroup[]) => <SpecAskedTwice groups={groups} sections={[]} off={false} isRead={{ rules: true, rates: true }} onKeep={onKeep} />;
  const { rerender } = render(show(group("1", "open"), group("2", "kept", "a"), group("3", "open")));
  fireEvent.click(button(ASKED_TWICE_TEXT.keepAll));
  // Nothing goes, so there is no question after the reading.
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(onKeep.mock.calls).toEqual([["1", { keep: "both" }], ["3", { keep: "both" }]]);
  rerender(show(group("1", "both"), group("2", "kept", "a"), group("3", "both")));
  expect(document.activeElement?.textContent).toBe(ASKED_TWICE_TEXT.title);
  expect(screen.queryByRole("button", { name: /for all/ })).toBeNull();
  fireEvent.click(screen.getAllByRole("button", { name: 'Keep the one on page "Yard"' })[0]!);
  fireEvent.click(button("Yes, change the question"));
  expect(onKeep).toHaveBeenLastCalledWith("1", { keep: "b" });
});

it("shows the two texts when the words are not the same", () => {
  const side = (sectionId: string, page: string) => ({ sectionId, page, canKeep: true, waits: [] });
  const copy = (sectionId: string, text: string) => ({ sectionId, name: text, text, shows: null, words: null });
  render(<SpecAskedTwice groups={[{ id: "1", state: "open", kept: null, differs: false, sides: [side("a", "Barn"), side("b", "Yard")], questions: [{ text: "Any hay?", later: null, copies: [copy("a", "Any hay?"), copy("b", "Is there hay?")] }] }]} sections={[]} off={false} isRead={{ rules: false, rates: false }} onKeep={vi.fn()} />);
  expect(list().getByText(/"Any hay\?", "Is there hay\?"\. These two questions have nearly the same words\. Do they ask for the same thing\?/)).toBeTruthy();
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { DecisionQuestion, GroupQuestion } from "../../domain/build/rules/decision-questions";
import { DECISION_QUESTIONS_TEXT, DecisionQuestions } from "./DecisionQuestions";

afterEach(cleanup);
const one = (name: string, more: Partial<DecisionQuestion> = {}): DecisionQuestion => ({ id: `question:${name}`, name, text: name, table: null, uses: ["decline"], empty: ["rule"], state: "optional", ...more });
const choice = (name: string, more: Partial<GroupQuestion> = {}): GroupQuestion => ({ ...one(name), blank: [`No rule for ${name}.`], ...more });

it("asks for a choice for each question that Assist does not force, and offers the condition first", () => {
  const onChoose = vi.fn();
  const questions = [choice("Guard", { when: '"Level" is Expert', onlyFor: "For a yard with a night watch" }), choice("Hay", { why: "specification", choice: "optional" })];
  render(<DecisionQuestions lines={[]} group={{ toMake: 1, questions }} onChoose={onChoose} />);
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.groupNote(1))).toBeTruthy();
  const guard = within(screen.getByRole("group", { name: "Guard" }));
  expect(guard.getByText(DECISION_QUESTIONS_TEXT.onlyFor("For a yard with a night watch"))).toBeTruthy();
  expect(guard.getByText("No rule for Guard.")).toBeTruthy();
  const radios = guard.getAllByRole<HTMLInputElement>("radio");
  expect(radios.map(({ checked }) => checked)).toEqual([false, false, false]);
  fireEvent.click(guard.getByRole("radio", { name: DECISION_QUESTIONS_TEXT["when-it-matters"]('"Level" is Expert') }));
  const hay = within(screen.getByRole("group", { name: "Hay" }));
  expect(hay.getByText(DECISION_QUESTIONS_TEXT.isOptional)).toBeTruthy();
  expect(hay.getAllByRole<HTMLInputElement>("radio").map(({ checked }) => checked)).toEqual([false, true]);
  fireEvent.click(hay.getByRole("radio", { name: DECISION_QUESTIONS_TEXT.setRequired }));
  expect(onChoose.mock.calls).toEqual([["question:Guard", "when-it-matters"], ["question:Hay", "required"]]);
});

it("says that an answer shows that the client wants a cover", () => {
  render(<DecisionQuestions lines={[one("Limit", { isCoverChoice: true })]} onChoose={vi.fn()} />);
  expect(screen.getByText(/because an answer shows that the client wants the cover, but a decline uses it/)).toBeTruthy();
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GROUP_ID, type DecisionQuestion } from "../../domain/build/rules/decision-questions";
import { DECISION_QUESTIONS_TEXT, DecisionQuestions } from "./DecisionQuestions";

afterEach(cleanup);
const one = (name: string, more: Partial<DecisionQuestion> = {}): DecisionQuestion => ({ id: `question:${name}`, name, text: name, table: null, uses: ["decline"], empty: ["rule"], state: "optional", ...more });

it("asks one question for all the questions that Assist does not force", () => {
  const onChoose = vi.fn();
  const questions = [one("Guard", { onlyFor: "For a yard with a night watch" }), one("Hay", { why: "specification" })];
  render(<DecisionQuestions lines={[]} group={{ id: GROUP_ID, state: "optional", questions }} onChoose={onChoose} />);
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.onlyFor("For a yard with a night watch"))).toBeTruthy();
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.isOptional)).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: DECISION_QUESTIONS_TEXT.group }));
  expect(onChoose.mock.calls).toEqual([[GROUP_ID, "required"]]);
});

it("says that an answer shows that the client wants the cover", () => {
  render(<DecisionQuestions lines={[one("Limit", { isCoverChoice: true })]} onChoose={vi.fn()} />);
  expect(screen.getByText(/because an answer shows that the client wants the cover, but a decline uses it/)).toBeTruthy();
});

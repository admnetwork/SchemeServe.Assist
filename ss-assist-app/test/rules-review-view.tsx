import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useMemo, useState } from "react";
import { expect, vi } from "vitest";
import type { OppositeInput } from "../src/domain/build/rules/opposite-reply";
import type { RulesInput } from "../src/domain/build/rules/match-reply";
import { specSections } from "../src/domain/build/spec-sections";
import { writeQuestion, type MissingFact, type PlaceInSpec, type Suggestion, type WrittenQuestion } from "../src/domain/build/spec-suggest";
import type { QuestionSet } from "../src/domain/question-set/types";
import { RulesReview, type RulesActivity } from "../src/ui/build/RulesReview";
import { useRulesReview } from "../src/ui/build/useRulesReview";
import { RULES_TEXT } from "../src/ui/build/rules-review-text";
import { fakeFetch, json } from "./fake-fetch";
import { isOppositesCall, noOpposites, replyFor } from "./rule-match";
import { reviewSet, type Replies } from "./rules-review";

// The view of the review of the rules with a fake model, for its tests (slice 18 Tasks 8b and 8c). Synthetic values only.

export const FULL = reviewSet();
export const without = (name: string): QuestionSet => ({ ...FULL, questionPages: FULL.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== name) })) });
const placeIn = (text: string, words: string) => ({ quote: words, mark: { start: 0, end: words.length }, whole: { text: words, mark: { start: 0, end: words.length } }, sectionId: specSections(text).find((one) => one.text.includes(words))?.id ?? "", at: text.indexOf(words) });
// A suggested question for the rules with these words.
export function suggestionFor(text: string, [first = "", ...others]: readonly string[], more: Partial<Suggestion> = {}): Suggestion {
  return { ...placeIn(text, first), id: "vet", text: "Does a vet visit?", type: "YesNo", options: [], table: null, page: null, reason: "A rule needs it.", near: [], ...(others.length === 0 ? {} : { more: others.map((words) => placeIn(text, words)) }), ...more };
}
export const VET: Suggestion = { ...suggestionFor("", [""]), at: 0 };

export type Answer = (body: RulesInput, call: number) => Replies | Response | Promise<Replies | Response>;
export type Options = { answer?: Answer; opposites?: (body: OppositeInput) => Response | Promise<Response>; set?: QuestionSet; insurers?: { id: number; name: string }[]; suggestions?: Suggestion[]; isReady?: boolean; fits?: boolean; gives?: readonly string[]; failsFacts?: number; onFacts?: (facts: readonly MissingFact[]) => void; pictures?: { page: number; start: number; end: number }[] };

// The build has the question VetYN only after the person accepts the suggestion, when the set has no such question.
export async function open(text: string, replies: Replies = {}, { answer = () => replies, opposites = (body) => json(200, { reply: noOpposites(body) }), set = FULL, insurers = [], suggestions: known = [], gives, onFacts, failsFacts = 0, isReady = true, fits = true, pictures = [] }: Options = {}, start = true) {
  const bodies: RulesInput[] = [];
  const api = fakeFetch(async (_url, init) => {
    const body = JSON.parse(String(init.body)) as RulesInput;
    if (isOppositesCall(body)) return opposites(body as unknown as OppositeInput);
    bodies.push(body);
    const change = await answer(body, bodies.length);
    return change instanceof Response ? change : json(200, { reply: replyFor(body.units, change), model: "synth-model", durationMs: 1, issues: [] });
  });
  const activity = vi.fn<(now: RulesActivity | undefined) => void>();
  const calls = { send: api.fetch, onCall: vi.fn(), onSessionEnded: vi.fn(), onActivity: activity };
  const sections = specSections(text);
  const written: (WrittenQuestion & { places: readonly PlaceInSpec[] })[] = [];
  function Page({ given, isReady }: { given: QuestionSet; isReady: boolean }) {
    const [accepted, setAccepted] = useState<string[]>([]);
    const [suggestions, setSuggestions] = useState(known);
    // The first calls for the missing questions fail.
    const [asked, setAsked] = useState(0);
    const suggested = useMemo(
      () => ({ suggestions, accepted, added: fits ? accepted.map((id) => ({ id, name: "VetYN" })) : [], canAccept: true, factsFailed: asked > 0 && asked <= failsFacts, accept: (id: string) => setAccepted((old) => [...old, id]),
        suggestFor: (facts: readonly MissingFact[]) => {
          onFacts?.(facts);
          setAsked((old) => old + 1);
          if (gives !== undefined) setSuggestions([suggestionFor(text, gives)]);
          return true;
        },
        write: (question: WrittenQuestion, places: readonly PlaceInSpec[]) => {
          const result = writeQuestion(undefined, given, sections, question, places);
          if ("why" in result) return result;
          written.push({ ...question, places });
          setAccepted((old) => [...old, result.id]);
          return { id: result.id };
        } }),
      [accepted, given, suggestions, asked],
    );
    const now = fits && accepted.length > 0 ? FULL : given;
    const review = useRulesReview({ send: calls.send, onCall: calls.onCall, onSessionEnded: calls.onSessionEnded, sections, set: now, pictures, suggested });
    return <RulesReview review={review} sections={sections} set={now} suggested={suggested} insurers={insurers} isReady={isReady} calls={calls} />;
  }
  const view = render(<Page given={set} isReady={isReady} />);
  if (start) {
    press(RULES_TEXT.start);
    await waitFor(() => expect(screen.queryByRole("button", { name: RULES_TEXT.stop })).toBeNull());
    await waitFor(() => expect(status()).not.toBe(""));
  }
  return { bodies, activity, written, use: (next: QuestionSet) => view.rerender(<Page given={next} isReady={isReady} />), ready: (isOn: boolean) => view.rerender(<Page given={set} isReady={isOn} />) };
}

export const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
export const press = (name: string | RegExp) => {
  button(name).focus();
  fireEvent.click(button(name));
};
export const status = () => screen.getByRole("status", { name: RULES_TEXT.statusLabel }).textContent ?? "";
export const row = (name: string | RegExp) => within(screen.getByRole("group", { name }));
export const rows = (list: string | RegExp) => within(screen.getByRole("list", { name: list })).getAllByRole("group").filter((one) => one.dataset.rule !== undefined);
export const pressIn = (name: string | RegExp, action: string) => {
  const target = row(name).getByRole("button", { name: new RegExp(`^${action}`) });
  target.focus();
  fireEvent.click(target);
};
export const choose = (name: string | RegExp, value: string) => fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
// Opens the details of an item: the source, the reason on the case, and the points to check.
export const details = (name: string | RegExp) => fireEvent.click(row(name).getByRole("button", { name: new RegExp(`^${RULES_TEXT.details(false)}`) }));
export const sourceLines = (name: string | RegExp) => within(row(name).getByRole("list", { name: RULES_TEXT.sources })).getAllByRole("listitem").map(({ textContent }) => textContent);
export const facts = () => [...screen.getByRole("group", { name: RULES_TEXT.counts }).querySelectorAll("dd")].map(({ textContent }) => Number(textContent));
// Each count is 0 or more, and all of them give the last one, which is the total.
export const expectSum = () => {
  const numbers = facts();
  expect(Math.min(...numbers)).toBeGreaterThanOrEqual(0);
  expect(numbers.slice(0, -1).reduce((sum, one) => sum + one, 0)).toBe(numbers.at(-1));
};
export const count = (name: string) => within(screen.getByRole("group", { name: RULES_TEXT.counts })).getByText(name).nextElementSibling?.textContent;

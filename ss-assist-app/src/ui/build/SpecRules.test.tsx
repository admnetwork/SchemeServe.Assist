// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, renderHook, act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { isOppositesCall, noOpposites, replyFor } from "../../../test/rule-match";
import { listSpec, refer, reviewSet, type Replies } from "../../../test/rules-review";
import { checklistOf, kennel, q, rows } from "../../../test/spec-kennel";
import { isOpenChoice } from "../../domain/build/rules/decision-questions";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { RulesInput } from "../../domain/build/rules/match-reply";
import type { SpecResult } from "../../domain/build/spec-result";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import { specChecklist } from "../../domain/build/spec-checklist";
import { specSections } from "../../domain/build/spec-sections";
import { DECISION_QUESTIONS_TEXT } from "./DecisionQuestions";
import { RULES_TEXT } from "./rules-review-text";
import { SpecRules, useHandedOver, useRulesActivity, useSpecRules } from "./SpecRules";
import { TWICE_NONE } from "../../domain/build/spec-asked-twice";
import type { SpecBuildState } from "./useSpecBuild";

// What the rating gets from the rules in the last render.
const forRating = vi.hoisted(() => ({ rules: undefined as { required?: unknown } | undefined }));
vi.mock("./SpecRatings", async (load) => {
  const own = await load<typeof import("./SpecRatings")>();
  return { ...own, useSpecRatings: (options: Parameters<typeof own.useSpecRatings>[0]) => { forRating.rules = options.rules; return own.useSpecRatings(options); } };
});

// What the review of the rules gets from the build (slice 18 Task 8b). Synthetic values only.

// The page uses StrictMode (src/ui/main.tsx). It calls each updater two times, so one that is not pure fails here.
configure({ reactStrictMode: true });
afterEach(cleanup);

const spec = { sections: specSections(listSpec("Refer no vet")), build: { pages: [{ sections: [{ state: "built" }] }] }, corrections: { checklist: specChecklist([]), build: { set: newSchemeSet(), pages: [] } }, canGoOn: false, askedTwice: TWICE_NONE, accept: vi.fn() } as unknown as SpecBuildState;
const result = { build: { set: reviewSet() }, suggested: { added: [] } } as unknown as SpecResult;
const INSURERS = [{ sourceId: 5, name: "Synth Mutual" }, { sourceId: "x", name: "No number" }, { sourceId: 0, name: "Zero" }, { sourceId: 6, name: "" }];
const reference = { scheme: { insurers: INSURERS } } as unknown as LoadedReference;

type Props = Parameters<typeof useSpecRules>[0];
const Page = (props: Props) => <SpecRules rules={useSpecRules(props)} calls={props.calls} />;

const fakeModel = (replies: Replies) =>
  fakeFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as RulesInput;
    return json(200, { reply: isOppositesCall(body) ? noOpposites(body) : replyFor(body.units, replies), model: "synth-model", durationMs: 1, issues: [] });
  });

function show(props: Partial<Props> = {}) {
  const api = fakeModel({ "- Refer": [refer("Refer no vet", "VetYN", { authorityLevel: null })] });
  render(<Page spec={spec} result={result} reference={reference} off={false} calls={{ send: api.fetch, onSessionEnded: vi.fn() }} {...props} />);
  return screen.getByRole<HTMLButtonElement>("button", { name: RULES_TEXT.start });
}

it("offers the insurers of the reference scheme that have a number as their id", async () => {
  fireEvent.click(show());
  const select = await screen.findByRole("combobox", { name: new RegExp(`^${RULES_TEXT.insurerLabel}`) });
  expect(within(select).getAllByRole<HTMLOptionElement>("option").map(({ value, textContent }) => [value, textContent])).toEqual([["0", RULES_TEXT.anyInsurer], ["5", "Synth Mutual"], ["6", "6"]]);
});

it.each<[string, Partial<Props>]>([
  ["a call of the build runs", { off: true }],
  ["the build is not complete", { spec: { ...spec, canGoOn: true } }],
  ["the corrections did not start", { spec: { ...spec, corrections: undefined } }],
  ["no section is built", { spec: { ...spec, build: { pages: [{ sections: [{ state: "failed" }] }] } } as unknown as SpecBuildState }],
])("cannot start when %s", (_name, props) => {
  expect(show(props).disabled).toBe(true);
});

it.each([["a wording is not used", { drafts: 1 }], ["a question is not added", { questions: 1 }]])("keeps the review as work in progress after a download or an import, while %s", (_name, typed) => {
  const onActivity = vi.fn();
  const review = { accepted: { rules: [], endorsements: [], warnings: [] } };
  const given = { download: vi.fn(), onImport: vi.fn(), schemeOf: vi.fn() } as unknown as Parameters<typeof useRulesActivity>[2];
  const calls = { send: vi.fn(), onSessionEnded: vi.fn(), onActivity };
  const { result: hook } = renderHook(() => useRulesActivity(review, false, given, calls));
  act(() => hook.current.calls.onActivity!({ running: false, decisions: 1, ...typed }));
  act(() => hook.current.actions.onImport({ manifest: { bundleId: "b-1" } } as never));
  act(() => hook.current.actions.download!("a.zip" as never, "" as never));
  expect(onActivity.mock.lastCall![0]).toEqual({ running: false, decisions: 1, ...typed });
  act(() => hook.current.calls.onActivity!({ running: false, decisions: 1 }));
  expect(onActivity.mock.lastCall![0]).toEqual({ running: false });
});

// Slice 18: a suggested question that a referral uses becomes required, and the person can make it optional.
it("shows why a suggested question is required, and the choice of the person stays when the rule goes and comes back", async () => {
  const vet = { id: "s-vet", sectionId: "s1", quote: "Refer no vet", text: "Is there a vet?", name: "VetYN", table: null, page: null };
  const full = reviewSet();
  const set = { ...full, questionPages: full.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, required: false })) })) };
  const withVet = { build: { set, lookups: [] }, suggested: { added: [vet], notAdded: [] } } as unknown as SpecResult;
  let isRequired: boolean | undefined;
  const Whole = (props: Props) => {
    const rules = useSpecRules(props);
    const { build } = useHandedOver(props.result, set, rules, props.calls);
    isRequired = build!.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "VetYN")!.required;
    return <SpecRules rules={rules} calls={props.calls} />;
  };
  const api = fakeModel({ "- Refer": [refer("Refer no vet", "VetYN")] });
  render(<Whole spec={spec} result={withVet} reference={reference} off={false} calls={{ send: api.fetch, onSessionEnded: vi.fn() }} />);
  const box = () => screen.queryByRole<HTMLInputElement>("checkbox", { name: /Is there a vet\?/ });
  expect([box(), isRequired]).toEqual([null, false]);
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(box()?.checked).toBe(true));
  expect(isRequired).toBe(true);
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.required({ uses: ["refer"], empty: ["rule"] }))).toBeTruthy();
  fireEvent.click(box()!);
  expect([box()!.checked, isRequired]).toEqual([false, false]);
  // The rating uses the same choices for its referral of an empty sum.
  expect(forRating.rules?.required).toEqual({ optional: [], choices: [["s-vet", { optional: [expect.stringMatching(/^\["refer"/)] }]], added: [vet] });
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.optional({ uses: ["refer"], empty: ["rule"] }))).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Open/ }));
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${RULES_TEXT.leaveOut}`) }));
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.optional({ uses: [], empty: [] }))).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${RULES_TEXT.setBack}`) }));
  await waitFor(() => expect(box()?.checked).toBe(false));
  fireEvent.click(box()!);
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${RULES_TEXT.leaveOut}`) }));
  expect([box()!.checked, isRequired]).toEqual([true, true]);
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.required({ uses: [], empty: [] }))).toBeTruthy();
  // The row and its focus stay after the person clears it with no rule, so the person can undo it.
  const kept = box()!;
  kept.focus();
  fireEvent.click(kept);
  expect([box() === kept, document.activeElement === kept, kept.checked, isRequired]).toEqual([true, true, false, false]);
});

// Slice 18: a question of the pages that the specification makes optional, and that a referral reads.
it("blocks the import until the person chooses for a question that not each client must answer", async () => {
  const full = reviewSet();
  const set = { ...full, questionPages: full.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, required: false })) })) };
  const own = { build: { set, lookups: [] }, suggested: { added: [], notAdded: [] } } as unknown as SpecResult;
  const corrections = { checklist: checklistOf(rows("K1 | Is there a vet? | Yes/No | No | ")), build: kennel({ operations: [q("VetYN", "Is there a vet?", "YesNo")] }) };
  let now: { isRequired?: boolean; open: string[]; blocks: boolean } = { open: [], blocks: false };
  const Whole = (props: Props) => {
    const rules = useSpecRules(props);
    const { build, reasons } = useHandedOver(props.result, set, rules, props.calls);
    const open = reasons.rules.filter(isOpenChoice);
    now = { isRequired: build!.set.questionPages.flatMap(({ questions }) => questions).find(({ formName }) => formName === "VetYN")!.required, open, blocks: open.length > 0 && open.every((one) => build!.added.reasons.includes(one) && !reasons.ratings.includes(one)) };
    return <SpecRules rules={rules} calls={props.calls} />;
  };
  const api = fakeFetch((_url, init) => json(200, { reply: replyFor((JSON.parse(String(init.body)) as RulesInput).units, { "- Refer": [refer("Refer no vet", "VetYN")] }), model: "synth-model", durationMs: 1, issues: [] }));
  render(<Whole spec={{ ...spec, corrections } as unknown as SpecBuildState} result={own} reference={reference} off={false} calls={{ send: api.fetch, onSessionEnded: vi.fn() }} />);
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  const group = within(await screen.findByRole("group", { name: "The VetYN" }));
  expect(now).toMatchObject({ isRequired: false, blocks: true });
  fireEvent.click(group.getByRole("radio", { name: DECISION_QUESTIONS_TEXT.setRequired }));
  expect(now).toMatchObject({ isRequired: true, open: [] });
  fireEvent.click(group.getByRole("radio", { name: DECISION_QUESTIONS_TEXT.setOptional }));
  expect(now).toMatchObject({ isRequired: false, open: [] });
});

it("counts a choice about a required question as a change after a download", () => {
  const onActivity = vi.fn();
  const accepted = { rules: [], endorsements: [], warnings: [] };
  const given = { download: vi.fn(), onImport: vi.fn(), schemeOf: vi.fn() } as unknown as Parameters<typeof useRulesActivity>[2];
  const calls = { send: vi.fn(), onSessionEnded: vi.fn(), onActivity };
  const { result: hook, rerender } = renderHook(({ required }: { required: ReadonlyMap<string, "required" | "optional"> }) => useRulesActivity({ accepted, required }, false, given, calls), { initialProps: { required: new Map() } });
  act(() => hook.current.calls.onActivity!({ running: false, decisions: 1 }));
  act(() => hook.current.actions.download!("a.zip" as never, "" as never));
  expect(onActivity.mock.lastCall![0]).toEqual({ running: false });
  rerender({ required: new Map([["s-vet", "optional"]]) });
  expect(onActivity.mock.lastCall![0]).toMatchObject({ decisions: 1 });
});

// Slice 18: a sum insured of the specification, with no accepted suggestion.
it("has a switch for a sum that the price of a cover needs, and keeps the choice of the person", () => {
  const full = reviewSet();
  const set = { ...full, questionPages: full.questionPages.map((page) => ({ ...page, questions: page.questions.map((one) => ({ ...one, required: false })) })) };
  const own = { build: { set, lookups: [] }, suggested: { added: [], notAdded: [] } } as unknown as SpecResult;
  const needs = new Map([["Fee", { covers: [{ question: "VetYN", answer: "Yes" }], isSum: true, isNumber: true, refers: false }]]);
  const View = (props: Props) => <SpecRules rules={useSpecRules(props)} prices={{ priced: new Map([["Fee", "price"]]), needs, referrals: [] }} calls={props.calls} />;
  render(<View spec={spec} result={own} reference={reference} off={false} calls={{ send: vi.fn(), onSessionEnded: vi.fn() }} />);
  const box = () => screen.getByRole<HTMLInputElement>("checkbox", { name: /^Required: / });
  expect(box().checked).toBe(true);
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.required({ uses: ["price"], empty: ["price"], isWithCover: true }))).toBeTruthy();
  fireEvent.click(box());
  expect(box().checked).toBe(false);
  expect(screen.getByText(DECISION_QUESTIONS_TEXT.optional({ uses: ["price"], empty: ["price"] }))).toBeTruthy();
});

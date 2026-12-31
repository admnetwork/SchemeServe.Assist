// @vitest-environment jsdom
import { act, cleanup, configure, renderHook, waitFor } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json } from "../../../test/fake-fetch";
import { EAST, KENNEL_SPEC, given, isOppositesCall, noOpposites, replyFor } from "../../../test/rule-match";
import { test } from "../../../test/rule-result";
import { reviewSet, type Replies } from "../../../test/rules-review";
import type { RulesInput } from "../../domain/build/rules/match-reply";
import { specSections } from "../../domain/build/spec-sections";
import type { Suggestion } from "../../domain/build/spec-suggest";
import { useRulesReview } from "./useRulesReview";

// The hook of the review of the rules (slice 18 Task 8a). Synthetic values only.

// The page uses StrictMode (src/ui/main.tsx). It calls each updater two times, so one that is not pure fails here.
configure({ reactStrictMode: true });
afterEach(cleanup);

const COUNTRY = given("A kennel in the East", { kind: "decline", anyOf: [], reason: "The region", authorityLevel: null, untested: "The region" });
const SUGGESTION = { id: ":the region", at: KENNEL_SPEC.indexOf("A kennel in the East"), text: "The region" } as Suggestion;
const FULL = reviewSet();
const NO_REGION = { ...FULL, questionPages: FULL.questionPages.map((page) => ({ ...page, questions: page.questions.filter(({ formName }) => formName !== "Region") })) };

const missing = (quote: string) => ({ ...COUNTRY, quote, untestedKinds: ["missing-fact" as const] });

type Options = { spec?: string; suggestions?: Suggestion[]; replies?: (call: number, body: RulesInput) => Replies | Promise<Response>; fits?: boolean; canAccept?: boolean; hasRegion?: boolean };

// A build that has no question Region before the person accepts the suggestion.
function open({ spec = KENNEL_SPEC, replies = () => ({}), fits = true, canAccept = true, hasRegion = false, suggestions = [SUGGESTION] }: Options = {}) {
  let calls = 0;
  const bodies: RulesInput[] = [];
  const api = fakeFetch(async (_url, init) => {
    const body = JSON.parse(String(init.body)) as RulesInput;
    if (isOppositesCall(body)) return json(200, { reply: noOpposites(body) });
    bodies.push(body);
    const change = await replies((calls += 1), body);
    return change instanceof Response ? change : json(200, { reply: replyFor(body.units, change), model: "synth-model", durationMs: 1, issues: [] });
  });
  const accepts = vi.fn();
  const hook = renderHook(
    ({ sections }) => {
      const [accepted, setAccepted] = useState<string[]>([]);
      const isIn = accepted.length > 0 && fits;
      const suggested = useMemo(
        () => ({
          suggestions,
          accepted,
          added: isIn ? [{ id: SUGGESTION.id, name: "Region" }] : [],
          canAccept,
          accept: (id: string) => {
            accepts(id);
            setAccepted((old) => [...old, id]);
          },
          write: () => ({ why: "refused" as const }),
          suggestFor: () => true,
        }),
        [accepted, isIn],
      );
      return useRulesReview({ send: api.fetch, onSessionEnded: vi.fn(), sections, set: isIn || hasRegion ? FULL : NO_REGION, pictures: [], suggested });
    },
    { initialProps: { sections: specSections(spec) } },
  );
  const now = () => hook.result.current;
  const item = (words: string) => now().items.find(({ sources: [one] }) => one!.unit.text.includes(words))!;
  const idle = () => waitFor(() => expect(now().match.work).toBeUndefined());
  const start = async () => {
    act(() => now().match.start());
    await idle();
  };
  return { hook, now, item, idle, start, bodies, accepts };
}
const noRegion = { "- A kennel": [COUNTRY] };

it("has nothing before the start, and then the items with the decisions first", async () => {
  const { now, start } = open({ replies: () => noRegion });
  expect(now()).toMatchObject({ items: [], open: [], counts: { total: 0 } });
  await start();
  expect(now().items.map(({ state }) => state)).toEqual(["decision", "decision", "decision", "built", "built"]);
  expect(now().counts).toEqual({ built: 1, needsDecision: 3, leftOut: 0, notBuilt: 2, noRule: 2, total: 6 });
});

it("changes the review with each function, and the order stays", async () => {
  const { now, start, item } = open({ replies: () => noRegion });
  await start();
  const order = now().items.map(({ id }) => id);
  act(() => now().setLevel(now().noLevel, 4));
  act(() => now().leaveOut([item("A kennel").id]));
  expect(now().items.map(({ id }) => id)).toEqual(order);
  expect(now()).toMatchObject({ open: [], noLevel: [], counts: { built: 3, needsDecision: 0, leftOut: 1 } });
  expect(now().accepted.rules).toHaveLength(4);
  act(() => now().setBack(item("A kennel").id));
  expect(now().open).toMatchObject([{ itemId: item("A kennel").id, why: ["untested"] }]);
});

it("takes the endorsement for a trigger whose text names none", async () => {
  const spec = "## 1. Rules\n\n- No vet needs an endorsement\n\n## 2. Endorsements\n\n| Endorsement ID | Title | Wording |\n| --- | --- | --- |\n| E1 | Alarm | An alarm is set each night. |\n| E2 | Vet | A vet sees each dog. |\n";
  const trigger = given("No vet needs an endorsement", { kind: "endorsement-trigger", anyOf: [[test("VetYN", "is", "No")]], reason: null, authorityLevel: null, endorsement: null });
  const { now, item, start } = open({ spec, replies: () => ({ "- No vet": [trigger] }) });
  await start();
  expect(item("No vet")).toMatchObject({ open: ["endorsement"], endorsementChoices: ["E1", "E2"] });
  act(() => now().setEndorsement(item("No vet").id, "E2"));
  expect(item("No vet")).toMatchObject({ state: "built", rule: { result: { endorsement: "E2" } } });
});

it("accepts the suggested question, and then calls only the unit that needs it", async () => {
  const { now, start, item, idle, bodies, accepts } = open({ replies: (call) => (call === 1 ? noRegion : { "- A kennel": [EAST] }) });
  await start();
  expect(item("A kennel").suggestionIds).toEqual([SUGGESTION.id]);
  act(() => now().addQuestion(item("A kennel").id, SUGGESTION.id));
  await waitFor(() => expect(bodies).toHaveLength(2));
  await idle();
  expect(accepts).toHaveBeenCalledTimes(1);
  expect(bodies[1]!.units.map(({ text }) => text)).toEqual(["- A kennel in the East"]);
  expect(JSON.stringify(bodies[1]!.pages)).toContain('"Region"');
  expect(item("A kennel")).toMatchObject({ kind: "rule", state: "built" });
});

it("calls the unit again with a question that is already in the build, and accepts it one time only", async () => {
  const { now, start, item, idle, bodies, accepts } = open({ replies: (call) => (call < 3 ? noRegion : { "- A kennel": [EAST] }) });
  await start();
  for (const calls of [2, 3]) {
    expect(item("A kennel").open).toEqual(["untested"]);
    act(() => now().addQuestion(item("A kennel").id, SUGGESTION.id));
    await waitFor(() => expect(bodies).toHaveLength(calls));
    await idle();
  }
  expect(accepts).toHaveBeenCalledTimes(1);
  expect(item("A kennel").state).toBe("built");
});

it("answers a group with one question, and calls each text of the group in one time", async () => {
  // One table row and one list item with the same suggested question.
  const at = (words: string) => KENNEL_SPEC.indexOf(words);
  const replies = (call: number): Replies => (call === 1 ? { "- A kennel": [missing("A kennel in the East")], "- An owner": [missing("An owner with no licence")] } : { "- A kennel": [EAST] });
  const { now, start, idle, bodies, accepts } = open({ replies, suggestions: [{ ...SUGGESTION, at: at("A kennel in the East"), more: [{ at: at("An owner with no licence") }] } as Suggestion] });
  await start();
  const group = now().decisions.groups.find(({ kind }) => kind === "missing-question")!;
  expect(group).toMatchObject({ suggestionId: SUGGESTION.id, isOpen: true, members: [{}, {}] });
  act(() => now().chooseGroup(group, "add-question"));
  await waitFor(() => expect(bodies).toHaveLength(2));
  await idle();
  expect(accepts).toHaveBeenCalledTimes(1);
  expect(bodies[1]!.units.map(({ text }) => text)).toEqual(["- A kennel in the East", "- An owner with no licence"]);
  expect(now().decisions.groups.find(({ kind }) => kind === "missing-question")).toBeUndefined();
});

it("leaves out a group with one choice", async () => {
  const { now, start, item } = open({ replies: () => ({ "- A kennel": [missing("A kennel in the East")] }) });
  await start();
  const before = now().decisions.toMake;
  act(() => now().chooseGroup(now().decisions.groups.find(({ kind }) => kind === "missing-question")!, "leave-out-all"));
  expect(item("A kennel").state).toBe("left-out");
  expect(now().decisions.toMake).toBe(before - 1);
});

it("does two actions in one step, and the second one uses the result of the first one", async () => {
  // The same rule from two texts, so it is one item.
  const same = (quote: string) => given(quote, { kind: "decline", reason: "The kennel is in the East", authorityLevel: null });
  const { now, start, item } = open({ replies: () => ({ "- A kennel": [same("A kennel in the East")], "- An owner": [same("An owner with no licence")] }), suggestions: [], fits: true, hasRegion: true });
  await start();
  const { id, sources } = item("A kennel");
  expect(sources).toHaveLength(2);
  act(() => {
    now().divide(id);
    now().join(id);
  });
  expect(item("A kennel").sources).toHaveLength(2);
});

it("blocks the hand over from the accept to the end of the new call", async () => {
  const gate = deferred<Response>();
  const { now, start, item, bodies } = open({ replies: (call) => (call === 1 ? noRegion : gate.promise) });
  await start();
  act(() => now().addQuestion(item("A kennel").id, SUGGESTION.id));
  await waitFor(() => expect(bodies).toHaveLength(2));
  expect(now().open.flatMap(({ why }) => why)).toContain("waiting");
  await act(async () => gate.resolve(json(200, { reply: replyFor(bodies[1]!.units), issues: [] })));
  await waitFor(() => expect(now().open.flatMap(({ why }) => why)).not.toContain("waiting"));
});

it("makes no call when the question does not fit the build, or when the person cannot accept now", async () => {
  for (const options of [{ fits: false }, { canAccept: false }]) {
    const { now, start, item, bodies, accepts } = open({ replies: () => noRegion, ...options });
    await start();
    act(() => now().addQuestion(item("A kennel").id, SUGGESTION.id));
    expect(bodies).toHaveLength(1);
    expect(accepts).toHaveBeenCalledTimes(options.canAccept === false ? 0 : 1);
    expect(item("A kennel")).toMatchObject({ kind: "rule", open: ["untested"] });
    expect(now().open.flatMap(({ why }) => why)).not.toContain("waiting");
    cleanup();
  }
});

it("drops the choices of a specification that is not there", async () => {
  const { hook, now, start, item } = open({ replies: () => noRegion });
  await start();
  act(() => now().leaveOut([item("A kennel").id]));
  hook.rerender({ sections: specSections(KENNEL_SPEC) });
  expect(now().items).toEqual([]);
  await start();
  expect(item("A kennel").state).toBe("decision");
});

it("gives the set of the hand over, where the question of a warning comes and goes with the choice", async () => {
  const warns = given("A kennel in the East", { kind: "warning", anyOf: [[test("VetYN", "is", "No")]], reason: "Please confirm the vet is near.", authorityLevel: null });
  const { now, start, item } = open({ replies: () => ({ "- A kennel": [warns] }) });
  expect(now().withWarnings.set).toBe(NO_REGION);
  await start();
  const { id } = item("A kennel");
  const added = () => now().withWarnings.added.map(({ name, controlType }) => `${name} ${controlType}`);
  expect(added()).toEqual(["WarningConfirmVetNear CheckBox"]);
  // An action on another item does not change the warnings, so the result is the same object.
  const before = now().withWarnings;
  act(() => now().setLevel(now().noLevel, 4));
  expect(now().withWarnings).toBe(before);
  act(() => now().setAnswer(id, "details"));
  expect(added()).toEqual(["WarningConfirmVetNear TextArea"]);
  act(() => now().leaveOut([id]));
  expect(now().withWarnings.set).toBe(NO_REGION);
  act(() => now().accept([id]));
  expect(added()).toEqual(["WarningConfirmVetNear TextArea"]);
});

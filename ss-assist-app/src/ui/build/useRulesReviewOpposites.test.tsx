// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { replyFor } from "../../../test/rule-match";
import { decline, listSpec, refer, reviewSet } from "../../../test/rules-review";
import { test } from "../../../test/rule-result";
import { open, pressIn, row, status } from "../../../test/rules-review-view";
import type { OppositeInput } from "../../domain/build/rules/opposite-reply";
import { RULES_HAND_OVER_TEXT } from "../../domain/build/rules/hand-over-rules";
import type { SpecResult } from "../../domain/build/spec-result";
import { TWICE_NONE } from "../../domain/build/spec-asked-twice";
import { specChecklist } from "../../domain/build/spec-checklist";
import { specSections } from "../../domain/build/spec-sections";
import { SpecRules, useHandedOver, useRulesActivity, useSpecRules } from "./SpecRules";
import type { SpecBuildState } from "./useSpecBuild";
import { RULES_TEXT } from "./rules-review-text";

// The review of the rules with the check against the whole specification (slice 18). Synthetic values only.

configure({ reactStrictMode: true });
afterEach(cleanup);

const [VET, WELCOME] = ["Decline a boat with a vet", "A boat with a vet needs no contact with us"];
const RULE = /^Declines when/;

it("opens an accepted rule again when the check finds a text later, and the person can work while it runs", async () => {
  let release: (value: Response) => void = () => undefined;
  const check = new Promise<Response>((resolve) => (release = resolve));
  let input: OppositeInput | undefined;
  await open(listSpec(WELCOME, VET), {}, {
    answer: () => ({ "- Decline a": [decline(VET, "VetYN", { untested: "A boat", untestedKinds: [] })] }),
    opposites: (body) => {
      input = body;
      return check;
    },
  });
  await waitFor(() => expect(screen.getByText(RULES_TEXT.opposites.running)).toBeTruthy());
  expect(input!.rules.map(({ quotes }) => quotes)).toEqual([[VET]]);
  pressIn(RULE, RULES_TEXT.acceptWithout);
  expect(status()).toContain("No decision is open");
  release(json(200, { reply: { rules: [{ id: "rule-1", against: [{ kind: "opposite", quote: WELCOME }] }] } }));
  await waitFor(() => expect(status()).toContain("1 decision is open"));
  expect(screen.getByText(RULES_TEXT.opposites.done)).toBeTruthy();
  expect(row(RULE).getByText(RULES_TEXT.oppositeLater)).toBeTruthy();
  pressIn(RULE, RULES_TEXT.acceptOpposite);
  expect(status()).toContain("No decision is open");
});

it("tells the import that the check runs or failed, and never blocks it", async () => {
  let release: (value: Response) => void = () => undefined;
  const check = new Promise<Response>((resolve) => (release = resolve));
  const api = fakeFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { task: string; units: { id: string; text: string }[] };
    return body.task === "build-opposites" ? check : json(200, { reply: replyFor(body.units, { "- Decline a": [decline(VET, "VetYN")] }), model: "synth-model", durationMs: 1, issues: [] });
  });
  const spec = { sections: specSections(listSpec(WELCOME, VET)), build: { pages: [{ sections: [{ state: "built" }] }] }, corrections: { checklist: specChecklist([]), build: { set: reviewSet(), pages: [] } }, askedTwice: TWICE_NONE, canGoOn: false, accept: vi.fn() } as unknown as SpecBuildState;
  const set = reviewSet();
  const result = { build: { set, lookups: [] }, suggested: { added: [], notAdded: [] } } as unknown as SpecResult;
  const calls = { send: api.fetch, onSessionEnded: vi.fn() };
  let handed: ReturnType<typeof useHandedOver> | undefined;
  const Whole = () => {
    const rules = useSpecRules({ spec, result, reference: undefined, off: false, calls });
    handed = useHandedOver(result, set, rules, calls);
    return <SpecRules rules={rules} calls={calls} />;
  };
  render(<Whole />);
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(handed!.build!.added.notes).toContain(RULES_HAND_OVER_TEXT.opposites.running));
  expect(handed!.reasons.rules).toEqual([]);
  release(json(502, { error: "unavailable" }));
  await waitFor(() => expect(handed!.build!.added.notes).toContain(RULES_HAND_OVER_TEXT.opposites.failed));
  expect(handed!.reasons.rules).toEqual([]);
  expect(screen.getByRole("button", { name: RULES_TEXT.opposites.again })).toBeTruthy();
});

const [LINE, LAMP, SMALL] = ["Refer a boat with no fence", "Third text about a lamp", "Fourth text about a boat"];
// Opens the review of the two rules. The reply of the check waits for release.
async function two(more: Record<string, ReturnType<typeof refer>[]> = {}) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const reply = async (body: OppositeInput) => {
    await gate;
    return json(200, { reply: { rules: body.rules.map(({ id, quotes }) => ({ id, against: quotes.includes(VET) ? [{ kind: "opposite", quote: LINE }] : [] })) } });
  };
  await open(listSpec(LINE, VET, LAMP, SMALL), { "- Decline a": [decline(VET, "VetYN")], "- Refer a": [refer(LINE, "FenceYN", { authorityLevel: 1 })], ...more }, { opposites: reply });
  return async () => {
    release();
    await waitFor(() => expect(screen.getByText(RULES_TEXT.opposites.done)).toBeTruthy());
  };
}
const openLists = () => {
  for (const button of screen.queryAllByRole("button", { name: /^Open the list/ })) fireEvent.click(button);
};

it("undoes Build only this rule in one step, and the question comes back with the two rules", async () => {
  await (await two())();
  pressIn(RULE, RULES_TEXT.onlyThis);
  openLists();
  expect(row(/^Refers when/).getByRole("button", { name: new RegExp(`^${RULES_TEXT.setBack}`) })).toBeTruthy();
  pressIn(RULE, RULES_TEXT.setBack);
  expect(row(RULE).getByText(RULES_TEXT.why.opposite)).toBeTruthy();
  expect(status()).toContain(RULES_TEXT.decisions(1));
  expect(status()).toMatch(/Assist builds this rule again: Refers when/);
  openLists();
  expect(row(/^Refers when/).getByRole("button", { name: new RegExp(`^${RULES_TEXT.leaveOut}`) })).toBeTruthy();
});

it("names the other rule when the rule that stays loses a pair", async () => {
  await (await two({ "- Third": [refer(LAMP, "VetYN", { authorityLevel: 2 })] }))();
  pressIn(RULE, RULES_TEXT.onlyThis);
  expect(status()).not.toMatch(/again: Refers when/);
  const keeps = screen.getAllByRole("button", { name: /^Keep.*Refers when/ });
  fireEvent.click(keeps[0]!);
  expect(status()).toMatch(/Assist builds this rule again: Refers when .*FenceYN/);
});

it("names the narrower rule that comes back after Build only this rule", async () => {
  await (await two({ "- Fourth": [refer(SMALL, "FenceYN", { authorityLevel: 1, anyOf: [[test("FenceYN", "is", "Yes"), test("Dogs", "more-than", "5")]] })] }))();
  pressIn(RULE, RULES_TEXT.onlyThis);
  expect(status()).toMatch(/Only this rule stays.*Assist builds this rule again: Refers when .*5/);
});

it("opens the list of the decisions for a late reply, also when the person closed it", async () => {
  const release = await two({ "- Third": [refer(LAMP, "AlarmYN", { authorityLevel: null })] });
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.openGroup(RULES_TEXT.groups.decisions, true) }));
  expect(screen.queryByRole("group", { name: RULE })).toBeNull();
  await release();
  expect(row(RULE).getByText(RULES_TEXT.why.opposite)).toBeTruthy();
});

it("says that the scheme already has the rule when the reply comes after the import", async () => {
  let release: (value: Response) => void = () => undefined;
  const check = new Promise<Response>((resolve) => (release = resolve));
  const api = fakeFetch((_url, init) => {
    const body = JSON.parse(String(init.body)) as { task: string; units: { id: string; text: string }[] };
    return body.task === "build-opposites" ? check : json(200, { reply: replyFor(body.units, { "- Decline a": [decline(VET, "VetYN")] }), model: "synth-model", durationMs: 1, issues: [] });
  });
  const spec = { sections: specSections(listSpec(WELCOME, VET)), build: { pages: [{ sections: [{ state: "built" }] }] }, corrections: { checklist: specChecklist([]), build: { set: reviewSet(), pages: [] } }, askedTwice: TWICE_NONE, canGoOn: false, accept: vi.fn() } as unknown as SpecBuildState;
  const result = { build: { set: reviewSet(), lookups: [] }, suggested: { added: [], notAdded: [] } } as unknown as SpecResult;
  const calls = { send: api.fetch, onSessionEnded: vi.fn() };
  let scheme: { id: number; name: string } | undefined;
  const actions = { schemeOf: (bundleId: string) => (bundleId === "b-1" ? scheme : undefined), onImport: vi.fn() } as unknown as Parameters<typeof useRulesActivity>[2];
  let handed: ReturnType<typeof useRulesActivity> | undefined;
  const Whole = () => {
    const rules = useSpecRules({ spec, result, reference: undefined, off: false, calls });
    handed = useRulesActivity({ accepted: rules.review.accepted }, rules.withoutRules, actions, calls);
    return <SpecRules rules={rules} calls={handed.calls} />;
  };
  const view = render(<Whole />);
  fireEvent.click(screen.getByRole("button", { name: RULES_TEXT.start }));
  await waitFor(() => expect(screen.getByText(RULES_TEXT.opposites.running)).toBeTruthy());
  act(() => handed!.actions.onImport({ manifest: { bundleId: "b-1" } } as never));
  release(json(200, { reply: { rules: [{ id: "rule-1", against: [{ kind: "opposite", quote: WELCOME }] }] } }));
  await waitFor(() => expect(row(RULE).getByText(RULES_TEXT.sentToImport)).toBeTruthy());
  scheme = { id: 7, name: "Kennels" };
  view.rerender(<Whole />);
  expect(row(RULE).getByText(RULES_TEXT.inScheme("Kennels"))).toBeTruthy();
});

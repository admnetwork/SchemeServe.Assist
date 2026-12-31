// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { replyFor } from "../../../test/rule-match";
import { decline, listSpec, refer, reviewSet } from "../../../test/rules-review";
import { test } from "../../../test/rule-result";
import { choose, open, pressIn, row, status } from "../../../test/rules-review-view";
import type { OppositeInput } from "../../domain/build/rules/opposite-reply";
import { RULES_HAND_OVER_TEXT } from "../../domain/build/rules/hand-over-rules";
import type { SpecResult } from "../../domain/build/spec-result";
import { TWICE_NONE } from "../../domain/build/spec-asked-twice";
import { specChecklist } from "../../domain/build/spec-checklist";
import { specSections } from "../../domain/build/spec-sections";
import { SpecRules, useHandedOver, useRulesActivity, useSpecRules } from "./SpecRules";
import type { SpecBuildState } from "./useSpecBuild";
import { PAGE_ROWS } from "./rules-review-list";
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

const [LINE, LAMP] = ["Refer a boat with no fence", "Third text about a lamp"];
// Opens the review of the two rules. The reply of the check waits for release.
async function two(more: Record<string, ReturnType<typeof refer>[]> = {}) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const reply = async (body: OppositeInput) => {
    await gate;
    return json(200, { reply: { rules: body.rules.map(({ id, quotes }) => ({ id, against: quotes.includes(VET) ? [{ kind: "opposite", quote: LINE }] : [] })) } });
  };
  await open(listSpec(LINE, VET, LAMP), { "- Decline a": [decline(VET, "VetYN")], "- Refer a": [refer(LINE, "FenceYN", { authorityLevel: 1 })], ...more }, { opposites: reply });
  return async () => {
    release();
    await waitFor(() => expect(screen.getByText(RULES_TEXT.opposites.done)).toBeTruthy());
  };
}
const REFERS = /^Refers when/;
const focused = () => document.activeElement?.closest("[data-rule]")?.getAttribute("aria-label") ?? "";

it("goes to the other rule, and its usual leave-out takes the question away until the person takes that answer back", async () => {
  await (await two())();
  expect(screen.queryByRole("group", { name: REFERS })).toBeNull();
  pressIn(RULE, RULES_TEXT.goToOther);
  expect(focused()).toMatch(REFERS);
  pressIn(REFERS, RULES_TEXT.leaveOut);
  expect(row(RULE).queryByText(RULES_TEXT.why.opposite)).toBeNull();
  expect(status()).toContain("No decision is open");
  pressIn(REFERS, RULES_TEXT.setBack);
  expect(row(RULE).getByText(RULES_TEXT.why.opposite)).toBeTruthy();
  expect(status()).toContain(RULES_TEXT.decisions(1));
});

it("goes to the other rule when a filter hides it", async () => {
  await (await two())();
  choose(RULES_TEXT.stateLabel, "decision");
  pressIn(RULE, RULES_TEXT.goToOther);
  expect(focused()).toMatch(REFERS);
});

it("goes to the other rule in a group of decisions", async () => {
  const none = { authorityLevel: null };
  await (await two({ "- Refer a": [refer(LINE, "FenceYN", none)], "- Third": [refer(LAMP, "AlarmYN", none)] }))();
  expect(screen.queryByRole("group", { name: REFERS })).toBeNull();
  pressIn(RULE, RULES_TEXT.goToOther);
  expect(focused()).toMatch(/^Refers when .*FenceYN/);
});

it("goes to each of two rules of one text", async () => {
  await (await two({ "- Refer a": [refer(LINE, "FenceYN", { authorityLevel: 1 }), refer(LINE, "AlarmYN", { authorityLevel: 2 })] }))();
  for (const name of ["AlarmYN", "FenceYN"]) {
    fireEvent.click(row(RULE).getByRole("button", { name: new RegExp(`^${RULES_TEXT.goToOther}: .*${name}`) }));
    expect(focused()).toMatch(new RegExp(`^Refers when .*${name}`));
  }
});

it("goes to a rule that is not in the first part of its list", async () => {
  const lines = Array.from({ length: PAGE_ROWS + 5 }, (_, index) => `Line${index} of a boat`);
  const more = Object.fromEntries(lines.map((line, index) => [`- Line${index} `, [refer(line, "Dogs", { authorityLevel: 1, anyOf: [[test("Dogs", "is", String(index + 1))]] })]]));
  await open(listSpec(VET, ...lines, LINE), { "- Decline a": [decline(VET, "VetYN")], "- Refer a": [refer(LINE, "FenceYN", { authorityLevel: 1 })], ...more }, {
    opposites: (body) => json(200, { reply: { rules: body.rules.map(({ id, quotes }) => ({ id, against: quotes.includes(VET) ? [{ kind: "opposite", quote: LINE }] : [] })) } }),
  });
  await waitFor(() => expect(row(RULE).getByText(RULES_TEXT.why.opposite)).toBeTruthy());
  pressIn(RULE, RULES_TEXT.goToOther);
  expect(focused()).toMatch(/^Refers when .*FenceYN/);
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

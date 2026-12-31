// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, renderHook, act, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { replyFor } from "../../../test/rule-match";
import { listSpec, refer, reviewSet } from "../../../test/rules-review";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import type { RulesInput } from "../../domain/build/rules/match-reply";
import type { SpecResult } from "../../domain/build/spec-result";
import { specSections } from "../../domain/build/spec-sections";
import { RULES_TEXT } from "./rules-review-text";
import { SpecRules, useRulesActivity, useSpecRules } from "./SpecRules";
import type { SpecBuildState } from "./useSpecBuild";

// What the review of the rules gets from the build (slice 18 Task 8b). Synthetic values only.

// The page uses StrictMode (src/ui/main.tsx). It calls each updater two times, so one that is not pure fails here.
configure({ reactStrictMode: true });
afterEach(cleanup);

const spec = { sections: specSections(listSpec("Refer no vet")), build: { pages: [{ sections: [{ state: "built" }] }] }, corrections: {}, canGoOn: false, accept: vi.fn() } as unknown as SpecBuildState;
const result = { build: { set: reviewSet() }, suggested: { added: [] } } as unknown as SpecResult;
const INSURERS = [{ sourceId: 5, name: "Synth Mutual" }, { sourceId: "x", name: "No number" }, { sourceId: 0, name: "Zero" }, { sourceId: 6, name: "" }];
const reference = { scheme: { insurers: INSURERS } } as unknown as LoadedReference;

type Props = Parameters<typeof useSpecRules>[0];
const Page = (props: Props) => <SpecRules rules={useSpecRules(props)} calls={props.calls} />;

function show(props: Partial<Props> = {}) {
  const api = fakeFetch((_url, init) => json(200, { reply: replyFor((JSON.parse(String(init.body)) as RulesInput).units, { "- Refer": [refer("Refer no vet", "VetYN", { authorityLevel: null })] }), model: "synth-model", durationMs: 1, issues: [] }));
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
  const given = { download: vi.fn(), onImport: vi.fn() } as unknown as Parameters<typeof useRulesActivity>[2];
  const calls = { send: vi.fn(), onSessionEnded: vi.fn(), onActivity };
  const { result: hook } = renderHook(() => useRulesActivity(review, false, given, calls));
  act(() => hook.current.calls.onActivity!({ running: false, decisions: 1, ...typed }));
  act(() => hook.current.actions.onImport({ manifest: { bundleId: "b-1" } } as never));
  act(() => hook.current.actions.download!("a.zip" as never, "" as never));
  expect(onActivity.mock.lastCall![0]).toEqual({ running: false, decisions: 1, ...typed });
  act(() => hook.current.calls.onActivity!({ running: false, decisions: 1 }));
  expect(onActivity.mock.lastCall![0]).toEqual({ running: false });
});

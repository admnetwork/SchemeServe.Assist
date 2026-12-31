// @vitest-environment jsdom
import { act, cleanup, configure, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { deferred, fakeFetch, json } from "../../../test/fake-fetch";
import { decline, listSpec, refer, reviewSet, runMatch, type Replies } from "../../../test/rules-review";
import { matchedUnits, startMatch } from "../../domain/build/rules/match";
import { CHECKS_OPPOSITES } from "../../domain/build/rules/opposite";
import type { OppositeInput, OppositeReply } from "../../domain/build/rules/opposite-reply";
import { specSections } from "../../domain/build/spec-sections";
import { useOpposites } from "./useOpposites";

// The check of the rules against the whole specification, with a fake model. Synthetic values only.

configure({ reactStrictMode: true });
afterEach(cleanup);

const SET = reviewSet();
const [VET, FENCE, WELCOME] = ["Decline a boat with a vet", "Refer a boat with no fence", "A boat with a vet needs no contact with us"];
const SECTIONS = specSections(listSpec(WELCOME, VET, FENCE));
const REPLIES: Replies = { "- Decline a": [decline(VET, "VetYN")], "- Refer a": [refer(FENCE, "FenceYN", { authorityLevel: 1 })] };
const unitsOf = (replies = REPLIES) => matchedUnits(runMatch(SECTIONS, replies, SET), SET);
const FULL = unitsOf();
const replyTo = ({ rules }: OppositeInput): OppositeReply => ({ rules: rules.map(({ id, quotes }) => ({ id, against: quotes.includes(VET) ? [{ kind: "opposite", quote: WELCOME }] : [] })) });

type Props = { units?: typeof FULL; isReading?: boolean; isOn?: boolean | "product"; sections?: typeof SECTIONS };
function open(first: Props = {}, answer: (input: OppositeInput, call: number) => Response | Promise<Response> = (input) => json(200, { reply: replyTo(input) })) {
  const bodies: (OppositeInput & { task: string })[] = [];
  const api = fakeFetch(async (_url, init) => {
    bodies.push(JSON.parse(String(init.body)));
    return answer(bodies.at(-1)!, bodies.length);
  });
  const [onCall, onSessionEnded] = [vi.fn(), vi.fn()];
  const hook = renderHook(({ units = FULL, isReading = false, isOn = true, sections = SECTIONS }: Props) => useOpposites({ send: api.fetch, onCall, onSessionEnded, sections, units, set: SET, isReading, ...(isOn === "product" ? {} : { isOn }) }), { initialProps: { ...first, isReading: true } as Props });
  if (!first.isReading) hook.rerender(first);
  const now = () => hook.result.current;
  return { hook, now, bodies, onCall, onSessionEnded, ends: (check: string) => waitFor(() => expect(now().check).toBe(check)) };
}
const rulesIn = ({ rules }: OppositeInput) => rules.flatMap(({ quotes }) => quotes);

it("is on in the product", async () => {
  expect(CHECKS_OPPOSITES).toBe(true);
  const { bodies } = open({ isOn: "product" });
  await waitFor(() => expect(bodies).toHaveLength(1));
});

it("makes no call when it is off", () => {
  const { now, bodies } = open({ isOn: false });
  expect(now()).toMatchObject({ found: [], check: undefined, missing: 0 });
  expect(bodies).toEqual([]);
});

it("waits for the end of the reading, and makes one call with all the rules and the whole text", async () => {
  const { hook, now, bodies, onCall, ends } = open({ isReading: true });
  expect([now().check, bodies.length]).toEqual([undefined, 0]);
  hook.rerender({ units: matchedUnits(startMatch(SECTIONS), SET) });
  expect([now().check, bodies.length]).toEqual([undefined, 0]);
  hook.rerender({});
  expect(now().check).toBe("running");
  await ends("done");
  expect(bodies).toHaveLength(1);
  expect(bodies[0]!.task).toBe("build-opposites");
  expect(rulesIn(bodies[0]!)).toEqual([VET, FENCE]);
  expect(bodies[0]!.sections.map(({ text }) => text).join("")).toContain(WELCOME);
  expect(now().found.map(({ text }) => text)).toEqual([WELCOME]);
  expect(onCall.mock.calls).toEqual([[false]]);
});

it("calls only for a new rule after another reading, and keeps the other results", async () => {
  const { hook, now, bodies, ends } = open({ units: unitsOf({ "- Decline a": REPLIES["- Decline a"]! }) });
  await ends("done");
  hook.rerender({ isReading: true });
  expect(now().found).toHaveLength(1);
  hook.rerender({});
  await ends("done");
  expect(bodies.map(rulesIn)).toEqual([[VET], [FENCE]]);
  hook.rerender({ units: unitsOf() });
  expect(now().check).toBe("done");
  expect(bodies).toHaveLength(2);
});

it("asks one more time for a rule with no entry, and then counts it, until the person tries again", async () => {
  const { now, bodies, ends } = open({}, (input, call) => json(200, { reply: { rules: replyTo(input).rules.filter(({ id }) => call > 2 || rulesIn(input).length === 1 ? call > 2 : id === "rule-1") } }));
  await ends("done");
  expect(bodies.map(rulesIn)).toEqual([[VET, FENCE], [FENCE]]);
  expect(now()).toMatchObject({ missing: 1, found: [{ kind: "opposite" }] });
  act(() => now().runAgain());
  await ends("done");
  expect(bodies.map(rulesIn).at(-1)).toEqual([FENCE]);
  expect(now()).toMatchObject({ missing: 0, found: [{ kind: "opposite" }] });
});

it.each([
  ["a failed call", () => json(502, { error: "unavailable" })],
  ["a reply that Assist cannot read", () => json(200, { reply: null })],
])("says that it failed after %s, makes no call by itself, and tries again on request", async (_name, fail) => {
  const { hook, now, bodies, onCall, onSessionEnded, ends } = open({}, (input, call) => (call === 1 ? fail() : json(200, { reply: replyTo(input) })));
  await ends("failed");
  hook.rerender({ units: unitsOf() });
  expect(bodies).toHaveLength(1);
  expect(onCall.mock.calls).toEqual([[true]]);
  expect(onSessionEnded).not.toHaveBeenCalled();
  act(() => now().runAgain());
  await ends("done");
  expect(now().found).toHaveLength(1);
});

it("says that the session ended", async () => {
  const { onSessionEnded, ends } = open({}, () => json(401, { error: "session" }));
  await ends("failed");
  expect(onSessionEnded).toHaveBeenCalledTimes(1);
});

it("aborts the call and drops its result when the specification changes", async () => {
  const wait = deferred<Response>();
  const { hook, now, bodies } = open({}, () => wait.promise);
  await waitFor(() => expect(bodies).toHaveLength(1));
  hook.rerender({ sections: [...SECTIONS], units: [] });
  await act(async () => wait.resolve(json(200, { reply: replyTo(bodies[0]!) })));
  expect(now()).toMatchObject({ found: [], check: undefined });
});

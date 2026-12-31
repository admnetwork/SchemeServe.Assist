import { describe, expect, it } from "vitest";
import { goodReply, rateItem, shedSections, unitIdIn, unitsIn } from "../../../test/rating-read";
import { specSet } from "../../../test/rating-items";
import type { FetchLike } from "../../client/auth";
import { ratingSpecOf, readUnits, startRead } from "../../domain/build/ratings/read";
import type { RatingsInput } from "../../domain/build/ratings/reply";
import { ratingsCall } from "./rating-calls";
import { runRead } from "./rating-run";

// The calls that read the rate tables (slice 12 Task 19), with no React. No test calls a real model.

const set = specSet();
const start = startRead(shedSections());
const id = unitIdIn(unitsIn(start));
const GOOD = goodReply(id);
const wrong = { ...GOOD, items: [{ ...rateItem(id), cells: rateItem(id).cells.slice(0, 3) }, ...GOOD.items.slice(1)] };
const signal = new AbortController().signal;

function fake(...replies: [status: number, body: unknown][]) {
  const bodies: (RatingsInput & { task: string })[] = [];
  const send: FetchLike = async (_url, init) => {
    bodies.push(JSON.parse(String(init.body)));
    const [status, body] = replies[bodies.length - 1]!;
    return new Response(JSON.stringify(body), { status });
  };
  return { send, bodies };
}
const run = (send: FetchLike, from = start, onSessionEnded?: () => void) => runRead(from, from.groups.map((group) => group.id), { send, signal, setOf: () => set, onSessionEnded });

describe("runRead", () => {
  it("makes one call for a good reply, with no effort in the body", async () => {
    const { send, bodies } = fake([200, { reply: GOOD }]);
    const { read } = await run(send);
    expect(bodies.map((body) => [body.task, "effort" in body, body.earlier])).toEqual([["build-ratings", false, undefined]]);
    // The fee of a renewal is an item too.
    expect(ratingSpecOf(read, set).spec.items.filter(({ appliesTo }) => appliesTo !== undefined).map(({ appliesTo, basis }) => [appliesTo, basis])).toEqual([["renewal", "fee"]]);
    expect(ratingSpecOf(read, set).spec.items).toHaveLength(5);
  });

  it("sends the faults one time, and stops after the second reply", async () => {
    const { send, bodies } = fake([200, { reply: wrong }], [200, { reply: wrong }]);
    const { read } = await run(send);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.earlier!.wrong[0]!.faults).toEqual(["No cell covers Other."]);
    expect(ratingSpecOf(read, set).wrong).toHaveLength(1);
  });

  it("keeps a failed group with its units, so that the person can run it again", async () => {
    const { read } = await run(fake([500, { error: "failed", message: "The model call failed." }]).send);
    expect(readUnits(read, set).filter(({ state }) => state === "failed")).toHaveLength(start.groups[0]!.unitIds.length);
    const { read: again } = await run(fake([200, { reply: GOOD }]).send, read);
    expect(readUnits(again, set).some(({ state }) => state === "failed")).toBe(false);
  });

  it("tells one time that the session ended", async () => {
    let ended = 0;
    await run(fake([401, {}]).send, start, () => void (ended += 1));
    expect(ended).toBe(1);
  });
});

describe("ratingsCall", () => {
  const input = { units: [], pages: [], shownWhen: [] };
  it("says why there is no reply", async () => {
    expect(await ratingsCall(fake([200, { reply: null }]).send, signal, input)).toEqual({ outcome: { failure: { kind: "unreadable" } }, ended: false });
    expect(await ratingsCall(fake([413, { error: "too_large_for_model", message: "Too large." }]).send, signal, input)).toEqual({ outcome: { failure: { kind: "too-large" } }, ended: false });
  });
});

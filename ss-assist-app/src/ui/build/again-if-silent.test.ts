import { describe, expect, it } from "vitest";
import { json } from "../../../test/fake-fetch";
import { againIfSilent } from "./again-if-silent";

// The second try of a model call that gave no sign. Synthetic values only.

const silent = () => json(502, { error: "unavailable", message: "Synthetic", silent: true });

function start(...replies: (() => Response)[]) {
  const signs: boolean[] = [];
  let calls = 0;
  const send = againIfSilent(async () => replies[calls++]!(), (isOn) => signs.push(isOn));
  const stop = new AbortController();
  return { run: () => send("/act", { method: "POST", body: "{}", signal: stop.signal }), signs, stop, calls: () => calls };
}

describe("againIfSilent", () => {
  it("makes the call one more time, and says when the second try starts and ends", async () => {
    const { run, signs, calls } = start(silent, () => json(200, { reply: 1 }));
    expect(await (await run()).json()).toEqual({ reply: 1 });
    expect([calls(), signs]).toEqual([2, [true, false]]);
  });

  it("gives the second silence to the caller, and makes no third call", async () => {
    const { run, signs, calls } = start(silent, silent, () => json(200, {}));
    expect(await (await run()).json()).toMatchObject({ silent: true });
    expect([calls(), signs]).toEqual([2, [true, false]]);
  });

  it.each([[json(200, { silent: true })], [json(502, { error: "unavailable" })], [new Response("no JSON", { status: 502 })], [json(401, { error: "unauthorized" })]])("makes one call only for another reply", async (reply) => {
    const { run, signs, calls } = start(() => reply);
    expect(await run()).toBe(reply);
    expect(reply.bodyUsed).toBe(false);
    expect([calls(), signs]).toEqual([1, []]);
  });

  it("makes no second call after a Stop", async () => {
    const { run, stop, calls } = start(silent, () => json(200, {}));
    stop.abort();
    await run();
    expect(calls()).toBe(1);
  });
});

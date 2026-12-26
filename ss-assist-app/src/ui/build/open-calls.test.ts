import { expect, it, vi } from "vitest";
import { ACT_ROUTE } from "../../domain/act-stream";
import { createOpenCalls, LONG_CALL_MS } from "./open-calls";

// The calls in progress of a build, and the stop of one of them (slice 11 Task 35). Synthetic values only.

const body = (title: string) => JSON.stringify({ task: "build-page", section: { title, text: "x" } });

function held() {
  const seen: { title: string; signal: AbortSignal; end: (response: Response) => void }[] = [];
  const send = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
    seen.push({ title: (JSON.parse(String(init.body)) as { section: { title: string } }).section.title, signal: init.signal!, end: resolve });
    init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  }));
  return { seen, send };
}

it("stops one call and makes it again with the same body, and the other calls go on", async () => {
  const { seen, send } = held();
  const calls = createOpenCalls();
  const run = new AbortController();
  const own = calls.follow(send);
  const [a, b] = ["A", "B"].map((title) => own(ACT_ROUTE, { method: "POST", signal: run.signal, body: body(title) }));
  expect(calls.get().map(({ title }) => title)).toEqual(["A", "B"]);
  calls.get()[0]!.again();
  await vi.waitFor(() => expect(seen).toHaveLength(3));
  expect(seen.map(({ title, signal }) => [title, signal.aborted])).toEqual([["A", true], ["B", false], ["A", false]]);
  expect(send.mock.calls[2]![1].body).toBe(send.mock.calls[0]![1].body);
  seen[1]!.end(new Response("b"));
  seen[2]!.end(new Response("a"));
  expect([await (await a!).text(), await (await b!).text()]).toEqual(["a", "b"]);
  expect(calls.get()).toEqual([]);
});

it("counts the time of the new call from its own start", async () => {
  vi.useFakeTimers({ now: 1000 });
  try {
    const { seen, send } = held();
    const calls = createOpenCalls();
    void calls.follow(send)(ACT_ROUTE, { method: "POST", signal: new AbortController().signal, body: body("A") });
    vi.setSystemTime(1000 + LONG_CALL_MS);
    calls.get()[0]!.again();
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(calls.get().map(({ startedAt }) => startedAt >= 1000 + LONG_CALL_MS)).toEqual([true]);
  } finally {
    vi.useRealTimers();
  }
});

it("makes no new call after a stop of the whole run, or after another failure", async () => {
  const { send } = held();
  const calls = createOpenCalls();
  const run = new AbortController();
  const one = calls.follow(send)(ACT_ROUTE, { method: "POST", signal: run.signal, body: body("A") });
  run.abort();
  await expect(one).rejects.toThrow("aborted");
  await expect(calls.follow(() => Promise.reject(new Error("no network")))(ACT_ROUTE, { method: "POST", body: "{}" })).rejects.toThrow("no network");
  expect(send).toHaveBeenCalledTimes(1);
  expect(calls.get()).toEqual([]);
});

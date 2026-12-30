// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { callOf, done, reply, say } from "../../../test/chat-page";
import { NO_VIEWS } from "../../../test/chat-reads";
import { fakeFetch, json } from "../../../test/fake-fetch";
import { question, setWithPages } from "../../../test/question-set-builder";
import { openSession, type Session } from "../../client/session";
import { readChatRequest, type ChatTurnMessage } from "../../domain/chat/request";
import type { SourceName } from "../../domain/chat/sources";
import type { ChatState } from "../../domain/chat/tool";
import type { DataChoice } from "./chat-settings";
import { useChat } from "./useChat";
import { useSources } from "./useSources";

// A property of the sources (slice 13 Task 14): after any order of switch changes and calls, no request holds a value that came
// from a source that is off, or from an earlier time that it was on. All values are made up. Each one names its source, its
// subject, and the number of the share at the time of the read. The model of this test copies each value that it sees into the
// arguments of its next calls, also with a tool name that it made up. Its replies hold no value, because replies stay.

const VALUE = /value-(scheme|case|submission)-(\d+)-(\d+)-end/g;
const SET = setWithPages([question("Known")]);
const TOOLS = ["read_open_scheme", "find_scheme", "search_scheme", "read_question_set", "read_case", "read_case_answers", "read_submission", "read_submission_facts"];

// A small generator, so that a failure comes back with its seed.
function generator(seed: number) {
  let state = seed + 1;
  return (below: number): number => {
    state = (Math.imul(state ^ (state >>> 15), 2246822519) + 374761393) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) % below;
  };
}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function play(seed: number): Promise<{ requests: number; seen: Set<string>; stripped: number }> {
  const next = generator(seed);
  const subject = { scheme: 11, case: 21, submission: 31 };
  let data: DataChoice = next(4) === 0 ? "hide" : "real";
  const found: string[] = [];
  const seen = new Set<string>();
  let requests = 0;
  let stripped = 0;
  let lastId = 0;

  const fake = fakeFetch(async (url, init) => {
    if (!url.endsWith("/api/chat")) {
      await wait(next(4));
      if (url.includes("/questionsets/")) return json(200, SET);
      return json(404, {});
    }
    requests += 1;
    const body = String(init.body);
    const shares = hook.result.current.sources.now();
    for (const [value, source, id, share] of body.matchAll(VALUE)) {
      const name = source as SourceName;
      seen.add(name);
      // A result about an earlier scheme stays while the scheme source stays on (Task 13).
      if (shares[name] !== Number(share) || (name !== "scheme" && subject[name] !== Number(id))) found.push(`seed ${seed}, request ${requests}: ${value}`);
      if (data === "hide" && name === "submission") found.push(`seed ${seed}, request ${requests}: ${value} with hidden data`);
    }
    const parsed = readChatRequest(JSON.parse(body));
    if (!parsed.ok) found.push(`seed ${seed}, request ${requests}: the request is not correct`);
    const messages = (JSON.parse(body) as { messages: ChatTurnMessage[] }).messages;
    stripped += messages.filter((message) => message.role === "assistant" && message.calls?.some((call) => call.arguments === "{}")).length;
    await wait(next(4));
    if (next(4) === 0) return reply(say("Made-up reply."), done());
    const copied = [...new Set([...body.matchAll(VALUE)].map(([value]) => value))].join(" ") || "nothing";
    const calls = Array.from({ length: 1 + next(3) }, () => {
      lastId += 1;
      const tool = next(12) === 0 ? copied.slice(0, 60).replace(/ /g, "_") : TOOLS[next(TOOLS.length)];
      return callOf(`c${lastId}`, tool, next(4) === 0 ? {} : { text: copied, ...(next(2) === 0 ? { note: lastId } : {}) });
    });
    return reply(done(...calls));
  });

  const session = { ...openSession({ mode: "own", environment: "dev", accountId: 7, userId: 42 }), signOut: () => undefined } as unknown as Session;
  const loop = { addChat: () => undefined, dropChat: () => undefined, setDraft: () => undefined };
  const dataNow = () => data;
  const hook = renderHook(() => {
    const sources = useSources(() => ({ schemeId: subject.scheme, caseId: subject.case, submissionId: String(subject.submission) }));
    const state = (): ChatState => {
      const shares = sources.now();
      const value = (name: SourceName) => `value-${name}-${subject[name]}-${shares[name]}-end`;
      const text = `Made-up line ${value("submission")}`;
      return {
        environment: "dev",
        scheme: { schemeId: 1, name: value("scheme"), version: "saved" },
        openId: 1,
        shares,
        openCase: {
          openId: `case-${subject.case}`, caseId: 5, records: 1, record: { caseRecordId: 6, schemeId: 1, riskGroupIds: [], values: { Status: value("case") } }, history: null, referrals: null,
          answers: { ok: true, answers: [{ questionName: "Known", value: value("case") }] }, client: { kind: "not-read", clientId: null }, notRead: [],
        },
        submission: {
          submission: { name: "made-up.txt", kind: "text", text, characters: text.length }, stage: "ready", decisions: [],
          mapping: { facts: [{ id: "F1", topic: "t", label: "Fact", value: value("submission"), source: "submission", quote: "q" }], dispositions: [] },
        },
      };
    };
    const chat = useChat({ session, fetch: fake.fetch, onSessionEnded: () => undefined, loop, mode: "fast", dataNow, state, openScheme: async () => false, viewsFor: () => NO_VIEWS });
    return { sources, chat };
  });

  const changes: (() => void)[] = [
    ...(["scheme", "case", "submission"] as const).flatMap((name) => [() => hook.result.current.sources.set(name, false), () => hook.result.current.sources.set(name, true)]),
    () => hook.result.current.sources.shareAll(["scheme", "case", "submission"]),
    () => hook.result.current.sources.shareAll(["scheme", "case", "submission"]),
    () => void (subject.case += 1),
    () => void (subject.submission += 1),
    () => void (subject.scheme += 1),
    () => void (data = next(3) === 0 ? "hide" : "real"),
    () => hook.result.current.chat.stop?.(),
    () => hook.result.current.chat.offer?.take(),
    ...Array.from({ length: 5 }, () => () => void hook.result.current.chat.send("Made-up message")),
  ];
  for (let step = 0; step < 60; step += 1) {
    await act(async () => {
      changes[next(changes.length)]();
      await wait(next(5));
    });
  }
  hook.unmount();
  expect(found).toEqual([]);
  return { requests, seen, stripped };
}

describe("the property of the sources", () => {
  it("holds for each order of changes and calls", async () => {
    const all = { requests: 0, stripped: 0, seen: new Set<string>() };
    for (let seed = 0; seed < 40; seed += 1) {
      const run = await play(seed);
      all.requests += run.requests;
      all.stripped += run.stripped;
      for (const name of run.seen) all.seen.add(name);
    }
    // The runs did reach the values of each source.
    expect(all.requests).toBeGreaterThan(200);
    expect(all.stripped).toBeGreaterThan(20);
    expect([...all.seen].sort()).toEqual(["case", "scheme", "submission"]);
  }, 60_000);
});

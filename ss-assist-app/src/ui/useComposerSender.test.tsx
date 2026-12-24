// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { OpenBase } from "./scheme-edit-proposal";
import type { LoopView } from "./useLoop";
import { useComposerSender, type ComposerSenderInput } from "./useComposerSender";

// The choice of the sender of the composer. Plan: docs/specs/doing/slice-13-chat-and-generation-plan.md, Task 9.
// The tests of each request loop prove what a sender does. These tests prove which one gets the message, and the note.

afterEach(cleanup);

const OPEN_SAVED = "Open the Saved version to make a change.";
const LOAD_AGAIN = "Load the scheme again before a new save.";
const UNREADABLE = "Assist could not read this question set, so it cannot make a change.";
const INGEST_TYPED_YES = "A typed yes does not confirm and does not accept a choice of Clef. Use the controls of each decision.";
const BUILD_TYPED = "A typed message does not confirm, and it does not change the build. Use the controls of the build.";

// The hook only compares and passes on the base, so the test needs no field of it.
const BASE = {} as OpenBase;

const NO_SCHEME: ComposerSenderInput["scheme"] = { status: "opening", isRetired: () => false };
const SAVED: ComposerSenderInput["scheme"] = {
  subject: { schemeId: 7, name: "Made-up scheme", version: "saved" },
  status: "opened",
  editBase: BASE,
  isRetired: () => false,
};
const PUBLISHED: ComposerSenderInput["scheme"] = { ...SAVED, subject: { schemeId: 7, name: "Made-up scheme", version: "published" } };
const RETIRED: ComposerSenderInput["scheme"] = { ...SAVED, isRetired: (base) => base === BASE };
const OPENING: ComposerSenderInput["scheme"] = { ...SAVED, status: "opening", editBase: undefined };
const NOT_READ: ComposerSenderInput["scheme"] = { ...SAVED, editBase: undefined };

type Kind = LoopView["kind"];

// Renders the hook, sends one message, and gives the note and a log of what happened, in order.
// With chat, the page has the chat.
async function choose(viewKind: Kind, { chat = false, ...input }: Partial<Omit<ComposerSenderInput, "viewKind" | "senders" | "setDraft" | "say">> & { chat?: boolean } = {}, text = "Add a page") {
  const log: string[] = [];
  const sender = (name: string) => async (message: string) => {
    log.push(`${name}: ${message}`);
  };
  const { result } = renderHook(() =>
    useComposerSender({
      viewKind,
      scheme: NO_SCHEME,
      rulesRead: false,
      statusProposal: false,
      buildOpen: false,
      caseOpen: false,
      changeScheme: false,
      changeCase: false,
      senders: {
        echo: sender("echo"),
        schemeEdit: sender("schemeEdit"),
        rules: sender("rules"),
        cases: sender("cases"),
        ...(chat ? { chat: sender("chat") } : {}),
      },
      setDraft: (draft) => log.push(`draft: ${draft}`),
      say: (speaker, message) => log.push(`${speaker}: ${message}`),
      ...input,
    }),
  );
  await result.current.onSend(text);
  return { log, note: result.current.note };
}

const receiverOf = (viewKind: Kind, input: Partial<ComposerSenderInput> = {}) =>
  renderHook(() =>
    useComposerSender({
      viewKind,
      scheme: SAVED,
      rulesRead: true,
      statusProposal: false,
      buildOpen: false,
      caseOpen: false,
      changeScheme: false,
      changeCase: false,
      senders: { echo: NO_SEND, schemeEdit: NO_SEND, rules: NO_SEND, cases: NO_SEND, chat: NO_SEND },
      setDraft: () => {},
      say: () => {},
      ...input,
    }),
  ).result.current.to;
const NO_SEND = async () => {};

// The views that do not change the choice of the open scheme.
const PLAIN_VIEWS: Kind[] = ["empty", "running", "failed", "proposal", "compare", "ingest", "export", "import", "endorsement-load", "usage"];

describe("useComposerSender, by the open scheme", () => {
  it.each(PLAIN_VIEWS)("sends to the echo loop with no scheme open, on the view %s", async (view) => {
    expect(await choose(view)).toEqual({ log: ["echo: Add a page"], note: undefined });
  });

  it.each(PLAIN_VIEWS)("sends a scheme edit with the Saved version open, on the view %s", async (view) => {
    expect(await choose(view, { scheme: SAVED })).toEqual({ log: ["schemeEdit: Add a page"], note: undefined });
  });

  it.each(PLAIN_VIEWS)("gives the note of the Published version, on the view %s", async (view) => {
    expect((await choose(view, { scheme: PUBLISHED })).note).toBe(OPEN_SAVED);
  });

  it("asks for a new load when the base is retired", async () => {
    expect((await choose("proposal", { scheme: RETIRED })).note).toBe(LOAD_AGAIN);
  });

  it("gives the note of the Published version before the note of a retired base", async () => {
    expect((await choose("proposal", { scheme: { ...RETIRED, subject: PUBLISHED.subject } })).note).toBe(OPEN_SAVED);
  });

  it.each(["opened", "failed"] as const)("says that the set is not readable when an open has no base, status %s", async (status) => {
    expect((await choose("proposal", { scheme: { ...NOT_READ, status } })).note).toBe(UNREADABLE);
  });

  it("gives no note while the scheme opens", async () => {
    expect((await choose("running", { scheme: OPENING })).note).toBeUndefined();
  });
});

describe("useComposerSender, on the rules view", () => {
  it.each([
    ["Saved", SAVED],
    ["Published", PUBLISHED],
    ["retired", RETIRED],
    ["not readable", NOT_READ],
  ])("sends a rules request with no note, with the scheme %s", async (_name, scheme) => {
    expect(await choose("rules", { scheme, rulesRead: true })).toEqual({ log: ["rules: Add a page"], note: undefined });
  });

  it("keeps the choice of the scheme while the rules are not read", async () => {
    expect(await choose("rules", { scheme: SAVED })).toEqual({ log: ["schemeEdit: Add a page"], note: undefined });
    expect((await choose("rules", { scheme: PUBLISHED })).note).toBe(OPEN_SAVED);
  });

  it("does not send a rules request from another view after the rules are read", async () => {
    expect((await choose("proposal", { scheme: SAVED, rulesRead: true })).log).toEqual(["schemeEdit: Add a page"]);
  });
});

describe("useComposerSender, on cases", () => {
  it.each(["find", "case"] as const)("sends a case request with no note, on the view %s", async (view) => {
    for (const scheme of [NO_SCHEME, SAVED, PUBLISHED, RETIRED, NOT_READ]) {
      expect(await choose(view, { scheme, rulesRead: true })).toEqual({ log: ["cases: Add a page"], note: undefined });
    }
  });

  it("sends a case request with no note while a status proposal shows", async () => {
    expect(await choose("proposal", { scheme: PUBLISHED, statusProposal: true })).toEqual({ log: ["cases: Add a page"], note: undefined });
  });

  it("leaves a typed yes to the case request, which has its own reply", async () => {
    expect((await choose("proposal", { statusProposal: true }, "yes")).log).toEqual(["cases: yes"]);
  });
});

describe("useComposerSender, on the submission view", () => {
  it.each(["yes", "OK", "go ahead"])("gives the fixed reply to a typed %s and calls no sender", async (text) => {
    expect(await choose("ingest", { scheme: SAVED }, text)).toEqual({
      log: ["draft: ", `you: ${text}`, `assist: ${INGEST_TYPED_YES}`],
      note: undefined,
    });
  });

  it("gives a typed yes to the sender on another view", async () => {
    expect((await choose("proposal", { scheme: SAVED }, "yes")).log).toEqual(["schemeEdit: yes"]);
  });
});

describe("useComposerSender, with a build", () => {
  const reply = ["draft: ", "you: Add a page", `assist: ${BUILD_TYPED}`];

  it("gives the fixed reply to each message on the build view", async () => {
    expect(await choose("build", { buildOpen: true })).toEqual({ log: reply, note: undefined });
    expect(await choose("build")).toEqual({ log: reply, note: undefined });
  });

  it("gives the fixed reply on the import view of a build, with no note", async () => {
    expect(await choose("import", { buildOpen: true, scheme: PUBLISHED })).toEqual({ log: reply, note: undefined });
  });

  it("does not hold the message on another view", async () => {
    expect((await choose("empty", { buildOpen: true })).log).toEqual(["echo: Add a page"]);
  });
});

// Slice 13 Task 10. The chat gets the message on each view that has no loop of its own.
describe("useComposerSender, with the chat", () => {
  const SCHEMES: [string, ComposerSenderInput["scheme"]][] = [
    ["no scheme", NO_SCHEME],
    ["the Saved version", SAVED],
    ["the Published version", PUBLISHED],
    ["a retired base", RETIRED],
    ["an open in progress", OPENING],
    ["a set that is not readable", NOT_READ],
  ];

  it.each(SCHEMES)("sends to the chat with %s, and gives no note", async (_name, scheme) => {
    for (const view of PLAIN_VIEWS) {
      expect(await choose(view, { chat: true, scheme })).toEqual({ log: ["chat: Add a page"], note: undefined });
    }
  });

  // Slice 13 Task 14. The chat can read the open case when the person shares it.
  it("sends to the chat also while a case is open", async () => {
    for (const [, scheme] of SCHEMES)
      for (const view of PLAIN_VIEWS) expect(await choose(view, { chat: true, caseOpen: true, scheme })).toEqual({ log: ["chat: Add a page"], note: undefined });
  });

  // Temporary until Task 17.
  it("sends to the chat on the case view, and a case request when the person chose it", async () => {
    const open = { chat: true, caseOpen: true, chatNote: "Synthetic reason." };
    expect(await choose("case", open)).toEqual({ log: ["chat: Add a page"], note: "Synthetic reason." });
    expect(await choose("case", { ...open, changeCase: true })).toEqual({ log: ["cases: Add a page"], note: undefined });
    // With no open case, there is nothing to ask about.
    expect((await choose("case", { ...open, caseOpen: false })).log).toEqual(["cases: Add a page"]);
    expect((await choose("case", { caseOpen: true })).log).toEqual(["cases: Add a page"]);
  });

  it("keeps the senders of the rules view, the cases, and the build", async () => {
    expect((await choose("rules", { chat: true, scheme: SAVED, rulesRead: true })).log).toEqual(["rules: Add a page"]);
    expect((await choose("find", { chat: true })).log).toEqual(["cases: Add a page"]);
    expect((await choose("proposal", { chat: true, statusProposal: true })).log).toEqual(["cases: Add a page"]);
    expect((await choose("build", { chat: true, buildOpen: true })).log[2]).toBe(`assist: ${BUILD_TYPED}`);
  });

  // Temporary until Task 16.
  it("sends a scheme edit when the person chose it, with the notes of today", async () => {
    const change = { chat: true, changeScheme: true };
    for (const view of PLAIN_VIEWS) expect(await choose(view, { ...change, scheme: SAVED })).toEqual({ log: ["schemeEdit: Add a page"], note: undefined });
    expect(await choose("proposal", { ...change, scheme: RETIRED })).toEqual({ log: ["echo: Add a page"], note: LOAD_AGAIN });
    expect((await choose("ingest", { ...change, scheme: SAVED }, "yes")).log[2]).toBe(`assist: ${INGEST_TYPED_YES}`);
  });

  it("stays with the chat when no scheme edit is possible", async () => {
    for (const scheme of [NO_SCHEME, PUBLISHED, OPENING, NOT_READ]) {
      expect(await choose("proposal", { chat: true, changeScheme: true, scheme })).toEqual({ log: ["chat: Add a page"], note: undefined });
    }
  });

  it("gives the fixed reply to a typed yes on the submission view", async () => {
    expect((await choose("ingest", { chat: true, scheme: SAVED }, "yes")).log[2]).toBe(`assist: ${INGEST_TYPED_YES}`);
  });

  // Slice 13 Task 11. The data choice stops the chat only.
  it("gives the note of the chat only when the chat gets the message", async () => {
    const wait = { chat: true, chatNote: "Synthetic reason." };
    for (const view of PLAIN_VIEWS) expect((await choose(view, { ...wait, scheme: SAVED })).note).toBe("Synthetic reason.");
    expect((await choose("proposal", { ...wait, scheme: SAVED, changeScheme: true })).note).toBeUndefined();
    expect((await choose("rules", { ...wait, scheme: SAVED, rulesRead: true })).note).toBeUndefined();
    expect((await choose("find", wait)).note).toBeUndefined();
    expect((await choose("build", { ...wait, buildOpen: true })).note).toBeUndefined();
    expect((await choose("empty", { chatNote: "Synthetic reason." })).note).toBeUndefined();
  });
});

// Slice 13 Task 15. A tool of the chat opened the view, so the conversation goes on there.
describe("a view that the chat opened", () => {
  it.each<[Kind, string]>([
    ["rules", "rules"],
    ["find", "cases"],
  ])("sends to the chat on the %s view, and to its requests in words when the person opened it", async (kind, sender) => {
    const input = { scheme: SAVED, rulesRead: true };
    expect((await choose(kind, { ...input, chat: true, byChat: true })).log).toEqual(["chat: Add a page"]);
    expect((await choose(kind, { ...input, chat: true })).log).toEqual([`${sender}: Add a page`]);
    expect((await choose(kind, { ...input, byChat: true })).log).toEqual([`${sender}: Add a page`]);
  });
});

describe("the name of the receiver", () => {
  it("says who gets the message when it is not the chat, or when the chat opened the view", () => {
    expect(receiverOf("rules")).toBe("rules request");
    expect(receiverOf("rules", { byChat: true })).toBe("chat");
    expect(receiverOf("find")).toBe("case request");
    expect(receiverOf("proposal", { changeScheme: true })).toBe("scheme change");
    expect(receiverOf("case", { caseOpen: true, changeCase: true })).toBe("case request");
    expect(receiverOf("compare", { byChat: true })).toBe("chat");
    expect(receiverOf("build")).toBe("no one");
    for (const view of PLAIN_VIEWS) expect(receiverOf(view)).toBeUndefined();
    expect(receiverOf("rules", { senders: { echo: NO_SEND, schemeEdit: NO_SEND, rules: NO_SEND, cases: NO_SEND } })).toBeUndefined();
  });
});

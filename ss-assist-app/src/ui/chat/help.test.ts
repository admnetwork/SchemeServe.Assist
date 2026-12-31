import { describe, expect, it } from "vitest";
import loopText from "../../jobs/useLoop.ts?raw";
import { HELP, HELP_TOPICS } from "../../domain/chat/help";
import { callFor, portsWith } from "../../../test/chat-reads";
import { runCall } from "../../domain/chat/registry";
import { CHAT_TEXT } from "./useChat";
import type { LoopView } from "../useLoop";

// The help of the chat against the page (slice 13 Task 22). src/domain has no import of the page, so this test ties the two.

// A run that goes on and a run that failed are states of another view, so they have no help text.
const STATES: ReadonlySet<LoopView["kind"]> = new Set(["running", "failed"]);
const KINDS = [...new Set([...loopText.slice(loopText.indexOf("export type LoopView")).split(";\n\n")[0]!.matchAll(/\| \{ kind: "([a-z-]+)"/g)].map(([, kind]) => kind as LoopView["kind"]))];
// The page takes the words about the two versions of a scheme from the domain, because the chat uses them too.
const PAGE = Object.values(import.meta.glob<string>(["../**/*.{ts,tsx}", "!../**/*.test.{ts,tsx}", "../../domain/scheme-version.ts"], { query: "?raw", import: "default", eager: true })).join("\n");

// A name stands on the page as a string, or as the text of an element. A colon can follow it, as in "Can see: ".
const isOnPage = (name: string) => new RegExp(`(?:["'\`>]|^\\s*)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:["'\`<:]|\\s*$)`, "m").test(PAGE);
const NAMES = HELP_TOPICS.flatMap((topic) => {
  const { what, where, person = "" } = HELP[topic];
  return [...`${what} ${where} ${person}`.matchAll(/"([^"]+)"/g)].map(([, name]) => [topic, name!] as const);
});

describe("the views", () => {
  it("finds the views of the page", () => {
    expect(KINDS.length).toBeGreaterThan(14);
    expect(KINDS).toContain("personal");
  });

  it.each(KINDS.filter((kind) => !STATES.has(kind)))("%s has a help text", (kind) => {
    expect(HELP_TOPICS.filter((topic) => HELP[topic].views.includes(kind))).toHaveLength(1);
  });

  it("names no view that the page does not have", () => {
    expect(HELP_TOPICS.flatMap((topic) => [...HELP[topic].views]).filter((view) => !KINDS.includes(view as LoopView["kind"]))).toEqual([]);
  });
});

describe("the names of buttons and parts", () => {
  it("finds a name that is there, and not one that is not", () => {
    expect([isOnPage("Compare versions"), isOnPage("Publish this scheme now")]).toEqual([true, false]);
  });

  it.each(NAMES)("%s: the page has %s", (_topic, name) => {
    expect(isOnPage(name)).toBe(true);
  });
});

// The log and the chat give the same cause for a code. The chat speaks to the person, and the log speaks of the person.
it.each(["refused", "failed", "no-binding"] as const)("gives the cause of %s in the words of the chat", async (code) => {
  const line = { at: 0, action: "chat", stage: "reply", code } as const;
  const { text } = await runCall(callFor("read_session_log", {}), { environment: "dev" }, { ...portsWith({}), log: () => ({ lines: [line], dropped: 0 }) });
  expect(text).toContain(CHAT_TEXT.errors[code].split(". ")[0]!.replace(/\.$/, ""));
});

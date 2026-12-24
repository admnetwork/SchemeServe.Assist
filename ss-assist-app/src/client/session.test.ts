import { describe, expect, it } from "vitest";
import { openSession, StaleSessionError, type SessionMode } from "./session";
import type { EnvironmentName } from "./environments";

describe("openSession", () => {
  it("builds the identity from the environment table", () => {
    const state = openSession({ mode: "own", environment: "labs", accountId: 7, userId: 42 });
    expect(state.identity).toMatchObject({
      mode: "own",
      environment: "labs",
      base: "https://api.labs.schemeserve.com",
      accountId: 7,
      userId: 42,
      readOnly: false,
    });
    expect(Object.isFrozen(state.identity)).toBe(true);
  });

  // Slice 13 Task 1: only the own login on live is read-only.
  it.each<[SessionMode, EnvironmentName, boolean]>([
    ["cookie", "dev", false],
    ["cookie", "labs", false],
    ["cookie", "beta", false],
    ["cookie", "live", false],
    ["own", "dev", false],
    ["own", "labs", false],
    ["own", "beta", false],
    ["own", "live", true],
  ])("gives a %s session on %s readOnly %s", (mode, environment, readOnly) => {
    expect(openSession({ mode, environment, accountId: 7, userId: 42 }).identity.readOnly).toBe(readOnly);
  });

  it("gives each session a new revision", () => {
    const a = openSession({ mode: "own", environment: "dev", accountId: 7, userId: 42 });
    const b = openSession({ mode: "own", environment: "dev", accountId: 7, userId: 42 });
    expect(b.identity.revision).toBeGreaterThan(a.identity.revision);
    expect(() => b.assertCurrent(a.identity)).toThrow(StaleSessionError);
  });

  it("accepts the current identity and refuses it after the end", () => {
    const state = openSession({ mode: "own", environment: "dev", accountId: 7, userId: 42 });
    expect(() => state.assertCurrent(state.identity)).not.toThrow();
    expect(() => state.assertCurrent({ ...state.identity })).not.toThrow();
    expect(() => state.assertCurrent({ ...state.identity, accountId: 8 })).toThrow(StaleSessionError);
    state.end();
    expect(state.current()).toBeUndefined();
    expect(() => state.assertCurrent(state.identity)).toThrow(StaleSessionError);
  });
});

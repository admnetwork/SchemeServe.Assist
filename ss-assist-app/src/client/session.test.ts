import { describe, expect, it } from "vitest";
import { openSession, StaleSessionError } from "./session";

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

  it("makes live read-only", () => {
    expect(openSession({ mode: "own", environment: "live", accountId: 7, userId: 42 }).identity.readOnly).toBe(true);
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

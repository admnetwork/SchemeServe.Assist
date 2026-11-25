import { describe, expect, it } from "vitest";
import { bindToken, tokenOf } from "./token-access";
import { openSession, type Session } from "./session";

// Every UI file, read as text.
const uiFiles = import.meta.glob<string>("../ui/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

describe("token access", () => {
  it("gives the bound token only through tokenOf", () => {
    const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
    const session: Session = { ...state, signOut: () => {} };
    expect(tokenOf(session)).toBeUndefined();
    bindToken(session, () => "t-1");
    expect(tokenOf(session)).toBe("t-1");
    expect(JSON.stringify(session)).not.toContain("t-1");
  });

  it("is not imported by UI code", () => {
    expect(Object.keys(uiFiles).length).toBeGreaterThan(0);
    for (const [file, source] of Object.entries(uiFiles)) {
      expect(source, file).not.toMatch(/token-access/);
    }
  });
});

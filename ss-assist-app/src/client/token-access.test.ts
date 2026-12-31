import { describe, expect, it } from "vitest";
import { bindToken, tokenOf } from "./token-access";
import { openSession, type Session } from "./session";
import { tokenViolations } from "../../test/import-check";

// Every UI file and every job file, read as text.
const files = import.meta.glob<string>("../{ui,jobs}/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

describe("token access", () => {
  it("gives the bound token only through tokenOf", () => {
    const state = openSession({ mode: "cookie", environment: "dev", accountId: 7, userId: 42 });
    const session: Session = { ...state, signOut: () => {} };
    expect(tokenOf(session)).toBeUndefined();
    bindToken(session, () => "t-1");
    expect(tokenOf(session)).toBe("t-1");
    expect(JSON.stringify(session)).not.toContain("t-1");
  });

  it("finds a job file that uses it", () => {
    const bad = 'import { tokenOf } from "../client/token-access";';
    expect(tokenViolations({ "../jobs/export/useExport.ts": bad, "../jobs/off.ts": "export const off = true;" })).toEqual(["../jobs/export/useExport.ts"]);
  });

  it("is not imported by UI code or job code", () => {
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["../ui/App.tsx", "../jobs/off.ts"]));
    expect(tokenViolations(files)).toEqual([]);
  });
});

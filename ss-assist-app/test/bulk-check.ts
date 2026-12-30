import { openSession, type Session, type SessionMode } from "../src/client/session";
import { bindToken } from "../src/client/token-access";
import type { EnvironmentName } from "../src/domain/environments";
import type { GeneratedAnswers, Verdict } from "../src/domain/synthetic/answers";
import type { MadeSet } from "../src/domain/synthetic/make-sets";

// A made-up answer set for the tests of the bulk check. It has only the parts that the check reads.
export function madeSet(number: number, verdict: Verdict = "valid", over: Partial<GeneratedAnswers> = {}): MadeSet {
  const answers: GeneratedAnswers = {
    verdict,
    answers: [{ questionName: "BuildingSum", value: `${number}000` }],
    blank: [],
    unfilled: [],
    fixedIssues: [],
    fixedNotes: [],
    failures: verdict === "invalid" ? [{ name: "BuildingSum", problem: "fails", rule: "number", detail: null }] : [],
    stable: true,
    stop: null,
    passes: 1,
    changing: [],
    ...over,
  };
  return { number, answers } as unknown as MadeSet;
}

// A session with a synthetic token. UI code and its tests do not import token-access.ts, so the helper is here.
export function sessionOf(mode: SessionMode = "cookie", environment: EnvironmentName = "dev", canRefresh = true) {
  const state = openSession({ mode, environment, accountId: 7, userId: 42 });
  const session: Session = { ...state, signOut: () => state.end(), ...(canRefresh ? { refresh: async () => true } : {}) };
  bindToken(session, () => "t-1");
  return { session, end: () => state.end() };
}

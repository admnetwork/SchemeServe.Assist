import { hashOf } from "./input";

// The verdicts of a reader on the replies of E7 (slice 13 Task 18). verdicts.json is in the folder of the run.

// reply is the fingerprint of the reply that the reader read, and question is what the reader answered. So a verdict never counts for
// another reply or another question.
export type Verdict = Readonly<{ id: string; run: number; check: string; question: string; reply: string; verdict: "pass" | "fail"; reason: string; by: string }>;
// One check that waits for a reader. The reader sets verdict, reason, and by.
export type OpenVerdict = Readonly<{ id: string; run: number; check: string; question: string; reply: string; verdict: ""; reason: ""; by: "" }>;

export const replyPrint = ({ input, text }: Readonly<{ input: string; text: string }>): string => hashOf(JSON.stringify([input, text]));
export const verdictKey = ({ id, run, check, question, reply }: Pick<Verdict, "id" | "run" | "check" | "question" | "reply">): string => JSON.stringify([id, run, check, question, reply]);

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

// Read verdicts.json. An entry with an empty verdict is still open, so a reader can fill in to-read.json step by step. An error stops the
// score, so that a wrong file is never a pass.
export function loadVerdicts(text: string | undefined): Verdict[] {
  if (text === undefined) return [];
  const stop = (problem: string): never => {
    throw new Error(`verdicts.json is not correct: ${problem}.`);
  };
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    return stop("it is not JSON");
  }
  if (!Array.isArray(list)) return stop("it is not a list");
  const read = new Map<string, Verdict>();
  for (const [at, item] of (list as unknown[]).entries()) {
    const { id, run, check, question, reply, verdict, reason, by } = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    if (!isText(id) || typeof run !== "number" || !isText(check) || !isText(question) || !isText(reply)) return stop(`entry ${at + 1} needs id, run, check, question, and reply`);
    if (verdict === "") continue;
    const name = `${id} run ${run}, "${check}"`;
    if (verdict !== "pass" && verdict !== "fail") return stop(`the verdict of ${name} must be pass or fail`);
    if (!isText(reason) || /[\r\n]/.test(reason)) return stop(`${name} needs a reason in one line`);
    if (!isText(by)) return stop(`${name} needs the name of the reader in by`);
    const one: Verdict = { id, run, check, question, reply, verdict, reason, by };
    const earlier = read.get(verdictKey(one));
    if (earlier !== undefined && earlier.verdict !== verdict) return stop(`${name} has two different verdicts`);
    read.set(verdictKey(one), one);
  }
  return [...read.values()];
}

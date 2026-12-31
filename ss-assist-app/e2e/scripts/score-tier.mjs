// The score of live runs of a corpus entry against its answer key (Nic, 2026-12-31). A full signature differs in each run,
// so it cannot say if a run is good. The key says which answer each question must get.
//
// key.json: { "answers": { "<name>": { "value": "24 months", "state": "agreed" | "open", "note"?: "…" } } }
// agreed: Heron and Assist agree, or a person decided. open: a person must decide, so the score shows it and counts nothing.
//
// A question that Assist asks the person is never wrong. A wrong value that goes in the body with no question is.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { corpusDirOf, realCorpusDirOf } from "./corpus-dirs.mjs";

export const KEY_FILE = "key.json";
const USAGE = "Usage: pnpm e2e:score <entry-id> --runs <folder of the run-<n> folders> [--from <n>]";

// The value in one form: no time of day, one form of a number, and no difference of case, commas, or spaces.
export function normal(value) {
  const text = String(value ?? "").trim().replace(/[T ]00:00:00$/u, "");
  if (/^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/u.test(text)) return String(Number(text.replace(/,/gu, "")));
  return text.toLowerCase().replace(/[\s,]+/gu, " ").replace(/\.+$/u, "").trim();
}

export function parseKey(json) {
  const answers = json?.answers;
  if (typeof answers !== "object" || answers === null || Array.isArray(answers)) throw new Error(`${KEY_FILE} has no answers.`);
  for (const [name, item] of Object.entries(answers)) {
    if (typeof item?.value !== "string" || !["agreed", "open"].includes(item.state)) throw new Error(`${KEY_FILE}: ${name} needs a text value, and the state agreed or open.`);
  }
  return answers;
}

// The decision that asks for the answer. A signature names a decision by its question, or by a list of questions. A name of
// a composite question or its part covers the parts.
function decisionOf(signature, name) {
  return signature.decisions.find((decision) => decision.name.split(", ").some((own) => own === name || name.startsWith(`${own}_`)));
}

// right: the body or the proposal has the value. asked: the person must answer. proposed: another value waits for the
// person's accept. wrong: another value, or no value, is in the body, and no
// decision asks for it. The fact can still be in the list of facts with an issue.
export function resultOf(signature, name, wanted) {
  const decision = decisionOf(signature, name);
  const sent = signature.body.find((answer) => answer.name === name);
  const value = decision?.value ?? sent?.value ?? "";
  if (normal(value) === normal(wanted)) return { result: "right", value };
  if (decision === undefined) return { result: "wrong", value, source: sent?.source ?? null };
  return { result: decision.value === null || decision.value === undefined ? "asked" : "proposed", value };
}

export function scoreOf(key, signature) {
  const rows = Object.entries(key).map(([name, item]) => ({ name, wanted: item.value, state: item.state, ...resultOf(signature, name, item.value) }));
  const agreed = rows.filter((row) => row.state === "agreed");
  const count = (result) => agreed.filter((row) => row.result === result).length;
  return { total: agreed.length, right: count("right"), asked: count("asked"), proposed: count("proposed"), wrong: agreed.filter((row) => row.result === "wrong"), open: rows.filter((row) => row.state === "open") };
}

export function reportOf(entryId, runs) {
  const lines = [`Score of ${entryId}: ${runs.length} ${runs.length === 1 ? "run" : "runs"}.`];
  for (const { name, score } of runs) {
    lines.push(`${name}: ${score.right} of ${score.total} right, ${score.asked} asked, ${score.proposed} with another proposal, ${score.wrong.length} wrong in the body.`);
    for (const row of score.wrong) lines.push(`  WRONG ${row.name}: "${row.value}" (${row.source ?? "no answer"}), the key says "${row.wanted}".`);
  }
  const open = runs[0]?.score.open ?? [];
  if (open.length > 0) lines.push(`Not counted, because a person must decide: ${open.map((row) => row.name).join(", ")}.`);
  return lines.join("\n");
}

export function parseScoreArgs(args) {
  const [entryId, ...rest] = args;
  if (entryId === undefined || entryId.startsWith("-")) throw new Error(USAGE);
  const given = new Map();
  for (let at = 0; at < rest.length; at += 2) {
    if (!["--runs", "--from"].includes(rest[at]) || rest[at + 1] === undefined) throw new Error(USAGE);
    given.set(rest[at], rest[at + 1]);
  }
  const from = Number(given.get("--from") ?? 1);
  if (!given.has("--runs") || !Number.isSafeInteger(from) || from < 1) throw new Error(USAGE);
  return { entryId, runs: given.get("--runs"), from };
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

// Exit 0: no wrong answer. 1: a wrong answer, or a run that is not complete. 2: the score did not run.
export function mainScore({ args, env, corpusDir, gitCommonDir, cwd, log, error }) {
  try {
    const { entryId, runs: folder, from } = parseScoreArgs(args);
    const { dir } = corpusDirOf({ entryId, env, syntheticDir: corpusDir, realDir: () => realCorpusDirOf(gitCommonDir()) });
    const keyPath = join(dir, entryId, KEY_FILE);
    if (!existsSync(keyPath)) throw new Error(`${entryId} has no ${KEY_FILE}.`);
    const key = parseKey(readJson(keyPath));
    const root = resolve(cwd, folder);
    const names = readdirSync(root).filter((name) => /^run-\d+$/u.test(name) && Number(name.slice(4)) >= from).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
    if (names.length === 0) throw new Error(`No run folder from run-${from} in ${root}.`);
    const complete = names.filter((name) => existsSync(join(root, name, "signature.json")) && readJson(join(root, name, "run.json")).complete === true);
    const missing = names.filter((name) => !complete.includes(name));
    const scored = complete.map((name) => ({ name, score: scoreOf(key, readJson(join(root, name, "signature.json"))) }));
    log(reportOf(entryId, scored));
    if (missing.length > 0) log(`Not scored, because the run is not complete: ${missing.join(", ")}.`);
    return missing.length > 0 || scored.some(({ score }) => score.wrong.length > 0) ? 1 : 0;
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 2;
  }
}

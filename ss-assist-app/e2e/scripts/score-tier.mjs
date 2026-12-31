// The score of live runs of a corpus entry against its answer key (Nic, 2026-12-31). A full signature differs in each run,
// so it cannot say if a run is good. The key says which answer each question must get.
//
// key.json: { "answers": { "<name>": { "value": "24 months", "state": "agreed" | "ask" | "open", "note"?: "…" } } }
// agreed: Heron and Assist agree, or a person decided. ask: the submission does not give the answer, so Assist must ask the
// person, and value is only for the reader. open: a person must decide, so the score shows it and counts nothing.
//
// A question that Assist asks the person is never wrong. A wrong value that goes in the body with no question is.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { corpusDirOf, realCorpusDirOf } from "./corpus-dirs.mjs";

export const KEY_FILE = "key.json";
const USAGE = "Usage: pnpm e2e:score <entry-id> --runs <folder of the run-<n> folders> [--from <n>]";

// The value in one form: no time of day, no thousands commas, no zeros at the end of a decimal, and no difference of case,
// commas, or spaces. It stays text, so a phone number keeps its first zero and a long number keeps each digit.
export function normal(value) {
  const text = String(value ?? "").trim().replace(/[T ]00:00:00$/u, "");
  const number = /^(-?(?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d+))?$/u.exec(text);
  if (number !== null) {
    const decimal = (number[2] ?? "").replace(/0+$/u, "");
    return number[1].replace(/,/gu, "") + (decimal === "" ? "" : `.${decimal}`);
  }
  return text.toLowerCase().replace(/[\s,]+/gu, " ").replace(/\.+$/u, "").trim();
}

export function parseKey(json) {
  const answers = json?.answers;
  if (typeof answers !== "object" || answers === null || Array.isArray(answers)) throw new Error(`${KEY_FILE} has no answers.`);
  for (const [name, item] of Object.entries(answers)) {
    if (typeof item?.value !== "string" || !["agreed", "ask", "open"].includes(item.state)) throw new Error(`${KEY_FILE}: ${name} needs a text value, and the state agreed, ask, or open.`);
    // An empty value would also be right for a name that no question has.
    if (item.state === "agreed" && item.value.trim() === "") throw new Error(`${KEY_FILE}: ${name} is agreed, so it needs a value that is not empty.`);
  }
  return answers;
}

// The parts of a composite answer (PART_LABELS of src/domain/ingest/manual-rows.ts, and the copy of an email).
const PARTS = "AddressLine1|AddressLine2|TownCity|County|Postcode|Registration|taxOfficeNumber|employersReferenceNumber|Title|Firstname|Surname|Email|ConfirmEmail|Password";
const PART = new RegExp(`^(.+)_(?:${PARTS})(_Row#?\\d+)?$`, "u");

// What the decisions of the signature say about an answer: { value } is a value that waits for the person's accept, { value:
// null } is a question with no value yet, and undefined is no decision. A signature names a decision by its question, by a
// list of questions, or by the label of its fact, and then its picks name the questions. The decision of a composite
// question asks for each part, but its value is not the value of a part.
function waitingFor(signature, name) {
  const picksOf = (own) => signature.decisions.flatMap((decision) => decision.answers ?? []).filter((answer) => answer.name === own && answer.state === "open");
  const asks = (own) => signature.decisions.filter((decision) => (decision.answers ?? []).length === 0 && decision.name.split(", ").includes(own));
  const exact = [...picksOf(name), ...asks(name)];
  if (exact.length > 0) {
    // Two different values leave the choice to the person.
    const values = [...new Set(exact.flatMap(({ value }) => (value === null ? [] : [value])))];
    return { value: values.length === 1 ? values[0] : null };
  }
  const part = PART.exec(name);
  if (part === null) return undefined;
  const whole = `${part[1]}${part[2] ?? ""}`;
  // The question can wait for another part only, so a part that the body has is not asked.
  const sent = signature.body.some((answer) => answer.name === name && normal(answer.value) !== "");
  return !sent && picksOf(whole).length + asks(whole).length > 0 ? { value: null } : undefined;
}

// right: the body has the value, or a proposal has it (waits: the person did not accept it yet). asked: the person must
// answer. proposed: another value waits for the person's accept. wrong: the body has another value, or none, and no decision
// asks for it. The fact can still be in the list of facts with an issue.
export function resultOf(signature, name, wanted) {
  const sent = signature.body.find((answer) => answer.name === name);
  const waiting = waitingFor(signature, name);
  if (waiting === undefined) {
    const value = sent?.value ?? "";
    return normal(value) === normal(wanted) ? { result: "right", value } : { result: "wrong", value, source: sent?.source ?? null };
  }
  if (waiting.value === null) return normal(sent?.value) === normal(wanted) ? { result: "right", value: sent.value } : { result: "asked", value: "" };
  return normal(waiting.value) === normal(wanted) ? { result: "right", value: waiting.value, waits: true } : { result: "proposed", value: waiting.value };
}

// Assist must ask: a decision waits for the person, with a proposal or with none. An answer that goes out with no decision is
// wrong, also when it is the value of the key by chance.
function askedOf(signature, name) {
  const waiting = waitingFor(signature, name);
  if (waiting !== undefined) return { result: "asked", value: waiting.value ?? "" };
  const sent = signature.body.find((answer) => answer.name === name);
  return { result: "wrong", value: sent?.value ?? "", source: sent?.source ?? null };
}

export function scoreOf(key, signature) {
  const rows = Object.entries(key).map(([name, item]) => ({
    name,
    wanted: item.state === "ask" ? "Assist must ask" : item.value,
    state: item.state,
    ...(item.state === "ask" ? askedOf(signature, name) : resultOf(signature, name, item.value)),
  }));
  const of = (result) => rows.filter((row) => row.state !== "open" && row.result === result);
  return {
    total: rows.filter((row) => row.state !== "open").length,
    right: of("right").length,
    waits: of("right").filter((row) => row.waits === true).length,
    asked: of("asked").length,
    proposed: of("proposed"),
    wrong: of("wrong"),
    open: rows.filter((row) => row.state === "open"),
  };
}

export function reportOf(entryId, runs) {
  const lines = [`Score of ${entryId}: ${runs.length} ${runs.length === 1 ? "run" : "runs"}.`];
  for (const { name, score } of runs) {
    lines.push(`${name}: ${score.right} of ${score.total} right (${score.waits} wait for the person's accept), ${score.asked} asked, ${score.proposed.length} with another proposal, ${score.wrong.length} wrong or missing in the body.`);
    for (const row of score.wrong) lines.push(`  WRONG ${row.name}: ${row.value === "" ? "no answer" : `"${row.value}" (${row.source ?? "no source"})`}, the key says "${row.wanted}".`);
    for (const row of score.proposed) lines.push(`  PROPOSED ${row.name}: "${row.value}", the key says "${row.wanted}".`);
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

const readJson = (path) => {
  if (!existsSync(path)) throw new Error(`There is no ${path}.`);
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`${path} is not valid JSON.`);
  }
};

// The signature of a complete run of this entry, or null for a run that is not complete.
function signatureIn(folder, entryId) {
  const run = readJson(join(folder, "run.json"));
  if (run?.version !== 1) throw new Error(`The run.json of ${folder} has an unknown version.`);
  if (run.entry !== entryId) throw new Error(`${folder} holds a run of ${run.entry}, not of ${entryId}.`);
  if (run.complete !== true) return null;
  const signature = readJson(join(folder, "signature.json"));
  if (!Array.isArray(signature?.decisions) || !Array.isArray(signature.body)) throw new Error(`The signature.json of ${folder} is not a signature.`);
  return signature;
}

// Exit 0: no wrong answer. 1: a wrong answer, or a run that is not complete. 2: the score did not run.
export function mainScore({ args, env, corpusDir, gitCommonDir, cwd, log, error }) {
  try {
    const { entryId, runs: folder, from } = parseScoreArgs(args);
    const { dir } = corpusDirOf({ entryId, env, syntheticDir: corpusDir, realDir: () => realCorpusDirOf(gitCommonDir()) });
    const keyPath = join(dir, entryId, KEY_FILE);
    if (!existsSync(keyPath)) throw new Error(`${entryId} has no ${KEY_FILE}.`);
    const key = parseKey(readJson(keyPath));
    if (!Object.values(key).some((item) => item.state !== "open")) throw new Error(`${KEY_FILE} of ${entryId} has only open answers, so there is nothing to score.`);
    const root = resolve(cwd, folder);
    const names = readdirSync(root).filter((name) => /^run-\d+$/u.test(name) && Number(name.slice(4)) >= from).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
    if (names.length === 0) throw new Error(`No run folder from run-${from} in ${root}.`);
    const runs = names.map((name) => ({ name, signature: signatureIn(join(root, name), entryId) }));
    const missing = runs.filter(({ signature }) => signature === null).map(({ name }) => name);
    const scored = runs.flatMap(({ name, signature }) => (signature === null ? [] : [{ name, score: scoreOf(key, signature) }]));
    log(reportOf(entryId, scored));
    if (missing.length > 0) log(`Not scored, because the run is not complete: ${missing.join(", ")}.`);
    return missing.length > 0 || scored.some(({ score }) => score.wrong.length > 0) ? 1 : 0;
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 2;
  }
}

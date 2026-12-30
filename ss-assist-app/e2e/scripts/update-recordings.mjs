// The recording update of the replay tier (slice 5 Task 30, spec "Recording and replay", step 5). It copies the
// recordings of the first live run whose signature matches the baseline of the entry into <entry>/recordings/. A run
// that does not match updates nothing. With no matching run, no file changes. pnpm e2e:live <entry-id>
// --update-recordings runs it (live-tier.mjs, mainLive).
//
// A run matches when:
// - run.json is of version 1, names the entry, and says that the run is complete (helpers/live.ts, runVerdict);
// - signature.json equals baseline.json. The compare is of the JSON with sorted keys and without info, which
//   diffSignatures also leaves out (spec decision 11). Two signatures that this compare finds equal also give an empty
//   diffSignatures, because both come from signatureOf with a stable sort. Node runs this file as plain JavaScript, so it
//   cannot import signature.ts;
// - recordings/ holds one recording file of version 1 for each call that run.json counts as recorded. So a stray file of
//   an earlier run, or a missing file, refuses the run.
// The replay recorder checks at its start that each request still gives its stored hash.

import { cpSync, existsSync, readdirSync, readFileSync, renameSync as fsRenameSync, rmSync } from "node:fs";
import { join } from "node:path";

const RECORDINGS = "recordings";

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .filter((key) => value[key] !== undefined)
      .map((key) => [key, sorted(value[key])]),
  );
}

// True when two signatures are equal, with the info of each left out.
export function sameSignature(a, b) {
  const plain = (signature) => {
    const { info: _info, ...rest } = signature;
    return JSON.stringify(sorted(rest));
  };
  return plain(a) === plain(b);
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordingNames(dir) {
  const path = join(dir, RECORDINGS);
  return existsSync(path) ? readdirSync(path).filter((name) => name.endsWith(".json")).sort() : [];
}

// The reason why a run folder cannot give the recordings, or null when it can.
function refusal(dir, entryId, baseline) {
  const run = readJson(join(dir, "run.json"));
  if (!isObject(run)) return "no run.json, or a run.json that is not JSON";
  if (run.version !== 1) return "a run.json of an unknown version";
  if (run.entry !== entryId) return `a run of ${run.entry}, not of ${entryId}`;
  if (run.complete !== true) return `the run is incomplete: ${run.reason ?? "no reason"}`;
  const signature = readJson(join(dir, "signature.json"));
  if (!isObject(signature)) return "no signature.json, or a signature.json that is not JSON";
  if (!sameSignature(signature, baseline)) return "its signature differs from baseline.json";
  const names = recordingNames(dir);
  if (names.length === 0) return "no recording in recordings/";
  const recorded = isObject(run.calls) ? run.calls.recorded : undefined;
  if (names.length !== recorded) return `recordings/ holds ${names.length} recordings, but run.json counts ${recorded ?? "no"} recorded calls`;
  for (const name of names) {
    const file = readJson(join(dir, RECORDINGS, name));
    if (!isObject(file) || file.version !== 1 || !isObject(file.key) || typeof file.key.hash !== "string" || !("reply" in file)) return `${name} is not a recording of version 1`;
  }
  return null;
}

function runNumbersIn(runsDir) {
  if (!existsSync(runsDir)) return [];
  return readdirSync(runsDir, { withFileTypes: true })
    .filter((item) => item.isDirectory())
    .map((item) => /^run-(\d+)$/.exec(item.name))
    .filter((match) => match !== null)
    .map((match) => Number(match[1]));
}

// The first run of runsDir, in the order of the run numbers, that can give the recordings. runs limits the search to
// those run numbers, such as the runs of one launch. The result names the folder of that run, or null, and the reason of
// each run before it.
export function matchingRun({ entryId, runsDir, baseline, runs }) {
  const numbers = [...(runs ?? runNumbersIn(runsDir))].sort((a, b) => a - b);
  const rejected = [];
  for (const n of numbers) {
    const name = `run-${n}`;
    const dir = join(runsDir, name);
    const reason = existsSync(dir) ? refusal(dir, entryId, baseline) : "no run folder";
    if (reason === null) return { run: dir, rejected };
    rejected.push({ name, reason });
  }
  return { run: null, rejected };
}

// Copies the recordings of the first matching run into <corpusDir>/<entryId>/recordings/, in place of the old ones. It
// gives the run folder and the names of the copied files. With no matching run it throws, and changes no recording. fs can
// give another renameSync, so that a test can make a rename fail.
export function updateRecordings({ entryId, corpusDir, runsDir, runs, fs = {} }) {
  const renameSync = fs.renameSync ?? fsRenameSync;
  const entryDir = join(corpusDir, entryId);
  if (!existsSync(join(entryDir, "entry.json"))) throw new Error(`No corpus entry ${entryId} in ${corpusDir}.`);
  // An update that stopped between its two moves left the only copy of the old recordings in the previous folder.
  const target = join(entryDir, RECORDINGS);
  const previous = join(entryDir, `.${RECORDINGS}-previous`);
  if (!existsSync(target) && existsSync(previous)) renameSync(previous, target);
  const baseline = readJson(join(entryDir, "baseline.json"));
  if (!isObject(baseline)) throw new Error(`${entryId} has no baseline.json. Approve a baseline first: pnpm e2e:baseline ${entryId} --from <run-folder>.`);
  if ((runs ?? runNumbersIn(runsDir)).length === 0) throw new Error(`No run folder in ${runsDir}.`);
  const { run, rejected } = matchingRun({ entryId, runsDir, baseline, runs });
  if (run === null) {
    const reasons = rejected.map((item) => `- ${item.name}: ${item.reason}`).join("\n");
    throw new Error(`No run matches the baseline of ${entryId}, so no recording changed.\n${reasons}`);
  }
  // Copy to a new folder first. Then move the old folder aside, move the new one in, and only then delete the old one. A
  // failed copy or a failed move leaves the old recordings in place (review O1).
  const next = join(entryDir, `.${RECORDINGS}-next`);
  rmSync(next, { recursive: true, force: true });
  rmSync(previous, { recursive: true, force: true });
  const names = recordingNames(run);
  cpSync(join(run, RECORDINGS), next, { recursive: true, filter: (source) => source === join(run, RECORDINGS) || names.some((name) => source === join(run, RECORDINGS, name)) });
  const hadOld = existsSync(target);
  try {
    if (hadOld) renameSync(target, previous);
    renameSync(next, target);
  } catch (failure) {
    if (hadOld && !existsSync(target) && existsSync(previous)) fsRenameSync(previous, target);
    rmSync(next, { recursive: true, force: true });
    throw failure;
  }
  rmSync(previous, { recursive: true, force: true });
  return { from: run, files: names, rejected };
}

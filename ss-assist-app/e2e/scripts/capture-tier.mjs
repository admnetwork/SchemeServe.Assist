// The launcher of pnpm e2e:capture (slice 5 Task 31), without a side effect at import, so that capture-tier.test.ts can
// run it with no browser. Only Nic runs the command, because it reads SchemeServe with his sign-in.
// The capture opens Assist in a browser window. The person signs in and runs one ingestion. Then the launcher writes the
// GET replies as mocks to inputs/e2e-corpus/<entry-id>/mocks/ of the primary checkout.
// It writes all mocks at the end, in a new folder, and then gives the folder its name. So it never changes an existing
// mocks folder, and a capture that stops early leaves no partial one.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parsePort } from "../../scripts/ports.mjs";
import { ENTRY_ID, checkIgnoredDir, inputsDirOf, realCorpusDirOf } from "./corpus-dirs.mjs";

const USAGE = "Usage: pnpm e2e:capture <entry-id> --env <dev|labs|beta>";
const CAPTURE_ENVIRONMENTS = ["dev", "labs", "beta"];

export function parseCaptureArgs(args) {
  const [entryId, flag, environment, ...rest] = args;
  if (entryId === undefined || !ENTRY_ID.test(entryId)) throw new Error(`Give an entry id of small letters, digits, and hyphens. ${USAGE}`);
  if (environment === "live") throw new Error(`The capture does not run on live. ${USAGE}`);
  if (flag !== "--env" || !CAPTURE_ENVIRONMENTS.includes(environment) || rest.length > 0) throw new Error(`Give one environment. ${USAGE}`);
  return { entryId, environment };
}

function startText({ environment, port, mocksDir }) {
  return `Capture on ${environment}. A browser window opens. pnpm dev must run on port ${port}.
1. Sign in to ${environment}. Then open the developer tools (F12) at the Network tab.
2. Select "Open or find". Search for the scheme by its full name, and open it. The replay searches for the same text.
3. Select "Add a submission", and add the PDF. Do not change the read mode.
4. Wait until the review is open.
5. If the Network tab shows a validate-all request, copy its reply. The capture does not save it.
6. Close the browser window, or press Ctrl+C here.
The capture blocks each write, so Confirm cannot work. The mocks go to ${mocksDir}.`;
}

function endText({ entryId, entryDir, clock }) {
  return `Add these files to ${entryDir}:
- submission.pdf: the PDF that you used.
- entry.json: { "id": "${entryId}", "name": "<text>", "layouts": ["<layout kind>"], "schemeId": <number>, "schemeName": "<the full scheme name>", "quoteType": "FirstPremium", "startMode": "model", "liveRuns": 3, "clock": "${clock}" }
The clock is the start time of this capture.
- mocks/quote-validate-all.json, if a note above names it. Copy the shape of e2e/corpus/presentation/mocks/quote-validate-all.json. The data must be the real reply of this capture, which you copied from the Network tab. Do not use the Valid reply of presentation. An Invalid reply changes which calls come next.
The mock of a client search matches its exact text. If a later run reads another client name, that call has no mock and the run is incomplete.
Then do these steps in order, from ss-assist-app/:
1. ASSIST_E2E_CORPUS=real pnpm e2e:live ${entryId}
2. Review the runs, and select one as the baseline: ASSIST_E2E_CORPUS=real pnpm e2e:baseline ${entryId} --from <run-folder>
3. Copy its recordings: ASSIST_E2E_CORPUS=real pnpm e2e:live ${entryId} --update-recordings --from-runs <folder>
4. Write transcript.txt, and review it: ASSIST_E2E_CORPUS=real pnpm e2e:transcript ${entryId}`;
}

function saveMocks(entryDir, mocksDir, mocks) {
  mkdirSync(entryDir, { recursive: true });
  const next = mkdtempSync(join(entryDir, "new-mocks-"));
  for (const { name, file } of mocks) writeFileSync(join(next, name), `${JSON.stringify(file, null, 2)}\n`, { flag: "wx" });
  try {
    // The rename fails when mocks/ holds a file.
    renameSync(next, mocksDir);
  } catch {
    throw new Error(`${mocksDir} already has mocks. This capture did not change them. The new mocks are in ${next}.`);
  }
}

// deps: { args, env, gitCommonDir, workTreeRoots, isIgnored, syntheticDir, now, capture, log, error }.
// capture({ environment, port }) opens the browser, and gives the mocks and the notes when the person ends the capture.
// The result is the exit code.
export async function mainCapture(deps) {
  const { args, env, gitCommonDir, workTreeRoots, isIgnored, syntheticDir, now, capture, log, error } = deps;
  try {
    const { entryId, environment } = parseCaptureArgs(args);
    const port = parsePort(env.ASSIST_PORT, 5174, "ASSIST_PORT");
    if (existsSync(join(syntheticDir, entryId))) throw new Error(`${entryId} is an entry of the synthetic corpus. Give the real entry another id.`);
    const common = gitCommonDir();
    const inputs = inputsDirOf(common);
    if (!existsSync(inputs)) throw new Error(`The primary checkout has no ${inputs}. Create it first.`);
    const entryDir = join(realCorpusDirOf(common), entryId);
    const mocksDir = join(entryDir, "mocks");
    checkIgnoredDir({ dir: mocksDir, workTreeRoots: workTreeRoots(), isIgnored, what: "The mocks folder" });
    if (existsSync(mocksDir) && readdirSync(mocksDir).length > 0) throw new Error(`${mocksDir} already has mocks. Move or delete that folder first, or give another entry id.`);
    const clock = now().toISOString().replace(/\.\d{3}Z$/, "Z");
    log(startText({ environment, port, mocksDir }));
    const { mocks, notes } = await capture({ environment, port });
    if (notes.length > 0) log(notes.join("\n"));
    if (mocks.length === 0) throw new Error("The capture saved no reply, so it wrote no file.");
    saveMocks(entryDir, mocksDir, mocks);
    log(`Saved ${mocks.length} ${mocks.length === 1 ? "mock" : "mocks"} in ${mocksDir}.\n${endText({ entryId, entryDir, clock })}`);
    return 0;
  } catch (failure) {
    error(failure instanceof Error ? failure.message : String(failure));
    return 1;
  }
}

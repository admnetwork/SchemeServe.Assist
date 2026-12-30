import type { ParseIssue } from "../../question-set/parse";
import { parseViewRequest, type TestRequest } from "../../rules/view-request";
import { counted, cutPage, pageFrom, tally } from "../index-text";
import { sourceText } from "../source-text";
import { START_SHARES } from "../sources";
import { readArgs, wholeNumber, type ChatState, type ChatTool, type VersionRef } from "../tool";
import { caseBlocked } from "./case";
import { FROM_SCHEMA, idSchema, MAX_ID, needsScheme, onOpenScheme, optionalNumber, pastEnd, readLine } from "./common";
import { shownResult, viewBlocked } from "./views";

// The tools that work something out in a view (slice 13 Task 15): the rule test and the compare of two versions. The view does
// the work, and code of the browser gives the result. No model call and no write.

type TestArgs = Omit<TestRequest, "kind" | "caseId">;

const TEST_NOTE = [
  "This is the reading of the rules by Assist. It is not a run of SchemeServe, and it changes nothing. Say so when you give the result.",
  "fired has the rules that fire, with the types of their actions. firedWithAction counts all of them by the type of action, and a rule with two types is in both counts. Use these counts, and do not count the list. notEvaluated has the rules that Assist could not decide, so do not say that they do not fire.",
  "Read a rule by its id before you say what it does. The person can change the inputs on the Test tab.",
].join(" ");

function testBlocked(state: ChatState): string {
  const reason = caseBlocked(state);
  if (reason !== "") return reason;
  // The switches come first (sourceBlocked in registry.ts). Before them, no text says what else is open.
  const shares = state.shares ?? START_SHARES;
  if (shares.case === 0 || shares.scheme === 0) return "";
  const noScheme = needsScheme(state);
  if (noScheme !== "") return noScheme;
  if (state.openCase?.record.schemeId !== state.scheme?.schemeId) return "The open case is on another scheme, so Assist cannot test these rules on it.";
  return viewBlocked(state);
}

export const testRules: ChatTool<TestArgs> = {
  name: "test_rules",
  class: "work",
  source: "case",
  alsoNeeds: ["scheme"],
  description:
    "Test the rules of the open scheme on the open case, and show the test to the person. It tests at the status of the case and with the insurer of the case when you give none. It gives the rules that fire, the rules that Assist could not decide, and why.",
  help: "Tests the rules of the open scheme on the open case. It writes nothing.",
  schema: {
    type: "object",
    properties: {
      status: { type: "string", description: "A status that a rule uses, with the same case." },
      insurer: idSchema("An insurer id of the scheme."),
      includeOff: { type: "boolean", description: "true also tests each switched-off rule." },
      includeRuleId: idSchema("The id of one switched-off rule to test too."),
    },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["status", "insurer", "includeOff", "includeRuleId"]);
    if (!read.ok) return read;
    const fields = Object.fromEntries(Object.entries(read.fields).map(([key, field]) => [key, (key === "insurer" || key === "includeRuleId" ? wholeNumber(field) : undefined) ?? field]));
    // The page gives the case. The parser of a request in words needs an id.
    const parsed = parseViewRequest({ ...fields, kind: "test", caseId: 1 });
    if (!parsed.ok) return parsed;
    const { kind: _kind, caseId: _caseId, ...args } = parsed.request as TestRequest;
    return { ok: true, args };
  },
  blocked: testBlocked,
  run: onOpenScheme("The rule test did not run.", async (choices, { environment, scheme }, { views }) =>
    shownResult(await views.testRules(choices), (test) => {
      const { caseId, refused: reason, questions } = test;
      const fired = cutPage(test.fired, 1, test.fired.length, "rule");
      const notEvaluated = cutPage(test.notEvaluated, 1, test.notEvaluated.length, "rule");
      const cuts = [["fired", fired], ["notEvaluated", notEvaluated]] as const;
      const cut = cuts.flatMap(([key, { items, total, complete }]) => (complete ? [] : [` ${key} has ${items.length} of ${total} rules. The page shows each one.`])).join("");
      const extra = reason !== null ? " The test did not run. refused has the reason." : questions.length > 0 ? " The test stopped at a question. The person must answer the fields of questions on the Test tab." : "";
      return {
        state: "done",
        text: sourceText({ source: "the rule test of the page", environment, scheme, note: `${TEST_NOTE}${cut}${extra}`, data: { ...test, firedWithAction: tally(test.fired.flatMap(({ actions }) => actions)), fired: fired.items, notEvaluated: notEvaluated.items } }),
        line: reason !== null ? `The rule test did not run on case ${caseId}` : `Tested the rules on case ${caseId}: ${counted(fired.total, "rule fires", "rules fire")}`,
      };
    }),
  ),
};

const VERSION_WORDS = `saved, published, or the id of an earlier published version, from 1 to ${MAX_ID}`;

function versionOf(fields: Record<string, unknown>, key: string, start: VersionRef, issues: ParseIssue[]): VersionRef {
  if (!Object.hasOwn(fields, key)) return start;
  const value = fields[key];
  if (value === "saved" || value === "published") return value;
  const id = wholeNumber(value);
  if (id !== undefined && id >= 1 && id <= MAX_ID) return id;
  issues.push({ path: `$.${key}`, message: `expected ${VERSION_WORDS}` });
  return start;
}

// The most earlier versions that a result has.
const MAX_EARLIER = 50;

export const compareVersions: ChatTool<{ from: VersionRef; to: VersionRef; start: number }> = {
  name: "compare_versions",
  class: "work",
  source: "scheme",
  inAddress: true,
  description:
    "Compare two versions of the question set of the open scheme, and show the comparison to the person. Without from and to, it compares Published with Saved. It gives each change from the first version to the second, and the ids of the earlier published versions. Rules, endorsements, and ratings have no versions.",
  help: "Compares two versions of the question set of the open scheme.",
  schema: {
    type: "object",
    properties: {
      from: { type: "string", description: `The first version: ${VERSION_WORDS}.` },
      to: { type: "string", description: `The second version: ${VERSION_WORDS}.` },
      start: FROM_SCHEMA,
    },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["from", "to", "start"]);
    if (!read.ok) return read;
    const issues: ParseIssue[] = [];
    const from = versionOf(read.fields, "from", "published", issues);
    const to = versionOf(read.fields, "to", "saved", issues);
    const start = optionalNumber(read.fields, "start", issues) ?? 1;
    if (issues.length === 0 && from === to) issues.push({ path: "$.to", message: "expected a version that differs from the first version" });
    return issues.length > 0 ? { ok: false, issues } : { ok: true, args: { from, to, start } };
  },
  blocked: (state) => needsScheme(state) || viewBlocked(state),
  run: onOpenScheme("Assist could not compare the versions.", async ({ from, to, start }, { environment, scheme }, { views }) =>
    shownResult(await views.compareVersions(from, to), ({ changes, earlier }) => {
      const page = pageFrom(changes, start, "change");
      if (!page) return pastEnd(changes.length);
      const list = earlier === null ? " Assist could not read the list of earlier versions." : earlier.length > MAX_EARLIER ? ` earlierVersions has the ${MAX_EARLIER} newest of ${earlier.length}.` : "";
      return {
        state: "done",
        text: sourceText({
          source: "the compare of two versions in the page",
          environment,
          scheme,
          note: `Changes from the first version to the second: ${page.note.replace("with from ", "with the same versions and start ")}${list} changeCounts counts all the changes, by the action and by the page. IPT and the policy fee show the current rates in each version, so this compare cannot show a change of them.`,
          data: { from, to, changeCounts: { action: tally(changes.map(({ action }) => action)), page: tally(changes.map((change) => change.page)) }, changes: page.items, earlierVersions: earlier?.slice(0, MAX_EARLIER) ?? null, earlierVersionCount: earlier?.length ?? null },
        }),
        line: `Compared ${name(from)} with ${name(to)}. ${readLine(page, "change")}`,
      };
    }),
  ),
};

const name = (version: VersionRef): string => (typeof version === "number" ? `version ${version}` : version);

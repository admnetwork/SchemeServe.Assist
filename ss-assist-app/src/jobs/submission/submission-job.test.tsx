// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { openCookieSession } from "../../client/cookie-session";
import { useConfirm } from "../useConfirm";
import { caseTarget, type Purpose } from "./adjustment-offer";
import { EDITS_WAIT, REFUSAL } from "./drop-words";
import { openSummary } from "./facts-review";
import { confirmTextOf, quoteResultOf } from "./quote-words";
import { decisionTargets, openDecisions } from "./submission-status";
import { useIngest } from "./useIngest";
import { isQuoteWritten, useQuoteWrite } from "./useQuoteWrite";
import { useSubmissionDrop, type DropMode } from "./useSubmissionDrop";

// Slice 19 Task 11: a second UI takes a submission to a quote with the hooks of the job only. No view of V1 renders here.
// Synthetic data only.

vi.mock("../../client/documents", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../client/documents")>()), ATTACH_WAIT_MS: 0 }));

afterEach(cleanup);

const DEV = "https://api.dev.schemeserve.com";
const SCHEME_ID = 55;
const SET_ID = 9;
const CASE_ID = 910001;
const RECORD_ID = 920001;
const REQUEST_ID = "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01";
const IDS = { schemeId: SCHEME_ID, questionSetId: SET_ID, requestId: REQUEST_ID };
const INSURED = "Synthetic Holdings Ltd";
const NAME_LINE = `Insured: ${INSURED}`;
const KIND_LINE = "Kind of property: a synthetic shop unit";
const COLOUR_LINE = "Colour of the door: synthetic green";
const TEXT = [NAME_LINE, KIND_LINE, COLOUR_LINE].join("\n");

const KINDS = ["Residential", "Commercial"].map((value) => ({ key: value, value }));
const SET = {
  ...setOf([
    page("Page1", [
      q("InsuredName", "Client.CompanyName", { text: "Insured name" }),
      q("PropertyKind", "DropDown", { required: true, text: "Kind of property", options: KINDS }),
      q("RolloverYN", "Radio", { required: true, text: "Is this a rollover?", options: yesNo() }),
    ]),
  ]),
  ...IDS,
};

type Answer = { questionName: string; value: string };
type Body = Record<string, unknown> & { answers: Answer[] };
const NAMES = ["InsuredName", "PropertyKind", "RolloverYN"];
const fact = (id: string, label: string, value: string, quote: string) => ({ id, topic: "submission", label, value, source: "submission", quote });
const FACTS = [fact("fact-1", "Insured", INSURED, NAME_LINE), fact("fact-2", "Kind of property", "a synthetic shop unit", KIND_LINE), fact("fact-3", "Colour of the door", "synthetic green", COLOUR_LINE)];
const to = (factId: string, name: string, value: string) => ({ factId, state: "mapped", destination: { kind: "question", name }, value });

function modelReply(body: Record<string, unknown>) {
  const run = { model: "@cf/synthetic/model", durationMs: 1000, issues: [], dropped: [] };
  if (body.task === "extract-facts") return json(200, { ...run, facts: FACTS });
  // The model gives no answer for the colour, so no question takes that fact.
  if (body.task === "map-submission") {
    const dispositions = [to("fact-1", "InsuredName", INSURED), to("fact-2", "PropertyKind", "a synthetic shop unit")];
    return json(200, { ...run, dispositions, pageIds: ["Page1"] });
  }
  return json(200, { ...run, option: "Commercial", score: 0.95, probabilities: [] });
}

// hold keeps the reply of the quote until the test gives it.
function open(hold?: Promise<void>) {
  let sent: Answer[] = [];
  const core = fakeFetch(async (url, init) => {
    const path = url.replace(DEV, "").split("?")[0]!;
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as Body) : { answers: [] };
    if (path === "/apps/assist/api/act") return modelReply(body);
    if (path === `/quote/schemes/${SCHEME_ID}:initialise`) return json(200, { ...IDS, answers: NAMES.map((questionName) => ({ questionName, value: "" })), quoteType: "First Premium", quoteStage: "Quote" });
    if (path === `/questionsets/${SET_ID}`) return json(200, SET);
    if (path === `/quote/${REQUEST_ID}:validate-all`) {
      const given = new Map(body.answers.map(({ questionName, value }) => [questionName, value]));
      const questions = Object.fromEntries(["PropertyKind", "RolloverYN"].map((name) => [name, given.get(name) ? { isVisible: true, isValid: true } : { isVisible: true, isValid: false, validationError: "This question is required" }]));
      const status = Object.values(questions).every(({ isValid }) => isValid) ? "Valid" : "Invalid";
      return json(200, { ...IDS, status, pages: {}, questions });
    }
    if (path === `/schemes/${SCHEME_ID}`) return json(200, { schemeId: SCHEME_ID, name: "Synthetic scheme", viaAgent: false });
    if (path === "/clients/") return json(200, { skip: 0, size: 100, totalItemCount: 0, items: [] });
    if (path === "/clients/700001") return json(200, { clientId: 700001, name: INSURED });
    if (path === "/quote/") {
      await hold;
      sent = body.answers;
      const record = { schemeId: SCHEME_ID, clientId: 700001, caseId: CASE_ID, caseRecordId: RECORD_ID, recordType: "First Premium", recordStatus: "Quotation", inceptionDate: "2026-12-08T00:00:00", expiryDate: "2027-12-07T23:59:59", totalPremium: 512.5, policyFee: 25, commissionToAgent: 0, tax: 59, siteId: 1, agentId: 7, currency: "GBP", referred: false };
      return json(200, { caseRecord: record });
    }
    if (path === `/cases/caserecords/${RECORD_ID}/answers`) return json(200, sent);
    return json(404, { error: "not_found" });
  });
  const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!opened.ok) throw new Error("no session");
  const { session } = opened;
  const said: string[] = [];
  const loop = { say: (_speaker: "assist", text: string) => void said.push(text) };
  const shared = { session, fetch: core.fetch, onSessionEnded: () => {} };
  const view = renderHook(() => {
    const confirmer = useConfirm(session.identity, session);
    const ingest = useIngest({ ...shared, schemeId: SCHEME_ID });
    const quote = useQuoteWrite({ ...shared, loop, confirmer, ingest });
    const drop = useSubmissionDrop({
      resetKey: "Synthetic scheme",
      schemeId: SCHEME_ID,
      onSubmission: (submission, mode: DropMode, purpose: Purpose, job) => void ingest.start(submission, mode, caseTarget(purpose, undefined, undefined), job),
      convert: ingest.convert,
      jobs: ingest.jobs,
    });
    return { ingest, quote, drop };
  });
  const posts = (path: string) => core.calls.filter(({ url }) => url === `${DEV}${path}` || url === path);
  return { said, posts, now: () => view.result.current };
}

// The steps of the person up to a proposal with Confirm on.
async function readyToConfirm({ now }: ReturnType<typeof open>) {
  act(() => void now().drop.takeText(TEXT));
  await waitFor(() => expect(openSummary(now().ingest.reviewRows).byKind).toEqual(["1 misfit", "1 required"]));
  act(() => now().ingest.acceptAllClef());
  act(() => now().ingest.answer("RolloverYN", "No"));
  act(() => now().ingest.markNotNeeded(["fact-3"]));
  act(() => now().quote.setAttachIncluded(false));
  await waitFor(() => expect(now().quote.confirmOff).toBeUndefined());
}

describe("a submission with the hooks of the job only", () => {
  it("goes from a pasted text through the mapping, the decisions, and the check to one Confirm", async () => {
    const { said, posts, now } = open();
    // A refused text starts nothing.
    act(() => expect(now().drop.takeText("  ")).toBe(false));
    expect([now().drop.refusal, now().ingest.state.kind]).toEqual(["The submission has no text.", "empty"]);

    act(() => expect(now().drop.takeText(TEXT)).toBe(true));
    await waitFor(() => expect(now().ingest.review).not.toBeNull());
    await waitFor(() => expect(now().ingest.check.kind).toBe("invalid"));
    // One value matches no option, and the check names one question with no answer.
    await waitFor(() => expect(openSummary(now().ingest.reviewRows).byKind).toEqual(["1 misfit", "1 required"]));
    expect(openDecisions(now().ingest)).toBe(2);
    expect(decisionTargets(now().ingest).map(({ name }) => name).sort()).toEqual(["PropertyKind", "RolloverYN"]);
    expect([now().quote.proposal, now().quote.confirmOff]).toEqual([null, "The proposal shows here when the check is Valid."]);

    // The person accepts the option of Clef, and answers the other question.
    act(() => now().ingest.acceptAllClef());
    expect(openDecisions(now().ingest)).toBe(1);
    act(() => now().ingest.answer("RolloverYN", "No"));
    expect(openDecisions(now().ingest)).toBe(0);
    await waitFor(() => expect(now().ingest.check.kind).toBe("valid"));

    // A fact that no question takes is still open, so Confirm is off, and it writes nothing.
    expect(now().quote.proposal).not.toBeNull();
    expect(now().quote.issues.map(({ blocking }) => blocking)).toContain(true);
    expect(now().quote.confirmOff).toBeDefined();
    act(() => now().ingest.markNotNeeded(["fact-3"]));
    expect(now().quote.confirmOff).toBeUndefined();

    act(() => now().quote.setAttachIncluded(false));
    expect(confirmTextOf(now().quote.proposal!.change.steps[0]!, undefined, "dev", now().quote.attachIncluded)).toMatch(/^Creates 1 new business quote on dev\. /);
    expect(posts("/quote/")).toHaveLength(0);
    act(() => now().quote.confirm());
    await waitFor(() => expect(now().quote.progress?.kind).toBe("finished"));
    act(() => now().quote.confirm());

    const [write, ...more] = posts("/quote/");
    expect(more).toEqual([]);
    const answers = Object.fromEntries((JSON.parse(String(write!.init.body)) as Body).answers.map(({ questionName, value }) => [questionName, value]));
    expect(answers).toEqual({ InsuredName: INSURED, PropertyKind: "Commercial", RolloverYN: "No" });
    expect([isQuoteWritten(now().quote), quoteResultOf(now().quote.detail).premium]).toEqual([true, "Total premium 512.50 GBP"]);
    expect(posts("/documents/")).toEqual([]);
    expect(said).toHaveLength(1);
  });

  it("writes one quote for two calls of confirm in one tick, also after a new answer and a new check", async () => {
    const page = open();
    const { posts, now } = page;
    await readyToConfirm(page);
    act(() => {
      now().quote.confirm();
      now().quote.confirm();
    });
    await waitFor(() => expect(now().quote.progress?.kind).toBe("finished"));
    expect(now().quote.confirmed).toBe(true);
    const calls = posts(`/quote/${REQUEST_ID}:validate-all`).length;
    act(() => now().ingest.answer("RolloverYN", "Yes"));
    await waitFor(() => expect(posts(`/quote/${REQUEST_ID}:validate-all`).length).toBeGreaterThan(calls));
    await waitFor(() => expect(now().ingest.check.kind).toBe("valid"));
    expect(now().quote.confirmOff).toBe("You confirmed this already.");
    act(() => now().quote.confirm());
    await act(async () => {});
    expect(posts("/quote/")).toHaveLength(1);
  });

  it("keeps the submission while its quote runs, and removes it after the run", async () => {
    const hold = deferred<void>();
    const page = open(hold.promise);
    const { now } = page;
    await readyToConfirm(page);
    act(() => now().quote.confirm());
    await waitFor(() => expect(now().quote.progress?.kind).toBe("running"));
    act(() => now().ingest.clear());
    expect(now().ingest.state.kind).toBe("ready");
    act(() => hold.resolve());
    await waitFor(() => expect(now().quote.progress?.kind).toBe("finished"));
    act(() => now().ingest.clear());
    expect(now().ingest.state.kind).toBe("empty");
  });

  // Slice 19 Task 26: "Use edits" of the file viewer.
  it("starts again on the edited text, with the checks of a new one, and with no answer of the old one", async () => {
    const page = open();
    const { now, posts } = page;
    await readyToConfirm(page);
    const before = posts("/apps/assist/api/act").length;
    act(() => expect(now().ingest.takeEdits!("  ")).toBe(REFUSAL.empty));
    expect([now().ingest.state.kind, now().ingest.ownAnswers > 0, posts("/apps/assist/api/act").length]).toEqual(["ready", true, before]);
    const edited = `${TEXT}\nOne more synthetic line.`;
    act(() => expect(now().ingest.takeEdits!(edited)).toBeUndefined());
    await waitFor(() => expect(posts("/apps/assist/api/act").length).toBeGreaterThan(before));
    expect(String(posts("/apps/assist/api/act")[before]!.init.body)).toContain("One more synthetic line.");
    await waitFor(() => expect(now().ingest.state).toMatchObject({ kind: "ready", submission: { text: edited } }));
    expect(now().ingest.ownAnswers).toBe(0);
    expect(posts("/quote")).toHaveLength(0);
  });

  it("does not take edits while the quote runs", async () => {
    const hold = deferred<void>();
    const page = open(hold.promise);
    const { now } = page;
    await readyToConfirm(page);
    act(() => now().quote.confirm());
    await waitFor(() => expect(now().quote.progress?.kind).toBe("running"));
    act(() => expect(now().ingest.takeEdits!("New text")).toBe(EDITS_WAIT));
    expect(now().ingest.state.kind).toBe("ready");
    act(() => hold.resolve());
    await waitFor(() => expect(now().quote.progress?.kind).toBe("finished"));
  });

  it("removes the submission after a write that did not start", async () => {
    const page = open();
    const { now } = page;
    await readyToConfirm(page);
    let ended: ((made: boolean | undefined) => void) | undefined;
    act(() => void (ended = now().ingest.beginWrite()));
    act(() => now().ingest.clear());
    expect(now().ingest.state.kind).toBe("ready");
    act(() => ended!(undefined));
    act(() => now().ingest.clear());
    expect(now().ingest.state.kind).toBe("empty");
  });
});

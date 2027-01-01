// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { openPages } from "../../../test/build-pages";
import { afterEach, describe, expect, it, vi } from "vitest";
import { importWithNoRules } from "../../../test/no-rules";
import { viewFile } from "../../../test/file-viewer";
import { leaveWork } from "../../../test/leave-work";
import { referenceSet } from "../../../test/acturis-reference";
import { openAct } from "../../../test/act-stream";
import { deferred, json, type FakeFetch } from "../../../test/fake-fetch";
import { buildJobs } from "../../../test/build-hand-over";
import { referenceBundle, zipOf } from "../../../test/reference-bundle";
import { PLAN, REPLIES, SPEC, addColumns, addPage, addQuestion, modelFailure, planReply, questionsReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { checkBundle } from "../../domain/bundle/check";
import { actPhaseLine } from "../../domain/act-stream";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { BUILD_TEXT, BuildPanel } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { REFERENCE_TEXT } from "./ReferenceStep";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SUGGEST_TEXT } from "./SpecSuggestions";
import { SPEC_PLAN_TEXT, SpecReadView } from "./SpecPlan";

// The build of a specification in the build panel (slice 11 Task 22), with a fake of the act route. Synthetic values only.

// The default wait is 1 s, and a bundle takes longer at a high machine load. The test timeout is 5 s.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const noButton = (name: string | RegExp) => expect(screen.queryByRole("button", { name })).toBeNull();
const press = (name: string | RegExp) => fireEvent.click(button(name));
const section = (title: string) => {
  openPages();
  return within(screen.getByRole("listitem", { name: title }));
};
const runAgain = (title: string) => `${SPEC_BUILD_TEXT.runAgain}: ${title}`;
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const reasons = () => within(screen.getByRole("list", { name: "Reasons that block the import" })).getAllByRole("listitem").map((item) => item.textContent);

function drop(text = SPEC, name = "synth.txt") {
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], name)] } });
}

async function open(api: FakeFetch = specAct()) {
  const imported: BuiltBundle[] = [];
  const saved: string[] = [];
  const ended = vi.fn();
  const view = render(
    <StrictMode>
      <BuildPanel
        handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: (bundle) => void imported.push(bundle), download: (name) => void saved.push(name) }}
        jobs={buildJobs(api.fetch)}
        onSessionEnded={ended}
      />
    </StrictMode>,
  );
  drop();
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make });
  return { ...view, imported, saved, ended };
}

async function toPlan(api?: FakeFetch) {
  const given = await open(api);
  press(SPEC_PLAN_TEXT.make);
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  return given;
}

async function toBuild(api?: FakeFetch) {
  const given = await toPlan(api);
  press(SPEC_PLAN_TEXT.confirm);
  importWithNoRules();
  return given;
}

const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));
const mark = (title: string, reason: string) => {
  const row = section(title);
  const first = row.queryByRole("button", { name: `Do not build: ${title}` });
  if (first !== null) fireEvent.click(first);
  fireEvent.change(row.getByLabelText(`Reason not to build ${title}`), { target: { value: reason } });
  fireEvent.click(row.getByRole("button", { name: "Do not build" }));
};
const failFor = (...titles: string[]) => (body: ActBody) => (titles.includes(body.section.title) ? modelFailure(3046) : sectionReply(REPLIES[body.section.title]));

describe("the plan", () => {
  it("sends nothing before the person asks for it, and sends the titles only", async () => {
    const api = specAct();
    await open(api);
    expect(api.calls).toEqual([]);
    expect(screen.getByText(/^4 sections?,/)).toBeTruthy();
    press(SPEC_PLAN_TEXT.make);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(api.calls).toHaveLength(1);
    expect(api.bodies("build-plan")[0]).toEqual({
      task: "build-plan",
      sections: ["1. Proposer", "2. Premises", "3. Heating", "4. Notes for the team"].map((title, index) => ({ id: `section-${index + 1}`, title })),
      pageTitles: ["Client Details", "General Questions", "Additional Notes"],
    });
  });

  it("shows the sections of each page and each section that no page reads, and starts no page call before Confirm", async () => {
    const api = specAct();
    await toPlan(api);
    const premises = within(screen.getByRole("listitem", { name: "Premises" }));
    expect(premises.getByText("2. Premises")).toBeTruthy();
    expect(premises.getByText("3. Heating")).toBeTruthy();
    expect(premises.getByText(SPEC_PLAN_TEXT.newPage)).toBeTruthy();
    expect(within(screen.getByRole("listitem", { name: "Client Details" })).queryByText(SPEC_PLAN_TEXT.newPage)).toBeNull();
    press(`Open ${SPEC_PLAN_TEXT.notUsedLabel(1)}`);
    expect(within(screen.getByRole("listitem", { name: "4. Notes for the team" })).getByText("It asks no question.")).toBeTruthy();
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(api.bodies("build-page")).toEqual([]);
    noButton(STEP_TEXT.import);
  });

  it("makes one plan call and one build for a double click", async () => {
    const api = specAct();
    await open(api);
    const make = button(SPEC_PLAN_TEXT.make);
    fireEvent.click(make);
    fireEvent.click(make);
    const confirm = await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    fireEvent.click(confirm);
    importWithNoRules();
    fireEvent.click(confirm);
    importWithNoRules();
    await finished();
    // The plan, the three sections, the questions of their three texts, and the suggestions.
    expect(api.calls).toHaveLength(8);
  });

  it.each([
    ["a 400 of the route", () => json(400, { error: "bad_request", message: "The body has a fault." }), /The body has a fault\./],
    ["a 502 with the Workers AI code", () => modelFailure(3046), /The model call failed\..*Workers AI error 3046/s],
    ["a 503 with no body of the route", () => new Response("busy", { status: 503 }), /HTTP status 503/],
    ["a plan with a long page title", () => planReply({ ...PLAN, pages: [{ ...PLAN.pages[0], title: "x".repeat(201) }, PLAN.pages[1]] }), /200 characters/],
    ["a plan with a line end in a page title", () => planReply({ ...PLAN, pages: [PLAN.pages[0], { ...PLAN.pages[1], title: "Two\nlines" }] }), /line end/],
    ["a plan that leaves out a section", () => planReply({ ...PLAN, notUsed: [] }), /4\. Notes for the team/],
    ["the coverage problems of the route", () => planReply(null, [{ id: "act:plan-missing-section", title: "The plan leaves out a section", reason: "r", blocking: true }], [{ kind: "missing", sectionId: "section-4" }]), /The plan leaves out a section.*4\. Notes for the team/s],
    ["a reply that is not a plan", () => planReply({ pages: "x" }), /cannot read/],
  ])("shows %s, builds nothing, and can run again", async (_name, answer, text) => {
    let good = false;
    const api = specAct({ plan: () => (good ? planReply(PLAN) : answer()) });
    await open(api);
    press(SPEC_PLAN_TEXT.make);
    expect((await screen.findByRole("alert")).textContent).toMatch(text);
    noButton(SPEC_PLAN_TEXT.confirm);
    good = true;
    press(SPEC_PLAN_TEXT.again);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("can stop, and ignores the late reply", async () => {
    const late = deferred<Response>();
    const api = specAct({ plan: () => late.promise });
    await open(api);
    press(SPEC_PLAN_TEXT.make);
    press(SPEC_BUILD_TEXT.stop);
    expect(api.calls[0]!.init.signal?.aborted).toBe(true);
    await act(async () => late.resolve(planReply(PLAN)));
    noButton(SPEC_PLAN_TEXT.confirm);
    expect(button(SPEC_PLAN_TEXT.make)).toBeTruthy();
  });
});

describe("the section calls", () => {
  it("run one at a time in plan order, and each sees the names of the sections before it", async () => {
    const first = deferred<Response>();
    const api = specAct({ section: (body) => (body.section.title === "1. Proposer" ? first.promise : sectionReply(REPLIES[body.section.title])) });
    await toBuild(api);
    await waitFor(() => expect(api.bodies("build-page")).toHaveLength(1));
    expect(section("1. Proposer").getByText(SPEC_BUILD_TEXT.states.running)).toBeTruthy();
    expect(section("2. Premises").getByText(SPEC_BUILD_TEXT.states["not-run"])).toBeTruthy();
    expect(status()).toContain("1 of 3");
    expect(button(STEP_TEXT.import).disabled).toBe(true);
    await act(async () => first.resolve(sectionReply(REPLIES["1. Proposer"])));
    await finished();
    const calls = api.bodies("build-page");
    expect(calls.map((body) => [body.section.title, body.pageTitle, body.pageId])).toEqual([
      ["1. Proposer", "Client Details", "Page1"],
      ["2. Premises", "Premises", null],
      ["3. Heating", "Premises", "PagePremises"],
    ]);
    expect(calls[1]!.section.text).toContain("Ask each property");
    expect(JSON.stringify(calls[2]!.index)).toContain('"columns":["Street","Use"]');
  });

  // Slice 11 Task 38.
  it("say what the model does, after the section and after the suggestions", async () => {
    const [section, suggest] = [openAct(actPhaseLine("waiting")), openAct(actPhaseLine("writing"))];
    await toBuild(specAct({ section: (body) => (body.section.title === "1. Proposer" ? section.response : sectionReply(REPLIES[body.section.title])), suggest: () => suggest.response }));
    const step = SPEC_BUILD_TEXT.building(1, 3, "1. Proposer");
    await waitFor(() => expect(status()).toMatch(new RegExp(`${step} .*${PHASE_TEXT.waiting}`)));
    section.send(actPhaseLine("thinking"));
    await waitFor(() => expect(status()).toMatch(new RegExp(`${step} .*${PHASE_TEXT.thinking}`)));
    section.end(await sectionReply(REPLIES["1. Proposer"]).json());
    await waitFor(() => expect(status()).toMatch(new RegExp(`^.${SUGGEST_TEXT.working} .* ${PHASE_TEXT.writing}`)));
  });

  it("keep a built section, with its open question and no Run again", async () => {
    await toBuild();
    await finished();
    expect(section("2. Premises").getByText(SPEC_BUILD_TEXT.states["built-in-part"])).toBeTruthy();
    expect(section("2. Premises").getByText("The referral is a rule.")).toBeTruthy();
    noButton(new RegExp(`^${SPEC_BUILD_TEXT.runAgain}`));
    press(`Open ${SPEC_PLAN_TEXT.notUsedLabel(1)}`);
    expect(within(screen.getByRole("listitem", { name: "4. Notes for the team" })).getByText("It asks no question.")).toBeTruthy();
  });

  it("show a failed section with the Workers AI code, block the hand-over, and run only that section again", async () => {
    let good = false;
    const api = specAct({ section: (body) => (good ? sectionReply(REPLIES[body.section.title]) : failFor("2. Premises")(body)) });
    const { imported } = await toBuild(api);
    await finished();
    expect(section("2. Premises").getByText(/The model call failed\..*Workers AI error 3046/)).toBeTruthy();
    expect(section("3. Heating").getByText(SPEC_BUILD_TEXT.states.failed)).toBeTruthy();
    expect(section("3. Heating").getByText(/no question with the form name Premises|Premises/)).toBeTruthy();
    expect(button(STEP_TEXT.import).disabled).toBe(true);
    expect(button(STEP_TEXT.download).disabled).toBe(true);
    expect(reasons().join()).toContain("2. Premises");
    good = true;
    press(runAgain("2. Premises"));
    await waitFor(() => expect(section("2. Premises").getByText(SPEC_BUILD_TEXT.states["built-in-part"])).toBeTruthy());
    expect(section("3. Heating").getByText(SPEC_BUILD_TEXT.states.failed)).toBeTruthy();
    press(runAgain("3. Heating"));
    await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
    expect(api.bodies("build-page").map((body) => body.section.title)).toEqual(["1. Proposer", "2. Premises", "3. Heating", "2. Premises", "3. Heating"]);
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
    expect(imported[0]!.manifest.origin).toMatchObject({ file: "synth.txt", fileKind: "specification", schemeName: "synth" });
    expect((await checkBundle(imported[0]!.files)).problems).toEqual([]);
  });

  it("name the questions of a failed section, or say that there is no list of them", async () => {
    const question = { quote: "Ask each property: its address", text: "Address of the property", type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" };
    const list = (body: ActBody) => questionsReply(JSON.stringify(body).includes("its address") ? [question] : []);
    await toBuild(specAct({ section: failFor("2. Premises"), list }));
    await finished();
    expect(section("2. Premises").getByText("Address of the property")).toBeTruthy();
    expect(section("2. Premises").getByText(SPEC_BUILD_TEXT.lostQuestions)).toBeTruthy();
    expect(section("3. Heating").getByText(SPEC_BUILD_TEXT.lostUnknown)).toBeTruthy();
  });

  it("give a line for each condition of the specification that the build does not have", async () => {
    const quote = "Ask the name of the proposer";
    const question = { quote, text: "Name of the proposer", type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: quote, conditionQuestion: "", conditionAnswers: [], placeQuote: "" };
    const reply = { operations: [addQuestion("Page1", "TradingName", { text: "Name of the proposer" })], notBuilt: null };
    await toBuild(specAct({ list: (body) => questionsReply(JSON.stringify(body).includes(quote) ? [question] : []), section: (body) => sectionReply(body.section.title === "1. Proposer" ? reply : REPLIES[body.section.title]) }));
    await finished();
    expect(section("1. Proposer").getByText(SPEC_BUILD_TEXT.leftOutConditions)).toBeTruthy();
    expect(section("1. Proposer").getByText(SPEC_BUILD_TEXT.leftOutCondition("Name of the proposer", quote))).toBeTruthy();
    expect(section("3. Heating").queryByText(SPEC_BUILD_TEXT.leftOutConditions)).toBeNull();
  });

  it("say which parts of a section Assist did not use, and which system name it changed", async () => {
    const own = REPLIES["1. Proposer"]!.operations;
    const reply = { operations: [...own, addQuestion("Page1", "CorrespondenceAddress", { text: "Postal address" }), addQuestion("PageNone", "Lost", { text: "Fax line" })], notBuilt: null };
    await toBuild(specAct({ section: (body) => sectionReply(body.section.title === "1. Proposer" ? reply : REPLIES[body.section.title]) }));
    await finished();
    const row = section("1. Proposer");
    expect(row.getByText(SPEC_BUILD_TEXT.states["built-in-part"])).toBeTruthy();
    expect(row.getByText(SPEC_BUILD_TEXT.skipped)).toBeTruthy();
    expect(row.getByText(/^The question "Fax line"\. /).textContent).toContain("PageNone");
    expect(row.getByText('SchemeServe keeps the system name CorrespondenceAddress for its own use. So the question "Postal address" has the system name CorrespondenceAddress2.')).toBeTruthy();
  });

  it("let the person mark a failed section as not built with a reason, and set it back", async () => {
    const { saved } = await toBuild(specAct({ section: failFor("3. Heating") }));
    await finished();
    mark("3. Heating", "");
    expect(section("3. Heating").getByRole("alert").textContent).toBe("Give a reason.");
    expect(button(STEP_TEXT.download).disabled).toBe(true);
    mark("3. Heating", "By hand.");
    expect(section("3. Heating").getByText("Reason: By hand.")).toBeTruthy();
    noButton(runAgain("3. Heating"));
    expect(button(STEP_TEXT.download).disabled).toBe(false);
    press(STEP_TEXT.download);
    await waitFor(() => expect(saved).toEqual(["assist-build-synth.zip"]));
    press(`${SPEC_BUILD_TEXT.setBack}: 3. Heating`);
    expect(button(STEP_TEXT.download).disabled).toBe(true);
    expect(button(runAgain("3. Heating"))).toBeTruthy();
  });

  it("let the person mark the open sections of a page together", async () => {
    await toBuild(specAct({ section: failFor("2. Premises", "3. Heating") }));
    await finished();
    openPages();
    press("Do not build these 2 sections: the 2 open sections of Premises");
    fireEvent.change(screen.getByLabelText("Reason not to build the 2 open sections of Premises"), { target: { value: "Later." } });
    press("Do not build these 2 sections");
    expect(screen.getAllByText("Reason: Later.")).toHaveLength(2);
    expect(button(STEP_TEXT.import).disabled).toBe(false);
  });

  it("can run a section again that the model did not build, and that section does not block", async () => {
    let good = false;
    const api = specAct({ section: (body) => sectionReply(body.section.title === "1. Proposer" && !good ? { operations: [], notBuilt: "It holds a rule." } : REPLIES[body.section.title]) });
    await toBuild(api);
    await finished();
    expect(section("1. Proposer").getByText("It holds a rule.")).toBeTruthy();
    expect(button(STEP_TEXT.import).disabled).toBe(false);
    good = true;
    press(runAgain("1. Proposer"));
    await waitFor(() => expect(section("1. Proposer").getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy());
  });

  it.each([
    ["not readable", null, "act:unreadable-build-page", /cannot read/],
    ["empty", null, "act:build-page-empty", /gave no reason/],
    ["with a change that does not apply", { operations: [addQuestion("PageNone", "Lost")], notBuilt: null }, undefined, /The question "Text of Lost"\. .*PageNone/],
  ])("show the reason for a reply that is %s", async (_name, reply, issue, text) => {
    await toBuild(specAct({ section: (body) => (body.section.title === "1. Proposer" ? sectionReply(reply, issue === undefined ? [] : [{ id: issue, title: "t", reason: "r", blocking: true }]) : sectionReply(REPLIES[body.section.title])) }));
    await finished();
    expect(section("1. Proposer").getByText(text)).toBeTruthy();
  });

  it("stop at the press of Stop, keep the results, ignore the late reply, and go on with the sections that are left", async () => {
    const late = deferred<Response>();
    let hold = true;
    const api = specAct({ section: (body) => (hold && body.section.title === "2. Premises" ? late.promise : sectionReply(REPLIES[body.section.title])) });
    await toBuild(api);
    await waitFor(() => expect(api.bodies("build-page")).toHaveLength(2));
    press(SPEC_BUILD_TEXT.stopBuild);
    expect(api.calls.at(-1)!.init.signal?.aborted).toBe(true);
    await act(async () => late.resolve(sectionReply(REPLIES["2. Premises"])));
    expect(section("1. Proposer").getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy();
    expect(section("2. Premises").getByText(SPEC_BUILD_TEXT.states["not-run"])).toBeTruthy();
    expect(button(STEP_TEXT.import).disabled).toBe(true);
    hold = false;
    press(SPEC_BUILD_TEXT.goOn);
    await finished();
    expect(button(STEP_TEXT.import).disabled).toBe(false);
    expect(api.bodies("build-page")).toHaveLength(4);
  });

  it("stop after three calls in a row that fail, and leave the others not started", async () => {
    const long = Array.from({ length: 5 }, (_, index) => `${index + 1}. Part ${index + 1}\nAsk it.\n`).join("");
    const plan = { pages: [{ title: "All", sectionIds: [1, 2, 3, 4, 5].map((n) => `section-${n}`) }], notUsed: [] };
    const api = specAct({ plan: () => planReply(plan), section: () => modelFailure(3040) });
    await open(api);
    drop(long);
    await screen.findByText(/^5 sections?,/);
    press(SPEC_PLAN_TEXT.make);
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
    importWithNoRules();
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.stoppedByFailures));
    expect(api.bodies("build-page")).toHaveLength(3);
    expect(section("4. Part 4").getByText(SPEC_BUILD_TEXT.states["not-run"])).toBeTruthy();
    expect(button(SPEC_BUILD_TEXT.goOn)).toBeTruthy();
  });

  it("do not build a section that the person left out, when the build goes on", async () => {
    const wait = deferred<Response>();
    const api = specAct({ section: (body) => (body.section.title === "1. Proposer" ? wait.promise : sectionReply(REPLIES[body.section.title])) });
    await toBuild(api);
    await waitFor(() => expect(api.bodies("build-page")).toHaveLength(1));
    press(SPEC_BUILD_TEXT.stopBuild);
    mark("1. Proposer", "By hand.");
    press(SPEC_BUILD_TEXT.goOn);
    await finished();
    expect(api.bodies("build-page").map((body) => body.section.title)).toEqual(["1. Proposer", "2. Premises", "3. Heating"]);
    expect(section("1. Proposer").getByText("Reason: By hand.")).toBeTruthy();
  });

  it("end the session on a 401, and make no more calls", async () => {
    const api = specAct({ section: () => json(401, { error: "unauthorized" }) });
    const { ended } = await toBuild(api);
    await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
    expect(api.bodies("build-page")).toHaveLength(1);
  });
});

describe("a late reply", () => {
  async function inFlight() {
    const late = deferred<Response>();
    const api = specAct({ section: (body) => (body.section.title === "1. Proposer" ? late.promise : sectionReply(REPLIES[body.section.title])) });
    const given = await toBuild(api);
    await waitFor(() => expect(api.bodies("build-page")).toHaveLength(1));
    const resolve = () => act(async () => late.resolve(sectionReply(REPLIES["1. Proposer"])));
    return { ...given, api, resolve, signal: api.calls.at(-1)!.init.signal! };
  }

  it("changes nothing after a new file", async () => {
    const { api, resolve, signal } = await inFlight();
    drop("1. Other\nAsk.\n", "other.txt");
    leaveWork();
    await screen.findByText(/^1 sections?,/);
    expect(signal.aborted).toBe(true);
    await resolve();
    expect(button(SPEC_PLAN_TEXT.make)).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "1. Proposer" })).toBeNull();
    expect(api.bodies("build-page")).toHaveLength(1);
  });

  it("changes nothing after a new reference, and the plan starts again", async () => {
    const { api, resolve, signal } = await inFlight();
    await loadReference({}, leaveWork);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make });
    expect(signal.aborted).toBe(true);
    await resolve();
    noButton(STEP_TEXT.import);
    expect(api.bodies("build-page")).toHaveLength(1);
  });

  it("starts no call after the panel closes", async () => {
    const { api, resolve, signal, unmount } = await inFlight();
    unmount();
    expect(signal.aborted).toBe(true);
    await resolve();
    expect(api.bodies("build-page")).toHaveLength(1);
  });
});

// answer gives the answer to the question before the change.
async function loadReference(options?: Parameters<typeof referenceBundle>[0], answer = () => {}) {
  const bytes = await zipOf(await referenceBundle(options));
  fireEvent.change(screen.getByLabelText(REFERENCE_TEXT.input), { target: { files: [new File([bytes as BlobPart], "reference.zip")] } });
  answer();
  await screen.findByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"));
}

describe("the review", () => {
  it("marks each table setting, names each added column with its table and section, and names each page with no question", async () => {
    await toBuild();
    await finished();
    openPages();
    const tables = within(screen.getByRole("table", { name: SPEC_BUILD_TEXT.tables }));
    const cells = tables.getAllByRole("row")[1]!.textContent;
    expect(cells).toMatch(/Premises.*2\. Premises.*Street.*suggestion.*suggestion.*25.*specification/);
    const added = within(screen.getByRole("list", { name: SPEC_BUILD_TEXT.addedColumns }));
    expect(added.getByRole("listitem").textContent).toMatch(/Heating.*Premises.*3\. Heating/);
    const empty = within(screen.getByRole("list", { name: SPEC_BUILD_TEXT.emptyPages }));
    expect(empty.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["General Questions"]);
  });

  it("names each question that does not follow a SchemeServe rule, and does not block the import for it", async () => {
    const api = specAct({
      section: ({ section: { title } }) => sectionReply(title === "1. Proposer" ? { operations: ["Phone", "Mobile"].flatMap((name) => [addQuestion("Page1", name, { controlType: `Client.${name === "Phone" ? "Phone" : "MobilePhone"}` }), addQuestion("Page1", `Shop${name}`, { controlType: `Client.${name === "Phone" ? "Phone" : "MobilePhone"}` })]), notBuilt: null } : REPLIES[title]),
    });
    const { imported } = await toBuild(api);
    await finished();
    openPages();
    const notes = within(screen.getByRole("list", { name: SPEC_BUILD_TEXT.ruleNotes })).getAllByRole("listitem").map((item) => item.textContent);
    expect(notes).toEqual([expect.stringMatching(/: Phone, ShopPhone$/), expect.stringMatching(/: Mobile, ShopMobile$/)]);
    expect(status()).toContain(SPEC_BUILD_TEXT.ready);
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
  });

  it("shows no rule note when the build follows the rules", async () => {
    await toBuild();
    await finished();
    openPages();
    expect(screen.queryByRole("list", { name: SPEC_BUILD_TEXT.ruleNotes })).toBeNull();
  });

  it("shows each condition before the import, and the reason for each one that Assist did not build", async () => {
    const operations = [
      addQuestion("Page1", "MooredYN", { controlType: "YesNo" }),
      addQuestion("Page1", "MooringName"),
      addQuestion("Page1", "EnginePower", { controlType: "Number" }),
      addQuestion("Page1", "EngineNote"),
      addQuestion("Page1", "BerthNote"),
    ];
    const conditions = [
      { show: ["MooringName"], question: "MooredYN", test: "is", answers: ["Yes"] },
      { show: ["EngineNote"], question: "EnginePower", test: "at-least", answers: ["50"] },
      { show: ["BerthNote"], question: "Berth", test: "is", answers: ["Yes"] },
      { show: ["MooringNme"], question: "MooredYN", test: "is", answers: ["Yes"] },
      { show: [], question: "MooredYN", test: "is", answers: ["No"] },
    ];
    const api = specAct({ section: ({ section: { title } }) => sectionReply(title === "1. Proposer" ? { operations, conditions, notBuilt: null } : REPLIES[title]) });
    const { imported } = await toBuild(api);
    await finished();
    openPages();
    const texts = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem").map((item) => item.textContent);
    expect(texts(SPEC_BUILD_TEXT.conditions)).toEqual([expect.stringMatching(/^MooringName shows when MooredYN is Yes\..*1\. Proposer/), expect.stringMatching(/^EngineNote shows when EnginePower is 50 or more\./)]);
    expect(texts(SPEC_BUILD_TEXT.openConditions)).toEqual([expect.stringMatching(/^BerthNote shows when Berth is Yes\..*no question "Berth".*1\. Proposer/)]);
    // Assist cannot say that a question with an unknown name is optional.
    expect(texts(SPEC_BUILD_TEXT.lostConditions)).toEqual([expect.stringMatching(/^MooringNme shows when MooredYN is Yes\..*1\. Proposer/), expect.stringMatching(/^A question shows when MooredYN is No\..*1\. Proposer/)]);
    expect(SPEC_BUILD_TEXT.lostConditionsLead).toMatch(/required and must not be/);
    // The section itself says it too, beside its other open parts.
    expect(section("1. Proposer").getByText(/no question "Berth"/)).toBeTruthy();
    // A condition that is not built does not block the import.
    expect(status()).toContain(SPEC_BUILD_TEXT.ready);
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
    const pages = [...imported[0]!.files.values()].map((bytes) => new TextDecoder().decode(bytes)).join();
    expect(pages).toMatch(/"targetQuestion":\s*"MooringName"/);
  });

  it("starts from the whole reference scheme, and says when a column goes in one of its tables", async () => {
    const reply = { operations: [addColumns("SynthPeople", "Age")], notBuilt: null };
    const api = specAct({
      plan: () => planReply({ pages: [{ title: "People", sectionIds: ["section-1"] }], notUsed: ["section-2", "section-3", "section-4"].map((sectionId) => ({ sectionId, reason: "None." })) }),
      section: () => sectionReply(reply),
    });
    const { imported } = await open(api);
    await loadReference();
    press(SPEC_PLAN_TEXT.make);
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
    importWithNoRules();
    await finished();
    openPages();
    expect(api.bodies("build-plan")[0]!.pageTitles).toEqual(expect.arrayContaining(["Client Details", "Buildings", "People", "Underwriting"]));
    expect(api.bodies("build-plan")[0]!.pageTitles).not.toContain("Cover Details");
    expect(screen.getByRole("list", { name: SPEC_BUILD_TEXT.addedColumns }).textContent).toMatch(/Age.*SynthPeople.*reference scheme/);
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
    const pages = [...imported[0]!.files.values()].map((bytes) => new TextDecoder().decode(bytes)).join();
    for (const { pageTitle } of referenceSet().questionPages) expect(pages).toContain(`"${pageTitle}"`);
  });

  it("names the page of each built item, and lists what is not on the page of the plan and each added option", async () => {
    const heating = { operations: [addQuestion("Page2", "HeatingNote"), { op: "add-option", formName: "Kind", option: { key: "Trust", value: "Trust" } }], notBuilt: null };
    const proposer = { operations: [addQuestion("Page1", "Kind", { controlType: "DropDown", options: [{ key: "Person", value: "Person" }] })], notBuilt: null };
    await toBuild(specAct({ section: ({ section: { title } }) => sectionReply(title === "3. Heating" ? heating : title === "1. Proposer" ? proposer : REPLIES[title]) }));
    await finished();
    openPages();
    fireEvent.click(section("3. Heating").getByRole("button", { name: /^Open the 2 built items/ }));
    expect(section("3. Heating").getByText(/HeatingNote.*on the page "General Questions"/)).toBeTruthy();
    const other = within(screen.getByRole("list", { name: SPEC_BUILD_TEXT.otherPages }));
    expect(other.getByRole("listitem").textContent).toMatch(/3\. Heating.*Premises.*HeatingNote.*General Questions/);
    const options = within(screen.getByRole("list", { name: SPEC_BUILD_TEXT.addedOptions }));
    expect(options.getByRole("listitem").textContent).toMatch(/Trust.*Kind.*3\. Heating/);
  });

  it("shows the checks that the reference scheme does not pass, and the pages that its bundle does not hold", async () => {
    await open();
    const set = referenceSet();
    await loadReference({ set: { ...set, riskGroups: set.riskGroups.filter(({ name }) => name !== "Main") }, unmoved: [{ kind: "page", sourceId: 2, reason: "The page has no page id." }] });
    const fails = screen.getAllByRole("alert").find((item) => item.textContent?.includes(SPEC_BUILD_TEXT.baseFails));
    expect(fails?.textContent).toMatch(/named Main/);
    expect(within(screen.getByRole("list", { name: SPEC_BUILD_TEXT.notInBase })).getByRole("listitem").textContent).toBe("Page 3 of the reference scheme: The page has no page id.");
    expect(screen.getByText(SPEC_BUILD_TEXT.referenceLead).textContent).toMatch(/copies no rule, endorsement, document, or rating.*cover of 0.*needs its own rating/);
  });

  it("keeps the specification and the build in memory only", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    await toBuild();
    await finished();
    openPages();
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("the read", () => {
  it("shows the reason for a file with no text, and keeps the Acturis input for a workbook", async () => {
    await open();
    drop("  ", "blank.md");
    expect((await screen.findByRole("alert")).textContent).toContain("no text");
    expect(screen.getByLabelText("Source workbook")).toBeTruthy();
  });

  it.each([
    ["a blank specification", "blank.md", "  ", "Source specification"],
    ["a file that is not a workbook", "notes.xlsx", "x", "Source workbook"],
  ])("keeps a finished build after %s, and shows the reason", async (_name, name, text, label) => {
    await toBuild();
    await finished();
    fireEvent.change(screen.getByRole("textbox", { name: STEP_TEXT.name }), { target: { value: "My name" } });
    fireEvent.change(screen.getByLabelText(label), { target: { files: [new File([text], name)] } });
    leaveWork();
    expect((await screen.findByRole("alert")).textContent).toContain(BUILD_TEXT.kept);
    expect(section("1. Proposer").getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: STEP_TEXT.name }).value).toBe("My name");
    expect(button(STEP_TEXT.import).disabled).toBe(false);
  });

  it("keeps a finished build and its reference after a reference bundle that Assist refuses", async () => {
    await open();
    await loadReference();
    press(SPEC_PLAN_TEXT.make);
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
    importWithNoRules();
    await finished();
    fireEvent.change(screen.getByLabelText(REFERENCE_TEXT.input), { target: { files: [new File(["x"], "bad.zip")] } });
    leaveWork();
    expect(await screen.findByText(REFERENCE_TEXT.kept("Synth Reference"))).toBeTruthy();
    expect(screen.queryByText(REFERENCE_TEXT.without)).toBeNull();
    expect(section("1. Proposer").getByText(SPEC_BUILD_TEXT.states.built)).toBeTruthy();
    expect(button(STEP_TEXT.import).disabled).toBe(false);
  });

  it("tells the person that a long text has no heading", async () => {
    await open();
    drop("word ".repeat(600));
    expect(await screen.findByText(/^Assist found no heading/)).toBeTruthy();
  });

  it("does not make the plan while a reference bundle loads", async () => {
    await open();
    const wait = deferred<ArrayBuffer>();
    const file = new File(["x"], "reference.zip");
    Object.defineProperty(file, "arrayBuffer", { value: () => wait.promise });
    fireEvent.change(screen.getByLabelText(REFERENCE_TEXT.input), { target: { files: [file] } });
    expect(button(SPEC_PLAN_TEXT.make).disabled).toBe(true);
    await act(async () => wait.resolve(new ArrayBuffer(1)));
    await waitFor(() => expect(button(SPEC_PLAN_TEXT.make).disabled).toBe(false));
  });
});

it("moves the focus to the status when a button goes away", async () => {
  await toPlan();
  press(SPEC_PLAN_TEXT.confirm);
  importWithNoRules();
  expect(document.activeElement).toBe(screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).closest("[tabindex='-1']"));
  await finished();
});

// A build keeps no page that a section added with no question.
it("shows only a page with no question that the build started from", async () => {
  await toBuild(specAct({ section: (body) => sectionReply(body.section.title === "3. Heating" ? { operations: [addColumns("Premises", "Heating")], notBuilt: null } : body.section.title === "1. Proposer" ? REPLIES["1. Proposer"] : { ...REPLIES["2. Premises"], operations: [...REPLIES["2. Premises"]!.operations, addPage("PageSpare", "Spare")] }) }));
  await finished();
  openPages();
  expect(within(screen.getByRole("list", { name: SPEC_BUILD_TEXT.emptyPages })).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["General Questions"]);
});

it("lists each page of a PDF that Assist could not read", () => {
  render(<SpecReadView source={{ file: "synth.pdf", read: { ok: true, kind: "pdf", text: SPEC, sections: [], startOnly: false, unread: [{ page: 7, reason: "no-text", detail: "The page has no text layer." }] } }} />);
  expect(screen.getByRole("alert").textContent).toContain(`${SPEC_PLAN_TEXT.unread}Page 7: The page has no text layer.`);
});

// Slice 19 Task 25.
it("shows a Markdown specification in the viewer, and no other kind", async () => {
  const read = { ok: true as const, kind: "text" as const, text: SPEC, sections: [], startOnly: false, unread: [] };
  const { rerender } = render(<SpecReadView source={{ file: "synth.md", read }} />);
  expect(await viewFile("View synth.md")).toEqual({ name: "synth.md", text: SPEC });
  rerender(<SpecReadView source={{ file: "synth.txt", read }} />);
  expect(screen.queryByRole("button", { name: /^View/ })).toBeNull();
});

describe("the status and the notes of a section", () => {
  it("leaves out each count of 0, and does not call a section on no page not built", async () => {
    await toBuild();
    await finished();
    expect(status()).toBe("The build ended. 3 sections built. 1 section has no question. The build does not cover 2 parts of the specification. Nothing blocks the import. 8 open points wait for you.");
  });

  it("counts the failed sections, and goes to the first one", async () => {
    await toBuild(specAct({ section: failFor("2. Premises") }));
    await waitFor(() => expect(status()).toMatch(/^The build ended\. 1 section built, 2 failed\. 1 section has no question\. The build does not cover 3 parts of the specification\. \d problems? blocks? the import\.$/));
    press(/^Go to the (first )?problem$/);
    expect(document.activeElement?.textContent).toBe("2. Premises");
  });

  it("cuts a long note, with a button for all of it, and does not change the words", async () => {
    const heights = [vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(200), vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(54)];
    await toBuild();
    await finished();
    const note = section("2. Premises").getByText("The referral is a rule.");
    expect(note.className).toContain("assist-says__text--short");
    fireEvent.click(section("2. Premises").getByRole("button", { name: "Read the whole note of 2. Premises" }));
    expect(note.className).not.toContain("assist-says__text--short");
    fireEvent.click(section("2. Premises").getByRole("button", { name: "Close the whole note of 2. Premises" }));
    expect(note.className).toContain("assist-says__text--short");
    for (const height of heights) height.mockRestore();
  });

  it("has no such button for a note that fits", async () => {
    await toBuild();
    await finished();
    expect(section("2. Premises").getByText("The referral is a rule.")).toBeTruthy();
    expect(section("2. Premises").queryByRole("button", { name: /whole note/ })).toBeNull();
  });
});

// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { strFromU8, unzipSync } from "fflate";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { loadedFile } from "../../../test/reference-bundle";
import { given } from "../../../test/rule-match";
import { test } from "../../../test/rule-result";
import { addPage, addQuestion, planReply, sectionReply } from "../../../test/spec-build";
import { openLines } from "../../../test/review-rows";
import { FLAT, guardRates, PATH_SPEC, pathCore, pathModel, RATED_SPEC, UNPRICED_SPEC } from "../../../test/rules-path";
import { RATINGS_HAND_OVER_TEXT } from "../../domain/build/ratings/hand-over-ratings";
import { checkBundle } from "../../domain/bundle/check";
import { readBundleFiles } from "../../domain/bundle/read";
import { noPriceText } from "../../domain/build/rules/no-price-rules";
import { decisionQuestionsText } from "../../domain/build/rules/decision-questions";
import { RULES_HAND_OVER_TEXT } from "../../domain/build/rules/hand-over-rules";
import { WARNING_REASON } from "../../domain/build/rules/warning-questions";
import { nameFor } from "../../domain/build/spec-suggest";
import { NOT_FINISHED_TEXT } from "../../jobs/import/words";
import { downloadFile } from "../../jobs/download";
import { App } from "../App";
import { BUILD_TEXT } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { LAST_LOOK_TEXT } from "./LastLook";
import { ASKED_TWICE_TEXT } from "./SpecAskedTwice";
import { DECISION_QUESTIONS_TEXT } from "./DecisionQuestions";
import { RATING_READ_TEXT } from "./rating-read-text";
import { RATING_TEXT } from "./rating-editor-words";
import { RULES_TEXT } from "./rules-review-text";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The whole way of the rules of a specification in the app (slice 18 Task 9): the build, the review, the hand over, the import, and the
// records that SchemeServe gets. The model and Core are fake. Synthetic values only.

vi.mock("../../jobs/download", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../jobs/download")>()), downloadFile: vi.fn() }));

vi.mock("../../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../client/retry")>();
  return { ...actual, READ_PAUSE_MS: 0, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

// The page uses StrictMode (src/ui/main.tsx).
beforeEach(() => configure({ asyncUtilTimeout: 10_000, reactStrictMode: true }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const ACCOUNT = 4471;
const panel = () => within(screen.getByRole("region", { name: "Proposal" }));
const button = (name: string | RegExp) => panel().getByRole<HTMLButtonElement>("button", { name });
const press = async (name: string | RegExp) => {
  await waitFor(() => expect(button(name).disabled, `${name}: ${reasons()}`).toBe(false));
  fireEvent.click(button(name));
};
const reasons = () => panel().queryByRole("list", { name: "Reasons that block the import" })?.textContent ?? "";
const item = (words: RegExp) => within(panel().getAllByRole("group").find((one) => one.dataset.rule !== undefined && words.test(one.textContent ?? ""))!);
const pressIn = (words: RegExp, name: string) => fireEvent.click(item(words).getByRole("button", { name: new RegExp(`^${name}`) }));

async function openBuild(text = PATH_SPEC, model: typeof pathModel = pathModel) {
  const core = pathCore(ACCOUNT);
  const api = fakeFetch((url, init) => {
    if (url.endsWith("/api/session")) return json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 });
    if (url.endsWith("/api/usage")) return new Response(null, { status: 204 });
    if (url.endsWith("/api/act")) return model(url, init);
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    return url.startsWith("http") ? core.answer(url, init) : json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ MasterAccountId: String(ACCOUNT), AccessGroup: "AdmSuperUsers" })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
  fireEvent.change(await panel().findByLabelText("Source specification"), { target: { files: [new File([text], "Kennel scheme.md")] } });
  await panel().findByRole("button", { name: SPEC_PLAN_TEXT.make });
  await press(SPEC_PLAN_TEXT.make);
  await panel().findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  await press(SPEC_PLAN_TEXT.confirm);
  await waitFor(() => expect(panel().getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent).toContain(SPEC_BUILD_TEXT.done));
  return core;
}

async function readRules() {
  await press(RULES_TEXT.start);
  await panel().findByRole("group", { name: RULES_TEXT.counts });
  await waitFor(() => expect(panel().queryByRole("button", { name: RULES_TEXT.stop })).toBeNull());
}

// The referral of a flat roof reads the roof of a property by itself, and the list of properties can be empty. So the person decides if a blank
// roof is correct. The choice blocks the import.
function chooseRoof() {
  expect(reasons()).toContain('Choose if a client must answer "Roof of the property"');
  fireEvent.click(within(panel().getByRole("group", { name: /^Roof of the property/ })).getByRole("radio", { name: DECISION_QUESTIONS_TEXT.setOptional }));
}

// One choice for the two referrals with no level, one for the thatch roof, and one for the warning with no place.
async function decide() {
  const level = panel().getByRole("combobox", { name: /^Authority level: .*no level/ });
  fireEvent.change(level, { target: { value: "4" } });
  fireEvent.submit(level.closest("form")!);
  pressIn(/Thatch/, RULES_TEXT.acceptWithout);
  pressIn(/ask again about the vet/, RULES_TEXT.leaveOut);
  // The number and the endorsement that Assist does not know block the import, each one by itself.
  expect(reasons()).toMatch(/2 decisions about the rules are open/);
  pressIn(/15 cats/, RULES_TEXT.acceptNumber);
  expect(reasons()).toMatch(/1 decision about the rules is open/);
  expect(button(STEP_TEXT.import).disabled).toBe(true);
  fireEvent.change(item(/A tiled roof needs/).getByRole("combobox", { name: /^Endorsement/ }), { target: { value: "0001" } });
  await waitFor(() => expect(button(STEP_TEXT.import).disabled, reasons()).toBe(false));
  // With the endorsement again, the number alone blocks too.
  pressIn(/15 cats/, RULES_TEXT.setBack);
  expect(button(STEP_TEXT.import).disabled).toBe(true);
  pressIn(/15 cats/, RULES_TEXT.acceptNumber);
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
}

const openImport = async () => {
  await press(STEP_TEXT.import);
  await panel().findByRole("heading", { name: /^Bundle of / });
};

async function confirmImport() {
  await press("Map to dev");
  await panel().findByRole("heading", { name: /^Mapping review/ });
  openLines(panel());
  fireEvent.change(panel().getByLabelText("Category id on dev"), { target: { value: "4" } });
  await press("Build the proposal");
  await waitFor(() => expect(button(/^Confirm \d+ steps? on dev$/).disabled).toBe(false));
  fireEvent.click(button(/^Confirm \d+ steps? on dev$/));
  await panel().findByRole("list", { name: "Result" });
}

const leaveOutSchedule = () => fireEvent.click(within(panel().getByRole("region", { name: "Policy Schedule" })).getByRole("checkbox", { name: "Make this document" }));

const typesOf = (rule: { actions?: { actionTypeId: number }[] }) => rule.actions?.map(({ actionTypeId }) => actionTypeId);

it("takes the decisions of the review to the records that the import creates", async () => {
  const core = await openBuild();
  expect(reasons()).toContain(RULES_HAND_OVER_TEXT.notRead);
  expect(button(STEP_TEXT.import).disabled).toBe(true);
  await readRules();
  // The review and the hand over have one count: the two referrals with no level are one decision.
  expect(panel().getByRole("status", { name: RULES_TEXT.statusLabel }).textContent).toContain(RULES_TEXT.decisions(5));
  expect(reasons()).toMatch(/5 decisions about the rules are open/);
  // The warning with no place says why, and the person solves it there.
  expect(item(/ask again about the vet/).getByText(WARNING_REASON.asked("Does a vet visit each month?"))).toBeTruthy();
  await decide();
  // The last look is beside the import.
  const step = within(panel().getByRole("region", { name: STEP_TEXT.title }));
  const left = () => step.queryByRole("list", { name: LAST_LOOK_TEXT.leftOut(1) });
  expect(left()?.textContent).toMatch(/^Warning: “Warn the broker to ask again about the vet”/);
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  expect(left()).toBeNull();
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  leaveOutSchedule();
  expect(documentCard("Statement of Fact").getByRole<HTMLInputElement>("checkbox", { name: "Show the 1 question that asks the broker to check something" }).checked).toBe(false);
  expect(core.posts).toEqual([]);

  await openImport();
  await confirmImport();
  const paths = core.posts.map(({ path }) => path);
  expect(paths[0]).toBe("/schemes/");
  expect(paths.indexOf("/endorsements/")).toBeGreaterThan(0);
  expect(paths.indexOf("/endorsements/")).toBeLessThan(paths.indexOf("/rules/"));
  const [schemeId] = [...core.schemes.keys()];
  const all = core.posts.filter(({ path }) => path === "/rules/").map(({ body }) => body as { schemeId: number; enabled: boolean; actions: { actionTypeId: number }[] });
  const isDocument = (rule: (typeof all)[number]) => JSON.stringify(rule.actions).includes("Statement of Fact");
  const rules = all.filter((rule) => !isDocument(rule));
  // The person left out the schedule. The statement has a rule for each time, and the question of the warning is not in its file.
  const templates = core.posts.filter(({ path }) => path === "/documenttemplates/").map(({ body }) => body as { name: string; attachToEmail: boolean });
  expect(templates).toMatchObject([{ name: "Statement of Fact", attachToEmail: false }]);
  expect(paths.indexOf("/documenttemplates/")).toBeLessThan(paths.indexOf("/rules/"));
  expect(all.filter(isDocument)).toHaveLength(2);
  const [template] = [...core.templates.values()] as unknown as { file: Uint8Array }[];
  const html = new TextDecoder().decode(template!.file);
  // The question of the warning is for the broker, so the client does not see it.
  expect(html).not.toContain(FLAT);
  expect(html).toContain("Wording needed");
  // The rule that removes the endorsement, the four referrals, and the two rules that add it.
  expect(rules).toHaveLength(7);
  expect(rules.every((rule) => rule.schemeId === schemeId && rule.enabled)).toBe(true);
  expect([typesOf(rules[0]!), typesOf(rules[5]!), typesOf(rules[6]!)]).toEqual([[70], [3], [3]]);
  expect(JSON.stringify(rules)).toContain("More than 20 dogs");
  expect(JSON.stringify(rules.find((rule) => JSON.stringify(rule).includes("More than 15 cats")))).toContain('"15"');
  expect(JSON.stringify(rules)).not.toContain("ask again");
  const set = core.savedSets.get(schemeId!) as unknown as { questionPages: { questions: { text: string; controlType: string }[] }[] };
  expect(set.questionPages.flatMap(({ questions }) => questions).filter(({ text }) => text === FLAT)).toMatchObject([{ controlType: "TextArea" }]);
}, 60_000);

it("imports with no rules when the person chooses it, and keeps the decisions", async () => {
  const core = await openBuild();
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  // The review says nothing about rules that the import creates.
  expect(panel().queryByText(RULES_TEXT.enabled)).toBeNull();
  expect(panel().getByText(RULES_TEXT.withoutRules)).toBeTruthy();
  expect(STEP_TEXT.withoutRulesNote).toMatch(/gets the documents, but SchemeServe does not make them by itself/);
  await openImport();
  await confirmImport();
  // The documents come with no rule that makes them.
  expect(core.posts.filter(({ path }) => path === "/documenttemplates/")).toHaveLength(2);
  expect(core.posts.map(({ path }) => path).filter((path) => /rules|endorsements/.test(path))).toEqual([]);
  expect(JSON.stringify([...core.savedSets.values()])).not.toContain(FLAT);
}, 60_000);

it("drops the old bundle when the review changes after the hand over", async () => {
  await openBuild();
  await readRules();
  await decide();
  await openImport();
  const id = () => panel().getByText("Bundle id").nextElementSibling?.textContent;
  const first = id();
  fireEvent.click(button(BUILD_TEXT.back));
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
  await openImport();
  expect(id()).toBe(first);

  // The build stays behind the import panel. A change there must not leave the old bundle in the import panel.
  const hidden = within(document.body).getAllByRole("group", { hidden: true }).find((one) => one.dataset.rule !== undefined && /Thatch/.test(one.textContent ?? ""))!;
  fireEvent.click(within(hidden).getByRole("button", { name: new RegExp(`^${RULES_TEXT.leaveOut}`), hidden: true }));
  await waitFor(() => expect(panel().queryByRole("heading", { name: /^Bundle of / })).toBeNull());
  expect(panel().getByText(BUILD_TEXT.staleBundle)).toBeTruthy();
  expect(panel().queryByRole("button", { name: "Map to dev" })).toBeNull();
  fireEvent.click(button(BUILD_TEXT.back));
  await openImport();
  expect(id()).not.toBe(first);
}, 60_000);

it("keeps the changes to the documents, asks before they go, and drops the old bundle after a change", async () => {
  await openBuild();
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  await openImport();
  const id = () => panel().getByText("Bundle id").nextElementSibling?.textContent;
  const first = id();
  fireEvent.click(button(BUILD_TEXT.back));
  leaveOutSchedule();
  fireEvent.change(panel().getByLabelText("Source specification"), { target: { files: [new File([PATH_SPEC], "Other.md")] } });
  const question = within(screen.getByRole("alertdialog"));
  expect(question.getByRole("heading").textContent).toContain("1 change to the documents");
  fireEvent.click(question.getByRole("button", { name: "Stay here" }));
  await openImport();
  expect(id()).not.toBe(first);
}, 60_000);

const rateCell = (row: string, column: string) => {
  const found = within(panel().getByRole("grid", { name: "Buildings rate" })).getAllByRole("row").find((one) => one.querySelector('[data-column="name"]')?.textContent === row);
  return found!.querySelector<HTMLElement>(`[data-column="${column}"]`)!;
};
async function editRate(row: string, value: string) {
  fireEvent.doubleClick(rateCell(row, "value"));
  const box = await within(rateCell(row, "value")).findByRole("textbox");
  fireEvent.change(box, { target: { value } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(rateCell(row, "value").textContent).toContain(value));
}

async function openRates() {
  const core = await openBuild(RATED_SPEC);
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  expect(reasons()).toContain(RATINGS_HAND_OVER_TEXT.notRead);
  expect(button(STEP_TEXT.import).disabled).toBe(true);
  await press(RATING_READ_TEXT.start);
  await panel().findByRole("grid", { name: "Buildings rate" });
  await waitFor(() => expect(panel().queryByRole("button", { name: RATING_READ_TEXT.stop })).toBeNull());
  // With no rules, nothing refers a property with a flat roof, so the person must say that it is correct.
  expect(reasons()).toMatch(/The rating refers these cases.*Buildings rate: Flat/);
  await press("Import without these referrals");
  await press("These amounts are correct");
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
  return core;
}

// The one question about the amount of each price, when it is open.
const agreeAmounts = () => panel().queryAllByRole("button", { name: "These amounts are correct" }).forEach((one) => fireEvent.click(one));

// The mapping of the rated build: its category, and the insurer that it has no name for.
async function proposeRates() {
  agreeAmounts();
  await openImport();
  await press("Map to dev");
  await panel().findByRole("heading", { name: /^Mapping review/ });
  openLines(panel());
  fireEvent.change(panel().getByLabelText("Category id on dev"), { target: { value: "4" } });
  const insurer = panel().getByRole("listitem", { name: new RegExp(RATINGS_HAND_OVER_TEXT.insurer) });
  fireEvent.click(within(insurer).getByRole("radio", { name: "Pick another insurer" }));
  fireEvent.change(await within(insurer).findByRole("combobox"), { target: { value: "1050" } });
  await press("Build the proposal");
  // The bundle has risk groups, so the import publishes the set before the rating.
  await waitFor(() => expect(panel().getByRole<HTMLInputElement>("checkbox", { name: /^Publish the saved question set .+ Required\.$/ }).checked).toBe(true));
}

async function confirmSteps() {
  await waitFor(() => expect(button(/^Confirm \d+ steps? on dev$/).disabled).toBe(false));
  fireEvent.click(button(/^Confirm \d+ steps? on dev$/));
  await panel().findByRole("list", { name: "Result" }, { timeout: 20_000 });
}

// The rating files of the import result, without the list of the files.
async function savedRatings() {
  await press(/^Download the rating file/);
  return Object.entries(unzipSync(vi.mocked(downloadFile).mock.calls.at(-1)![1] as Uint8Array)).map(([name, bytes]) => [name, strFromU8(bytes)] as const).filter(([, text]) => text.includes("Thatch"));
}

it("takes an edited rate to the three ratings, posts First Premium only, and gives the other two as files", async () => {
  const core = await openRates();
  await editRate("Thatch", "3.10");
  await proposeRates();
  await confirmSteps();
  const [posted, ...more] = core.posts.filter(({ path }) => path === "/ratings/").map(({ body }) => body);
  expect(more).toEqual([]);
  const [schemeId] = [...core.schemes.keys()];
  expect(posted).toMatchObject({ schemeId, insurerId: 1050, recordType: "First Premium" });
  // The rate of the person as a percentage, and not the 0.24 of the specification. SchemeServe holds 0.31% for £3.10 for each £1,000.
  const rows = (posted!.tables as { rows: { conditions: Record<string, unknown>[]; actions: Record<string, unknown>[] }[] }[]).flatMap(({ rows }) => rows);
  const thatch = rows.filter(({ conditions }) => conditions.some(({ value }) => value === "Thatch"));
  expect(thatch.map(({ actions }) => actions.map(({ name, value }) => [name, value]))).toEqual([[["SetRate", "0.31"]]]);
  expect(JSON.stringify(posted)).not.toMatch(/900000\d{3}/);
  expect(panel().getByText(NOT_FINISHED_TEXT.title(2))).toBeTruthy();
  const others = await savedRatings();
  expect(others.map(([name]) => /adjustment|renewal/.exec(name)?.[0])).toEqual(["adjustment", "renewal"]);
  for (const [, text] of others) {
    expect(text).toContain("Thatch");
    expect(text).toMatch(/\b0\.31\b/);
    expect(text).not.toMatch(/\b0\.24\b|900000\d{3}/);
  }
}, 90_000);

it("gives the edited rating as a file in place of the post, and a zip that loads again", async () => {
  const core = await openRates();
  await editRate("Thatch", "3.10");
  await press("Download bundle");
  await screen.findByText(/^Assist saved /);
  const [name, zip] = vi.mocked(downloadFile).mock.calls.at(-1)!;
  const read = await readBundleFiles([loadedFile(name, new Uint8Array(await (zip as Blob).arrayBuffer()))]);
  if (!read.ok) throw new Error(read.refusal);
  const check = await checkBundle(read.files);
  expect(check.problems).toEqual([]);
  expect(check.manifest?.ratings).toHaveLength(3);
  await proposeRates();
  await press(/^Take .+ as a file, do not post it/);
  await confirmSteps();
  expect(core.posts.filter(({ path }) => path === "/ratings/")).toEqual([]);
  const parts = await savedRatings();
  expect(parts).toHaveLength(3);
  for (const [, text] of parts) {
    expect(text).toMatch(/\b0\.31\b/);
    expect(text).not.toMatch(/\b0\.24\b/);
  }
}, 90_000);

// The browser asks when the page stops the event.
const asksAtReload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));

it("stops the import for a text that the rating did not take, and names its cell", async () => {
  await openRates();
  fireEvent.doubleClick(rateCell("Thatch", "value"));
  const box = await within(rateCell("Thatch", "value")).findByRole("textbox");
  fireEvent.change(box, { target: { value: "3.1o" } });
  fireEvent.blur(box);
  expect(reasons()).toContain(RATINGS_HAND_OVER_TEXT.refused(["Buildings rate, Thatch"]));
  expect(button(STEP_TEXT.import).disabled).toBe(true);
  expect(button("Download bundle").disabled).toBe(true);
  fireEvent.keyDown(box, { key: "Escape" });
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
}, 60_000);

it("asks before a reload drops the work of the build", async () => {
  expect(asksAtReload()).toBe(false);
  await openRates();
  await editRate("Thatch", "3.10");
  expect(asksAtReload()).toBe(true);
  cleanup();
  expect(asksAtReload()).toBe(false);
}, 60_000);

it("imports with no ratings when the person chooses it, asks before the changes go, and drops the old bundle after a change", async () => {
  const core = await openRates();
  await openImport();
  const id = () => panel().getByText("Bundle id").nextElementSibling?.textContent;
  const first = id();
  fireEvent.click(button(BUILD_TEXT.back));
  await editRate("Tile", "0.95");
  fireEvent.change(panel().getByLabelText("Source specification"), { target: { files: [new File([PATH_SPEC], "Other.md")] } });
  const question = within(screen.getByRole("alertdialog"));
  expect(question.getByRole("heading").textContent).toContain("a rating with 3 changes");
  fireEvent.click(question.getByRole("button", { name: "Stay here" }));
  await openImport();
  expect(id()).not.toBe(first);
  fireEvent.click(button(BUILD_TEXT.back));
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  expect(panel().getByText(RATING_READ_TEXT.withoutRatings)).toBeTruthy();
  await openImport();
  await confirmImport();
  expect(core.posts.filter(({ path }) => path === "/ratings/")).toEqual([]);
  expect(JSON.stringify([...core.savedSets.values()])).not.toContain("BuildingsSICalc");
}, 90_000);

it("shows the questions, the rules, the rates, the documents, and the hand over in this order, and names the rule of a cell that refers", async () => {
  await openRates();
  const titles = panel().getAllByRole("heading").map(({ textContent }) => textContent);
  const at = [SPEC_BUILD_TEXT.pages, RULES_TEXT.title, RATING_READ_TEXT.title, "Documents", STEP_TEXT.title].map((title) => titles.indexOf(title));
  expect(at.every((place, index) => place > (at[index - 1] ?? -1))).toBe(true);
  // The read and the editor are one card with one title.
  expect(titles.filter((title) => title === "Rating" || title === "Rates")).toEqual(["Rating"]);
  const card = within(panel().getByRole("region", { name: "Rating" }));
  expect(card.getByRole("status", { name: "Rating" }).compareDocumentPosition(card.getByRole("grid", { name: "Buildings rate" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // With no rules, no rule refers the case.
  expect(rateCell("Flat", "referral").textContent).toContain(RATING_TEXT.noRule);
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  expect(rateCell("Flat", "referral").textContent).toBe(RATING_TEXT.refers);
  await readRules();
  expect(rateCell("Flat", "referral").textContent).toContain("Refer a property with a flat roof");
}, 60_000);

it("refers a case with a cover that has no price, with the level of the other referrals, and the switch takes the rule away", async () => {
  const REASON = noPriceText("Vet liability");
  const core = await openBuild(UNPRICED_SPEC);
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  await readRules();
  // A column of the properties has the same name as the question of this warning.
  pressIn(/^Shows a warning when .*material of the roof/, RULES_TEXT.leaveOut);
  chooseRoof();
  await decide();
  await press(RATING_READ_TEXT.start);
  await panel().findByRole("grid", { name: "Buildings rate" });
  await waitFor(() => expect(panel().queryByRole("button", { name: RATING_READ_TEXT.stop })).toBeNull());
  const textOfBundle = async () => {
    vi.mocked(downloadFile).mockClear();
    await press("Download bundle");
    await waitFor(() => expect(vi.mocked(downloadFile)).toHaveBeenCalled());
    const [, zip] = vi.mocked(downloadFile).mock.calls.at(-1)!;
    return Object.values(unzipSync(new Uint8Array(await (zip as Blob).arrayBuffer()))).map((bytes) => strFromU8(bytes)).join("\n");
  };
  // With no ratings, no cover has a price, so the rule is not in the bundle.
  expect(await textOfBundle()).not.toContain(REASON);
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  agreeAmounts();
  // The rating reads the roof too now, so the person chooses again.
  chooseRoof();
  // The text about the vet comes after the text of IPT, so the person looks at it one time.
  fireEvent.click(panel().getByRole("button", { name: "Use the prices without these words" }));
  const covers = within(panel().getByRole("region", { name: RATING_TEXT.referrals }));
  expect(covers.getByText(/A case with this cover or charge refers .*authority level 4/)).toBeTruthy();
  // A rule of the specification refers the flat roof, so its cell needs no other rule.
  expect(covers.getByText(/^Flat: a rule of the specification/)).toBeTruthy();
  const pick = (name: string) => fireEvent.click(covers.getByRole("radio", { name }));
  pick(RATING_TEXT.without);
  expect(await textOfBundle()).not.toContain(REASON);
  pick(RATING_TEXT.refer);
  expect(await textOfBundle()).toContain(REASON);
  await proposeRates();
  await confirmSteps();
  const rules = core.posts.filter(({ path }) => path === "/rules/").map(({ body }) => JSON.stringify(body)).filter((text) => text.includes(REASON));
  expect(rules).toHaveLength(1);
  expect(rules[0]).toContain("VetYN");
  expect(rules[0]).toMatch(/"4"|:4[,}]/);
}, 90_000);

const documentsPart = () => within(panel().getByRole("region", { name: "Documents" }));
const documentCard = (name: string) => within(panel().getByRole("region", { name }));
const NO_RULE = /no rule makes this document/;

it("says in the documents that no rule makes them, when the person imports with no rules", async () => {
  await openBuild();
  const text = () => panel().getByRole("region", { name: "Documents" }).textContent;
  expect(text()).toMatch(/A rule makes the document\./);
  expect(text()).not.toMatch(NO_RULE);
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  for (const open of documentsPart().queryAllByRole("button", { name: /built items?$/ })) fireEvent.click(open);
  for (const name of ["Statement of Fact", "Policy Schedule"]) {
    expect(documentCard(name).getByText(NO_RULE).textContent).toMatch(/times have no effect/);
  }
  expect(text()).not.toMatch(/A rule makes the document\.|When SchemeServe makes this document|SchemeServe makes the document at/);
}, 60_000);

it("names the open decisions of the documents in the status, says that they do not block, and goes to them", async () => {
  await openBuild();
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
  const count = Number(/^(\d+) decision/.exec(documentsPart().getByRole("status").textContent!)![1]);
  expect(count).toBeGreaterThan(0);
  expect(panel().getByText(SPEC_BUILD_TEXT.documents(count))).toBeTruthy();
  expect(documentsPart().getByText(/do not block the import.*"Wording needed"/)).toBeTruthy();
  fireEvent.click(button(SPEC_BUILD_TEXT.toDocuments));
  expect(document.activeElement?.textContent).toBe("Documents");
}, 60_000);

it("goes to the rules when only the rules block, and to the rates when only the rates block", async () => {
  await openBuild(RATED_SPEC);
  const go = () => fireEvent.click(button(/^Go to the (first )?problem$/));
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  go();
  expect(document.activeElement?.textContent).toBe(RULES_TEXT.title);
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  go();
  expect(document.activeElement?.textContent).toBe(RATING_READ_TEXT.title);
  // Both parts block, so the button goes to the first one, and each reason goes to its part.
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  go();
  expect(document.activeElement?.textContent).toBe(RULES_TEXT.title);
  const line = (text: string) => within(within(panel().getByRole("list", { name: "Reasons that block the import" })).getByText(text).closest("li")!);
  fireEvent.click(line(RATINGS_HAND_OVER_TEXT.notRead).getByRole("button", { name: `Go to "${RATING_READ_TEXT.title}"` }));
  expect(document.activeElement?.textContent).toBe(RATING_READ_TEXT.title);
  fireEvent.click(line(RULES_HAND_OVER_TEXT.notRead).getByRole("button", { name: `Go to "${RULES_TEXT.title}"` }));
  expect(document.activeElement?.textContent).toBe(RULES_TEXT.title);
}, 60_000);

it("ends the changes of the documents after a download with no rules, but not a change of the times", async () => {
  await openBuild();
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  const loadOther = () => fireEvent.change(panel().getByLabelText("Source specification"), { target: { files: [new File([PATH_SPEC], "Other.md")] } });
  const asked = () => {
    loadOther();
    const title = within(screen.getByRole("alertdialog")).getByRole("heading").textContent;
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stay here" }));
    return title;
  };
  const save = async () => {
    vi.mocked(downloadFile).mockClear();
    await press("Download bundle");
    await waitFor(() => expect(downloadFile).toHaveBeenCalled());
  };
  fireEvent.change(documentCard("Statement of Fact").getByLabelText("Name of the document"), { target: { value: "Facts" } });
  expect(asked()).toMatch(/document/);
  const times = () => fireEvent.click(documentCard("Statement of Fact").getByRole("checkbox", { name: "Lapsed" }));
  times();
  await save();
  await screen.findByText(/^Assist saved /);
  expect(asked()).toMatch(/document/);
  // With the times of the start again, the zip has all of the changes, so the page asks nothing.
  times();
  await save();
  await screen.findByText(/^Assist saved /);
  loadOther();
  expect(screen.queryByRole("alertdialog")).toBeNull();
}, 60_000);

// The person accepts a suggested question after the review of the rules. The preview then shows what the file of the import has.
it("puts a question that the person accepts late in the preview and in the file", async () => {
  const late = "Did a talk with the client happen?";
  const suggestion = { quotes: ["Refer a thatch roof"], question: late, controlType: "YesNo", options: [], table: null, page: null, reason: "The rule needs it." };
  const core = await openBuild(PATH_SPEC, (url, init) => {
    const body = String(init.body);
    return body.includes('"build-suggest"') && body.includes("thatch roof") ? sectionReply({ suggestions: [suggestion], notes: [] }) : pathModel(url, init);
  });
  fireEvent.click(documentCard("Statement of Fact").getByRole("button", { name: /preview/i }));
  const shown = () => [...documentCard("Statement of Fact").getByText(/Made-up answers/).closest(".document-preview")!.querySelectorAll(".document-preview__page th, .document-preview__page h4, .document-preview__page p")].map(({ textContent }) => textContent!);
  await readRules();
  await decide();
  expect(shown().join()).not.toContain(late);
  fireEvent.click(panel().getByRole("button", { name: /^Accept.*talk with the client/i }));
  await waitFor(() => expect(shown().join()).toContain(late));
  const preview = shown();
  await openImport();
  await confirmImport();
  const [statement] = [...core.templates.values()].map(({ file }) => new DOMParser().parseFromString(new TextDecoder().decode(file as Uint8Array), "text/html").body.textContent!);
  expect(preview.filter((text) => !statement!.includes(text.replace(/ [12]$/, "")))).toEqual([]);
}, 60_000);

it("stops at a value that can be a slip, goes to its question, and goes on after the answer", async () => {
  await openRates();
  await editRate("Tile", "850");
  const text = /850 is very high for a rate for each £1,000\. Say if it is correct\./;
  await waitFor(() => expect(reasons()).toMatch(text));
  expect(button(STEP_TEXT.import).disabled).toBe(true);
  fireEvent.click(button(/^Go to the (first )?problem$/));
  expect(document.activeElement?.tagName).toBe("LI");
  expect(document.activeElement?.textContent).toMatch(text);
  fireEvent.click(within(document.activeElement as HTMLElement).getByRole("button", { name: "Use the rate" }));
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
}, 60_000);

it("refers a cell of the rating that no rule of the specification refers, and the switch takes the rule away", async () => {
  // The same specification with no rule for the flat roof.
  const core = await openBuild(RATED_SPEC.replace("- Refer a property with a flat roof\n", ""));
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  await readRules();
  pressIn(/^Shows a warning when .*material of the roof/, RULES_TEXT.leaveOut);
  await decide();
  await press(RATING_READ_TEXT.start);
  await panel().findByRole("grid", { name: "Buildings rate" });
  await waitFor(() => expect(panel().queryByRole("button", { name: RATING_READ_TEXT.stop })).toBeNull());
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  const flat = () => within(panel().getByRole("region", { name: RATING_TEXT.referrals })).getByRole<HTMLInputElement>("checkbox", { name: "Flat" });
  const note = () => panel().getByRole("list", { name: STEP_TEXT.notes }).textContent;
  // The rating also refers a property with the cover and no sum insured.
  expect(note()).toContain(RATINGS_HAND_OVER_TEXT.refersCells(['Buildings rate: Flat and No answer to "Sum insured of the buildings"'], 4));
  fireEvent.click(flat());
  expect(note()).toContain(RATINGS_HAND_OVER_TEXT.withoutCells(["Buildings rate: Flat"]));
  fireEvent.click(flat());
  await proposeRates();
  await confirmSteps();
  const rules = core.posts.filter(({ path }) => path === "/rules/").map(({ body }) => JSON.stringify(body)).filter((text) => text.includes("Buildings rate, Flat: the rating refers this case"));
  expect(rules).toHaveLength(1);
  expect(rules[0]).toContain('"Flat"');
}, 90_000);

it("still asks about a choice for a referral of the rating after a download with no rules", async () => {
  await openBuild(RATED_SPEC.replace("- Refer a property with a flat roof\n", ""));
  await press(RATING_READ_TEXT.start);
  await panel().findByRole("grid", { name: "Buildings rate" });
  await waitFor(() => expect(panel().queryByRole("button", { name: RATING_READ_TEXT.stop })).toBeNull());
  fireEvent.change(within(panel().getByRole("region", { name: RATING_TEXT.referrals })).getByRole("combobox"), { target: { value: "8" } });
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRules }));
  fireEvent.click(panel().getByRole("button", { name: "Import without these referrals" }));
  agreeAmounts();
  vi.mocked(downloadFile).mockClear();
  await press("Download bundle");
  await waitFor(() => expect(downloadFile).toHaveBeenCalled());
  await screen.findByText(/^Assist saved /);
  fireEvent.change(panel().getByLabelText("Source specification"), { target: { files: [new File([PATH_SPEC], "Other.md")] } });
  expect(within(screen.getByRole("alertdialog")).getByRole("heading").textContent).toMatch(/rating/);
}, 90_000);

// A decline that needs a fact with no question. The person writes the question at the rule.
async function buildWithLack() {
  const written = "In which country is the kennel?";
  const rule = "Decline a kennel outside the home country";
  const calls: string[] = [];
  // The name that the build gave to the question, from the set in a call.
  const nameIn = (value: unknown): string | undefined => {
    if (typeof value !== "object" || value === null) return undefined;
    const { text, name } = value as { text?: unknown; name?: unknown };
    if (text === written && typeof name === "string") return name;
    return Object.values(value).map(nameIn).find((found) => found !== undefined);
  };
  const core = await openBuild(RATED_SPEC.replace("- Refer more than 20 dogs\n", `- Refer more than 20 dogs\n- ${rule}\n`), async (url, init) => {
    const body = JSON.parse(String(init.body)) as { task: string; units?: { id: string; text: string }[] };
    calls.push(String(init.body));
    const unit = body.units?.find(({ text }) => text.includes(rule));
    if (body.task !== "build-rules" || unit === undefined) return pathModel(url, init);
    const name = nameIn(body);
    const reply = ((await (await pathModel(url, init)).json()) as { reply: { units: { unitId: string; results: object[] }[] } }).reply;
    const result = given(rule, { kind: "decline", reason: "Outside the home country", authorityLevel: null, ...(name === undefined ? { anyOf: [], untested: "The country of the kennel", untestedKinds: ["missing-fact"] } : { anyOf: [[test(name, "is", "Other")]] }) });
    return sectionReply({ units: reply.units.map((one) => (one.unitId === unit.id ? { ...one, results: [result] } : one)) });
  });
  const readRates = async () => {
    await press(RATING_READ_TEXT.start);
    await panel().findByRole("grid", { name: "Buildings rate" });
    await waitFor(() => expect(panel().queryByRole("button", { name: RATING_READ_TEXT.stop })).toBeNull());
  };
  const write = async () => {
    pressIn(/home country/, "Add a question");
    const form = within(await panel().findByRole("form", { name: /^New question/ }));
    fireEvent.change(form.getByLabelText(/^Question/), { target: { value: written } });
    fireEvent.change(form.getByLabelText(/^Answers to choose/), { target: { value: "Home\nOther" } });
    fireEvent.change(form.getByLabelText(/^Place/), { target: { value: "page:PageKennel" } });
    const before = calls.length;
    await waitFor(() => expect(form.getByRole<HTMLButtonElement>("button", { name: /^Add the question/ }).disabled).toBe(false));
    fireEvent.click(form.getByRole("button", { name: /^Add the question/ }));
    await waitFor(() => expect(calls.slice(before).some((body) => body.includes('"build-rules"') && body.includes(written))).toBe(true));
    await waitFor(() => expect(panel().queryByRole("button", { name: RULES_TEXT.stop })).toBeNull());
    await waitFor(() => expect(panel().queryByRole("form", { name: /^New question/ })).toBeNull());
  };
  return { core, calls, written, readRates, write };
}

it("gives a question that the person writes to the call that reads the rates", async () => {
  const { calls, written, readRates, write } = await buildWithLack();
  await readRules();
  await write();
  await readRates();
  const rates = calls.filter((body) => body.includes('"build-ratings"'));
  expect(rates.length).toBeGreaterThan(0);
  expect(rates.every((body) => body.includes(written))).toBe(true);
}, 60_000);

it("takes a question that the person writes to the set, the documents, and the rules, and keeps the decisions of the rating when it reads the rules again", async () => {
  const { core, written, readRates, write } = await buildWithLack();
  await readRules();
  await readRates();
  // An edit, and the answer to its question.
  await editRate("Tile", "850");
  const slip = /850 is very high for a rate for each £1,000/;
  await waitFor(() => expect(reasons()).toMatch(slip));
  fireEvent.click(panel().getByRole("button", { name: "Use the rate" }));
  await waitFor(() => expect(reasons()).not.toMatch(slip));
  agreeAmounts();

  await write();
  expect(rateCell("Tile", "value").textContent).toContain("850");
  expect(reasons()).not.toMatch(slip);

  pressIn(/^Shows a warning when .*material of the roof/, RULES_TEXT.leaveOut);
  chooseRoof();
  await decide();
  await proposeRates();
  await confirmSteps();
  const rules = core.posts.filter(({ path }) => path === "/rules/").map(({ body }) => JSON.stringify(body));
  expect(rules.filter((text) => text.includes("Outside the home country"))).toHaveLength(1);
  const [set] = [...core.savedSets.values()];
  expect(JSON.stringify(set)).toContain(written);
  const files = [...core.templates.values()].map(({ file }) => new TextDecoder().decode(file as Uint8Array));
  expect(files.some((text) => text.includes(written))).toBe(true);
  // SchemeServe holds 85% for £850 for each £1,000.
  expect(core.posts.filter(({ path }) => path === "/ratings/").map(({ body }) => JSON.stringify(body)).join()).toMatch(/"SetRate","parameter":"[^"]*","value":"85"/);
}, 120_000);

const GUARD = "Does a guard walk the site at night?";
// The build with an accepted question about a guard, and the rates that use it.
async function openGuard(without: string | null) {
  const suggestion = { quotes: ["A site with a night guard has a loading of 10%"], question: GUARD, controlType: "YesNo", options: [], table: null, page: null, reason: "The loading needs it." };
  let reads = 0;
  await openBuild(`${RATED_SPEC}- A site with a night guard has a loading of 10%, and a site with no guard ${without === null ? "is referred" : `has ${without}%`}\n`, async (url, init) => {
    const body = String(init.body);
    if (body.includes('"build-suggest"')) return sectionReply({ suggestions: body.includes("night guard") ? [suggestion] : [], notes: [] });
    if (!body.includes('"build-ratings"')) return pathModel(url, init);
    reads += 1;
    return sectionReply(guardRates(JSON.parse(body).units, nameFor({ text: GUARD, type: "YesNo" }), without));
  });
  fireEvent.click(await panel().findByRole("button", { name: /^Accept.*guard walk/i }));
  await press(RATING_READ_TEXT.start);
  const box = await panel().findByRole<HTMLInputElement>("checkbox", { name: DECISION_QUESTIONS_TEXT.isRequired(GUARD) });
  await waitFor(() => expect(panel().queryByRole("button", { name: RATING_READ_TEXT.stop })).toBeNull());
  return { box, reads: () => reads, note: () => panel().getByRole("list", { name: STEP_TEXT.notes }).textContent! };
}

// Slice 18: a price uses a suggested question. The choice about the question starts no call.
it("makes a suggested question required when a loading uses it, with no new call", async () => {
  const { box, reads, note } = await openGuard("0");
  const before = reads();
  expect([box.checked, panel().queryByText(DECISION_QUESTIONS_TEXT.required({ uses: ["price"], empty: ["price"] })) !== null]).toEqual([true, true]);
  expect(note()).toContain(decisionQuestionsText.requiredForPrice([`"${GUARD}"`]));
  fireEvent.click(box);
  expect(box.checked).toBe(false);
  expect(note()).toMatch(/optional, and a price uses [^.]*Does a guard walk/);
  fireEvent.click(box);
  await waitFor(() => expect(box.checked).toBe(true));
  expect(reads()).toBe(before);
}, 60_000);

it("makes a suggested question required when a referral of the rating uses it", async () => {
  const { note } = await openGuard(null);
  expect(note()).not.toMatch(/a decline or a referral uses/);
  fireEvent.change(within(panel().getByRole("region", { name: RATING_TEXT.referrals })).getByRole("combobox"), { target: { value: "8" } });
  await waitFor(() => expect(panel().queryByText(DECISION_QUESTIONS_TEXT.required({ uses: ["price", "refer"], empty: ["rule", "price"] }))).not.toBeNull());
  expect(note()).toContain(decisionQuestionsText.required([`"${GUARD}"`]));
}, 60_000);

// Slice 11: two sections built the same questions. The rules, the conditions, the rates, the documents, the endorsement, and the warning of the bundle name
// only the ones that stay, also when the person changes the choice after the reading.
it("has no name of a question that went in any part of the bundle", async () => {
  const PAIRS = [["VetYN", "OtherVetYN"], ["VetName", "OtherVetName"], ["FenceYN", "OtherFenceYN"], ["Roof", "OtherRoof"]] as const;
  const [first, second] = [PAIRS.map(([name]) => name), PAIRS.map(([, name]) => name)];
  // A whole form name, also as a token such as "[VetYN_Value]", but not the column MP_Roof.
  const named = (text: string, names: readonly string[]) => names.filter((name) => new RegExp(`(?<![A-Za-z0-9_])${name}(?![A-Za-z0-9])`).test(text));
  // The names of the calls that a set with one of each pair must not have.
  const asked: string[] = [];
  const vetName = (page: string, name: string) => addQuestion(page, name, { text: "What is the name of the vet?" });
  // Each page also has a question of its own that shows for the vet, so its condition must go to the question that stays.
  const showName = (vet: string, ...names: string[]) => [{ show: names, question: vet, test: "is", answers: ["Yes"] }];
  const ownOf = (page: string, name: string, text: string) => addQuestion(page, name, { text });
  const loading = "- A site with a night guard has a loading of 10%, and a site with no guard has 5%\n";
  const spec = (UNPRICED_SPEC + loading).replaceAll("- Number of dogs\n", "- Number of dogs\n- If a vet visits\n- Name of the vet\n- If the site has a fence\n") + "\n## 9. More questions\n\nI forgot to say it before. Ask if a vet visits, the name of the vet, if the site has a fence, and the material of the roof.\n";
  const core = await openBuild(spec, async (url, init) => {
    const text = String(init.body);
    const body = JSON.parse(text) as { task: string; section?: { title: string }; sections?: { id: string; title: string }[]; units?: { id: string; text: string }[] };
    if (body.task === "build-plan") {
      const idOf = (words: string) => body.sections!.find(({ title }) => title.includes(words))!.id;
      const pages = [{ title: "Kennel", sectionIds: [idOf("1. Questions")] }, { title: "Visits", sectionIds: [idOf("More questions")] }];
      return planReply({ pages, notUsed: body.sections!.map(({ id }) => id).filter((id) => !pages.some(({ sectionIds }) => sectionIds.includes(id))).map((sectionId) => ({ sectionId, reason: "It asks no question." })) });
    }
    const reply = async () => ((await (await pathModel(url, init)).json()) as { reply: { operations: { op: string; question?: { formName: string } }[] } }).reply;
    if (body.task === "build-page") {
      const own = await reply();
      if (!body.section!.title.includes("More")) return sectionReply({ ...own, operations: [...own.operations, vetName("PageKennel", "VetName"), ownOf("PageKennel", "VetTown", "In which town is the vet?")], conditions: showName("VetYN", "VetName", "VetTown") });
      const again = own.operations.filter(({ question }) => first.includes((question?.formName ?? "") as (typeof first)[number]));
      const copies = again.map((one) => ({ ...one, page: "PageVisits", question: { ...one.question, formName: `Other${one.question!.formName}` } }));
      return sectionReply({ operations: [addPage("PageVisits", "Visits"), ...copies, vetName("PageVisits", "OtherVetName"), ownOf("PageVisits", "VisitDay", "On which day does the vet come?")], conditions: showName("OtherVetYN", "OtherVetName", "VisitDay"), notBuilt: null });
    }
    if (body.task !== "build-rules" && body.task !== "build-ratings") return pathModel(url, init);
    // The model names the questions that the call has.
    const isOther = text.includes('"name":"OtherVetYN"');
    asked.push(...(isOther ? first : second).filter((name) => text.includes(`"name":"${name}"`)));
    // A loading by the vet, so the rating names a question of a pair.
    const own = JSON.stringify(body.task === "build-ratings" ? guardRates(body.units!, "VetYN", "5") : await reply());
    return sectionReply(JSON.parse(isOther ? PAIRS.reduce((all, [name, other]) => all.replaceAll(`"question":"${name}"`, `"question":"${other}"`), own) : own));
  });
  const twice = () => within(panel().getByRole("region", { name: ASKED_TWICE_TEXT.title }));
  const keepAll = (page: string) => {
    for (const { textContent } of twice().getAllByRole("button", { name: `Keep the one on page "${page}"` })) {
      fireEvent.click(twice().getAllByRole("button", { name: textContent! })[0]!);
      const box = screen.queryByRole("alertdialog");
      if (box !== null) fireEvent.click(within(box).getByRole("button", { name: "Yes, change the question" }));
    }
  };
  // The file of a document is base64 in the bundle.
  const withFiles = (text: string) => text.replace(/[A-Za-z0-9+/]{200,}={0,2}/g, (file) => atob(file));
  const partsOfBundle = async () => {
    vi.mocked(downloadFile).mockClear();
    await press("Download bundle");
    await waitFor(() => expect(vi.mocked(downloadFile)).toHaveBeenCalled());
    const [, zip] = vi.mocked(downloadFile).mock.calls.at(-1)!;
    return Object.entries(unzipSync(new Uint8Array(await (zip as Blob).arrayBuffer()))).map(([name, bytes]) => [name, withFiles(strFromU8(bytes))] as const);
  };

  const ratesRead = () => waitFor(() => expect(panel().queryByRole("button", { name: RATING_READ_TEXT.stop })).toBeNull());
  // "Roof" is also a word of the texts, so only its other name can prove something.
  const isGone = (parts: Awaited<ReturnType<typeof partsOfBundle>>, gone: readonly string[], kept: readonly string[]) => {
    expect(parts.flatMap(([file, text]) => named(text, gone.filter((name) => name !== "Roof")).map((name) => `${file}: ${name}`))).toEqual([]);
    // Each part names the question that stays, so the test above looks at real references.
    return Object.fromEntries(parts.map(([file, text]) => [file, named(text, kept)] as const).filter(([, names]) => names.length > 0));
  };

  // The set has the conditions and the warning. Each other part must name a pair too, or the test proves nothing about it.
  const partsWith = ([vet, vetsName, fence, roof]: readonly string[]) => ({
    "question-set-1.json": [vet, vetsName, fence, roof],
    "rules-1.json": expect.arrayContaining([vet, fence, roof]),
    "ratings-1.json": expect.arrayContaining([vet]),
    "templates-1.json": expect.arrayContaining([vet, vetsName, fence]),
  });
  keepAll("Visits");
  // The decisions of the rules alone then open the import.
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  await readRules();
  chooseRoof();
  await decide();
  await press(RATING_READ_TEXT.start);
  await ratesRead();
  fireEvent.click(panel().getByRole("checkbox", { name: STEP_TEXT.withoutRatings }));
  const noWords = () => {
    agreeAmounts();
    const button = panel().queryByRole("button", { name: "Use the prices without these words" });
    if (button !== null) fireEvent.click(button);
  };
  noWords();
  // The rating reads the roof too now, so the person chooses again.
  chooseRoof();
  expect(isGone(await partsOfBundle(), first, second)).toMatchObject(partsWith(second));
  keepAll("Kennel");
  await press(RATING_READ_TEXT.readGone);
  // The answer about the words is a change of the person.
  fireEvent.click(screen.getByRole("button", { name: "Yes, read them again" }));
  await ratesRead();
  const again = () => panel().queryAllByRole("button", { name: /^Read this text again: / });
  for (let left = again().length; left > 0 && again().length > 0; left -= 1) {
    fireEvent.click(again()[0]!);
    await waitFor(() => expect(panel().queryByRole("button", { name: RULES_TEXT.stop })).toBeNull());
  }
  // The decisions of before need an answer again, because their question is another one now.
  pressIn(/^Shows a warning when .*material of the roof/, RULES_TEXT.leaveOut);
  pressIn(/^Shows a warning when .*vet visit/, RULES_TEXT.leaveOut);
  pressIn(/Thatch/, RULES_TEXT.acceptWithout);
  const level = item(/^Refers when .*vet visit/).getByRole("combobox", { name: /^Authority level/ });
  fireEvent.change(level, { target: { value: "4" } });
  fireEvent.change(item(/A tiled roof needs/).getByRole("combobox", { name: /^Endorsement/ }), { target: { value: "0001" } });
  noWords();
  pressIn(/^Refers when .*vet visit/, "Accept");
  pressIn(/A tiled roof needs/, "Accept");
  expect(isGone(await partsOfBundle(), second, first)).toMatchObject(partsWith(first));
  expect(asked).toEqual([]);
}, 120_000);

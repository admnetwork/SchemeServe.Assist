// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openLines } from "../../../test/review-rows";
import { FLAT, PATH_SPEC, pathCore, pathModel } from "../../../test/rules-path";
import { RULES_HAND_OVER_TEXT } from "../../domain/build/rules/hand-over-rules";
import { WARNING_REASON } from "../../domain/build/rules/warning-questions";
import { App } from "../App";
import { BUILD_TEXT } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { RULES_TEXT } from "./rules-review-text";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The whole way of the rules of a specification in the app (slice 18 Task 9): the build, the review, the hand over, the import, and the
// records that SchemeServe gets. The model and Core are fake. Synthetic values only.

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
  await waitFor(() => expect(button(name).disabled).toBe(false));
  fireEvent.click(button(name));
};
const reasons = () => panel().queryByRole("list", { name: "Reasons that block the import" })?.textContent ?? "";
const item = (words: RegExp) => within(panel().getAllByRole("group").find((one) => one.dataset.rule !== undefined && words.test(one.textContent ?? ""))!);
const pressIn = (words: RegExp, name: string) => fireEvent.click(item(words).getByRole("button", { name: new RegExp(`^${name}`) }));

async function openBuild() {
  const core = pathCore(ACCOUNT);
  const api = fakeFetch((url, init) => {
    if (url.endsWith("/api/session")) return json(200, { environment: "dev", accessGroup: "AdmSuperUsers", userId: 42 });
    if (url.endsWith("/api/usage")) return new Response(null, { status: 204 });
    if (url.endsWith("/api/act")) return pathModel(url, init);
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    return url.startsWith("http") ? core.answer(url, init) : json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken({ MasterAccountId: String(ACCOUNT), AccessGroup: "AdmSuperUsers" })}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
  fireEvent.change(await panel().findByLabelText("Source specification"), { target: { files: [new File([PATH_SPEC], "Kennel scheme.md")] } });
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
  await waitFor(() => expect(button(STEP_TEXT.import).disabled).toBe(false));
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
  leaveOutSchedule();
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
  // The person left out the schedule. The statement has a rule for each time, and the question of the warning is in its file.
  const templates = core.posts.filter(({ path }) => path === "/documenttemplates/").map(({ body }) => body as { name: string; attachToEmail: boolean });
  expect(templates).toMatchObject([{ name: "Statement of Fact", attachToEmail: false }]);
  expect(paths.indexOf("/documenttemplates/")).toBeLessThan(paths.indexOf("/rules/"));
  expect(all.filter(isDocument)).toHaveLength(2);
  const [template] = [...core.templates.values()] as unknown as { file: Uint8Array }[];
  const html = new TextDecoder().decode(template!.file);
  expect(html).toContain(FLAT);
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

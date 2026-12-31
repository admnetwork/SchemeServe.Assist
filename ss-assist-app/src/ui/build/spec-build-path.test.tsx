// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { importWithNoRules } from "../../../test/no-rules";
import { choicesReply } from "../../../test/fake-ai";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { correction } from "../../../test/spec-kennel";
import { addColumns, addPage, addQuestion, addTable } from "../../../test/spec-build";
import { specSections } from "../../domain/build/spec-sections";
import worker, { type Env } from "../../worker/index";
import { App } from "../App";
import { BUILD_TEXT } from "./BuildPanel";
import { STEP_TEXT } from "./HandOverStep";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The whole path of a specification build in the app (slice 11 Task 22): the start card, the specification of E4, the real
// act route with a fake AI binding, and the import panel. The specification is fake, and Nic approved it for tests.

const REPLIES = [
  { operations: [addQuestion("Page1", "TradingName"), addQuestion("Page1", "ProposerType", { controlType: "DropDown", options: [{ key: "Company", value: "Company" }, { key: "Person", value: "Person" }] })], notBuilt: null },
  { operations: [addQuestion("Page1", "PolicyTerm")], notBuilt: null },
  { operations: [addPage("PageRisk", "Property Risk"), addTable("PageRisk", "Premises", ["Street", "YearBuilt"])], notBuilt: "The referral is a rule." },
  { operations: [addColumns("Premises", "BuildingsCover")], notBuilt: null },
  { operations: [addTable("PageRisk", "PastClaims", ["ClaimDate"], { controlType: "TableControl" })], notBuilt: null },
  { operations: [addQuestion("PageRisk", "Declaration")], notBuilt: null },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const panel = () => within(screen.getByRole("region", { name: "Proposal" }));

// The copy in the Workers repo has no eval/ folder, so this test runs in the Assist repo only.
const inAssistRepo = existsSync(resolve("../docs/rewrite-brief.md"));

it.skipIf(!inAssistRepo)("builds the E4 specification from the start card to the import panel, and a typed yes starts no page call", async () => {
  const SPECIFICATION = readFileSync(resolve("eval/e4/specification.txt"), "utf8");
  const SECTIONS = specSections(SPECIFICATION);
  const idOf = (number: string) => SECTIONS.find(({ title }) => title.startsWith(`${number} `))!.id;
  const BUILT = ["5.1", "5.2", "5.3", "5.4", "5.5", "5.6"].map(idOf);
  const PLAN = {
    pages: [
      { title: "Client Details", sectionIds: BUILT.slice(0, 2) },
      { title: "Property Risk", sectionIds: BUILT.slice(2) },
    ],
    notUsed: SECTIONS.filter(({ id }) => !BUILT.includes(id)).map(({ id }) => ({ sectionId: id, reason: "It asks no question." })),
  };
  const names: string[] = [];
  let next = 0;
  const run = async (_model: string, inputs: Record<string, unknown>) => {
    const { name } = (inputs.response_format as { json_schema: { name: string } }).json_schema;
    names.push(name);
    if (name === "build_suggest") return choicesReply(JSON.stringify({ suggestions: [], notes: [] }));
    if (name === "build_correct") return choicesReply(JSON.stringify(correction({})));
    return choicesReply(JSON.stringify(name === "build_plan" ? PLAN : { conditions: [], ...REPLIES[next++] }));
  };
  const env = { DEPLOYMENT_ENV: "dev", AI_MODEL: "@cf/zai-org/glm-5.3", AI: { run } } as unknown as Env;
  const api = fakeFetch((url, init) => {
    if (url.endsWith("/api/session")) return json(200, { environment: "dev", accessGroup: "Administrators", userId: 42 });
    if (url.endsWith("/users/self")) return json(200, { firstname: "Test", surname: "Person" });
    // Local dev mode of the Worker needs no token.
    if (url.endsWith("/api/act")) return worker.fetch(new Request(`http://127.0.0.1:8787${url}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:5173" }, body: String(init.body) }), env);
    return json(404, { error: "not_found" });
  });
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: /^Build from a source/ }));
  await panel().findByRole("heading", { name: BUILD_TEXT.title });
  fireEvent.change(panel().getByLabelText("Source specification"), { target: { files: [new File([SPECIFICATION], "specification.txt")] } });
  expect(await panel().findByText(/^41 sections?,/)).toBeTruthy();
  fireEvent.click(panel().getByRole("button", { name: SPEC_PLAN_TEXT.make }));
  const confirm = await panel().findByRole("button", { name: SPEC_PLAN_TEXT.confirm });

  const message = screen.getByLabelText("Message to Assist");
  fireEvent.change(message, { target: { value: "yes" } });
  fireEvent.keyDown(message, { key: "Enter" });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(names.filter((name) => name !== "build_plan")).toEqual([]);

  fireEvent.click(confirm);
  importWithNoRules();
  await waitFor(() => expect(panel().getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent).toContain(SPEC_BUILD_TEXT.done), { timeout: 10000 });
  expect(names.at(-1)).toBe("build_suggest");
  expect(names.filter((name) => name === "build_plan" || name === "build_page")).toHaveLength(7);
  // The replies leave out many questions of the specification. Each of the 6 sections gets one correction call, and a round
  // that corrects nothing is the last one.
  expect(names.filter((name) => name === "build_correct").length).toBeGreaterThan(0);
  expect(names.filter((name) => name === "build_correct").length).toBeLessThanOrEqual(6);
  expect(panel().getByRole<HTMLInputElement>("textbox", { name: STEP_TEXT.name }).value).toBe("Property Owners Scheme Specification");

  fireEvent.click(panel().getByRole("button", { name: STEP_TEXT.import }));
  await panel().findByRole("heading", { name: "Bundle of Property Owners Scheme Specification" }, { timeout: 10000 });
  expect(panel().getByText("Built from specification.txt")).toBeTruthy();
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "Map to dev" }).disabled).toBe(false);
  fireEvent.click(panel().getByRole("button", { name: BUILD_TEXT.back }));
  expect(panel().getByRole("listitem", { name: SECTIONS.find(({ id }) => id === BUILT[2])!.title })).toBeTruthy();
  // Each request to SchemeServe is the read of the person or of the account at sign-in. The build wrote nothing.
  expect(api.calls.filter(({ url }) => !url.startsWith("/")).every(({ url, init }) => /\/(users\/self|agents\/\d+)$/.test(url) && (init.method ?? "GET") === "GET")).toBe(true);
  expect(localStorage).toHaveLength(0);
}, 30000);

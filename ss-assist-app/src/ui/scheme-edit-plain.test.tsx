// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import validRaw from "../../test/fixtures/question-sets/valid.json?raw";
import { fakeAccessToken, fakeFetch, json, type FetchHandler } from "../../test/fake-fetch";
import { lockRoutes } from "../../test/edit-lock-double";
import { SEARCH_SIZE } from "../client/schemes";
import type { OneChange } from "../domain/change/one-change";
import { App } from "./App";
import partsCss from "./parts.css?raw";

// The scheme-edit proposal in plain words, as design A02, A04, A10, and B02 show it. Debug keeps the technical detail.
// The fixture has one page "Shop details" (Page1) with ShopName, ShopType, StockItems, and CoverTerm.
// All names and values are synthetic.

const SESSION_URL = "/apps/assist/api/session";
const ACT_URL = "/apps/assist/api/act";
const DEV = "https://api.dev.schemeserve.com";
const MODEL = "@cf/zai-org/glm-5.3";
const SCHEME_ID = 55;
const SCHEME_NAME = "Synthetic cargo";
const REQUEST = "Change the shop questions.";
const SAVE_URL = `${DEV}/questionsets/scheme/${SCHEME_ID}/`;
const LOOKUPS = [
  { dataLookupId: 41, displayName: "Vehicle Makes" },
  { dataLookupId: 42, displayName: "Occupations" },
  { dataLookupId: 43, displayName: "Vehicle Colours" },
];
const UPDATE_REQUIRED: OneChange = { op: "update-question", formName: "ShopName", field: "required", value: false };
const PUBLISH_PLAIN =
  "Publish puts the saved set in use for new quotes on dev. The published set gets the 2 risk groups of the saved set, and loses each other risk group except Main. " +
  "Assist publishes only after the save passes its read-back. Leave out this step to save only.";
const SAVE_PLAIN = "Saves 1 change to the saved question set on dev. New quotes do not use the saved set until it is published.";
const PUBLISH_TEXT =
  "Publish creates a template row, writes the pages, and deletes each risk group, except Main, that the set does not hold. " +
  "Assist did not read the published set, so it shows no risk groups before.";

type QuestionSetJson = { questionPages: { questions: Record<string, unknown>[] }[] } & Record<string, unknown>;

// Core's save response: a saved read just after the file write. It reads the file, so it gives the template id 0,
// which JSON leaves out (QSA/DAL/QuestionSetsData.cs:126-130, :221, QSA/Models/QuestionSets/QuestionSet.cs:16-17).
function savedReply(body: unknown): QuestionSetJson {
  const set = JSON.parse(String(body)) as QuestionSetJson;
  delete set.questionSetId;
  return set;
}

function validSet(): QuestionSetJson {
  return JSON.parse(validRaw) as QuestionSetJson;
}

function scheme() {
  return { schemeId: SCHEME_ID, name: SCHEME_NAME, description: "Test only", lcid: 2057, currencyCode: "GBP", masterAccountId: 7 };
}

function page(items: unknown[], size = SEARCH_SIZE) {
  return { skip: 0, size, sortBy: null, sortDirection: 0, totalItemCount: items.length, items };
}

type ServerOptions = { change?: OneChange; superUser?: boolean; extra?: Record<string, FetchHandler>; waitFor?: string };

// A small SchemeServe double. A save returns the set that it got. Publish copies the saved set to the published set.
function server({ change = UPDATE_REQUIRED, superUser = false, extra = {} }: ServerOptions = {}) {
  let saved: unknown = validSet();
  let published: unknown = validSet();
  const table: Record<string, FetchHandler> = {
    [SESSION_URL]: () => json(200, { environment: "dev", accessGroup: superUser ? "AdmSuperUsers" : "Administrators", userId: 42 }),
    [`${DEV}/users/self`]: () => json(200, { firstname: "Test", surname: "Person" }),
    [`${DEV}/schemes/`]: () => json(200, page([scheme()])),
    [`${DEV}/schemes/${SCHEME_ID}`]: () => json(200, scheme()),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/saved`]: () => json(200, saved),
    [`${DEV}/questionsets/scheme/${SCHEME_ID}/published`]: () => json(200, published),
    [SAVE_URL]: (_url, init) => {
      saved = savedReply(init.body);
      return json(200, saved);
    },
    [`${DEV}/questionsets/scheme/${SCHEME_ID}:publish`]: () => {
      published = saved;
      return json(200, published);
    },
    [`${DEV}/datalookups/`]: () => json(200, page(LOOKUPS, 100)),
    ...lockRoutes(DEV),
    [ACT_URL]: () => json(200, { changes: [change], model: MODEL, durationMs: 1500, issues: [] }),
    ...extra,
  };
  return fakeFetch((url, init) => {
    const parsed = new URL(url, "https://assist.invalid");
    const key = url.startsWith("/") ? parsed.pathname : parsed.origin + parsed.pathname;
    const handler = table[key];
    return handler ? handler(url, init) : json(404, { error: "not_found" });
  });
}

async function proposalFor(options: ServerOptions = {}) {
  const api = server(options);
  render(<App fetch={api.fetch} page={{ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" }} />);
  await screen.findByText("Test Person");
  fireEvent.click(screen.getByRole("button", { name: "Open or find" }));
  fireEvent.change(screen.getByLabelText("Scheme name or id"), { target: { value: "Synthetic" } });
  fireEvent.click(screen.getByRole("radio", { name: "Saved" }));
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: `Open ${SCHEME_NAME}, id ${SCHEME_ID}` }));
  await proposalPanel().findByRole("heading", { name: `Proposal 1: Open ${SCHEME_NAME}` });
  fireEvent.change(screen.getByLabelText("Message to Assist"), { target: { value: REQUEST } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await proposalPanel().findByRole("heading", { name: options.waitFor ?? /^Proposal 2: / });
  return api;
}

function proposalPanel() {
  return within(screen.getByRole("region", { name: "Proposal" }));
}

function contextPanel() {
  return within(screen.getByRole("region", { name: "Context" }));
}

function part(name: "Action" | "Change" | "Result") {
  return within(proposalPanel().getByRole("region", { name }));
}

function stepCard(n: number) {
  return within(part("Change").getByRole("listitem", { name: new RegExp(`^Step ${n}:`) }));
}

// Step 2 sits in the Confirm box, as design A02 shows.
function publishInBox() {
  return within(part("Change").getByRole("group", { name: "Step 2: Publish the saved set" }));
}

function confirmBox(): HTMLElement {
  const box = part("Change").getByRole("button", { name: /^Confirm/ }).closest(".confirm-box");
  if (!(box instanceof HTMLElement)) throw new Error("No Confirm box");
  return box;
}

// One change card in step 1: its head, its lead sentence, the lines of its Before and After boxes, the notes under
// the grid, and the other lines.
type Card = { head: string; lead: string[]; before: string[]; after: string[]; notes: string[]; details: string[] };

function changeCards(): Card[] {
  const list = stepCard(1).getByRole("list", { name: "Changes in plain words" });
  return Array.from(list.querySelectorAll<HTMLElement>(".change-card")).map((card) => {
    const texts = (selector: string) => Array.from(card.querySelectorAll(selector)).map((node) => node.textContent ?? "");
    return {
      head: texts(".change-card__head")[0] ?? "",
      lead: texts(".plain-change__text"),
      before: texts('[aria-label="Before"] .change-grid__line'),
      after: texts('[aria-label="After"] .change-grid__line'),
      notes: texts(".change-grid__note"),
      details: texts(".plain-change__detail"),
    };
  });
}

function card(fields: Partial<Card> & { head: string }): Card {
  return { lead: [], before: [], after: [], notes: [], details: [], ...fields };
}

// Text that the default view must never show: raw JSON, an API path, a field-name list, a page id, an internal id.
function expectNoTechnicalDetail() {
  const context = screen.getByRole("region", { name: "Context" });
  const proposal = screen.getByRole("region", { name: "Proposal" });
  for (const region of [context, proposal]) {
    const text = region.textContent ?? "";
    expect(text).not.toMatch(/[{}]/);
    for (const path of ["/questionsets/", "/schemes/", "/datalookups", "dataLookupId", "displayName"]) expect(text).not.toContain(path);
    expect(within(region).queryByRole("button", { name: "Field names" })).toBeNull();
    expect(region.querySelector(".source-row__fields")).toBeNull();
  }
  // The question-set tree in part 1 shows page ids and form names, as A02 does. Parts 2 to 4 show neither ids nor paths.
  // A check finding names a page by its title alone, as the decision D3 of 2026-11-26 says.
  const parts = proposal.textContent ?? "";
  for (const internal of ["Model reply", "scheme-edit", `scheme ${SCHEME_ID}`, "Page1", "Risk groups before", "Risk groups after", "Main, Contents", "question-set.save"]) {
    expect(parts).not.toContain(internal);
  }
  expect(within(proposal).queryByRole("table")).toBeNull();
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

describe("the scheme-edit proposal with Debug off", () => {
  it.each<[string, OneChange, Card]>([
    [
      "add-question",
      { op: "add-question", page: "Page1", after: "ShopType", question: { formName: "Fee", controlType: "Money", text: "Fee", required: false } },
      card({
        head: "Add question Fee (Fee)",
        before: ["Does not exist yet"],
        after: ["System id: Fee", "Question text: Fee", "Type: Money", "Required: no", "Position: after Shop type", "Shown on: all quote types"],
      }),
    ],
    [
      "update-question",
      UPDATE_REQUIRED,
      card({ head: "Change question Shop name (ShopName)", before: ["Required: yes"], after: ["Required: no"] }),
    ],
    [
      "update-question that sets a lookup",
      { op: "update-question", formName: "ShopName", field: "controlType", value: "FileLookup", fileLookup: "41" },
      card({ head: "Change question Shop name (ShopName)", before: ["Type: Text", "Lookup: not set"], after: ["Type: Lookup", "Lookup: Vehicle Makes"] }),
    ],
    [
      "update-question that changes only the formatting",
      { op: "update-question", formName: "ShopName", field: "text", value: "Shop  name" },
      card({
        head: "Change question Shop name (ShopName)",
        before: ["Question text: Shop name"],
        after: ["Question text: Shop  name"],
        notes: ["Question text: Only the formatting changes."],
      }),
    ],
    [
      "remove-question",
      { op: "remove-question", formName: "ShopType" },
      card({
        head: "Remove question Shop type (ShopType)",
        lead: ["Remove question Shop type (ShopType) from Shop details."],
        details: [
          "Question trigger 1 on Shop details tests this question in a rule. The trigger stays, and its rule tests a question that does not exist.",
          "Page trigger 1 tests this question in a rule. The trigger stays, and its rule tests a question that does not exist.",
        ],
      }),
    ],
    [
      "add-option",
      { op: "add-option", formName: "ShopType", option: { key: "Trade", value: "Trade counter" } },
      card({ head: "Change question Shop type (ShopType)", before: ["Option: does not exist yet"], after: ["Option: Trade counter with the key Trade"] }),
    ],
    [
      "update-option",
      { op: "update-option", formName: "ShopType", key: "Retail", value: "Retail shop" },
      card({ head: "Change question Shop type (ShopType)", before: ["Option: Retail"], after: ["Option: Retail shop with the key Retail"] }),
    ],
  ])("shows %s as a change card, grouped by page, with no technical detail", async (_name, change, expected) => {
    await proposalFor({ change });
    expect(changeCards()).toEqual([expected]);
    expect(within(stepCard(1).getByRole("list", { name: "Changes in plain words" })).getByRole("heading", { name: "Shop details" })).toBeTruthy();
    expect(publishInBox().getByText(PUBLISH_PLAIN)).toBeTruthy();
    expectNoTechnicalDetail();
  });

  it("shows the reason of a duplicate as the words of Assist, with no technical detail", async () => {
    await proposalFor({ change: { op: "duplicate", formName: "ShopName", reason: "The set asks for the shop name." } });
    const said = within(part("Action").getByRole("group", { name: "Assist says" }));
    expect(said.getByText("The set asks for the shop name.")).toBeTruthy();
    expect(part("Change").getByText("No changes.")).toBeTruthy();
    expectNoTechnicalDetail();
  });

  it("shows the lookup shortlist count as a plain line in the scheme row of part 1", async () => {
    await proposalFor();
    const row = within(contextPanel().getByRole("listitem", { name: `Scheme ${SCHEME_NAME}` }));
    expect(row.getByText("0 of 3 data lookups sent to the model, matched by words in the request")).toBeTruthy();
    expect(contextPanel().getAllByRole("listitem").filter((item) => item.classList.contains("source-row--note"))).toEqual([]);
  });

  it("counts business changes as changes, and Save and Publish as steps", async () => {
    await proposalFor();
    // One change needs no counts (SE8 of slice 19).
    expect(part("Change").queryByRole("list", { name: "Summary" })).toBeNull();
    expect(part("Change").getByText("2 steps, applied in this order.")).toBeTruthy();
    expect(part("Change").getByRole("button", { name: /^Confirm/ }).textContent).toBe("Confirm 2 steps on dev");
    expect(within(proposalPanel().getByRole("list", { name: "The loop" })).getByText("1 change drafted")).toBeTruthy();
    expect(screen.getByRole("button", { name: "History, 2 proposals" })).toBeTruthy();
  });

  it("names the change in the title, not the words of the request", async () => {
    await proposalFor();
    expect(proposalPanel().getByRole("heading", { level: 1 }).textContent).toBe("Proposal 2: Change question Shop name");
  });

  it("opens the page that changes in Context and marks it, and takes the mark away after the run", async () => {
    await proposalFor();
    const pages = () => contextPanel().getAllByRole("button").filter((button) => button.classList.contains("qs-tree__toggle"));
    const state = () => pages().map((button) => [button.querySelector(".qs-tree__title")?.textContent, button.getAttribute("aria-expanded"), button.querySelector(".qs-tree__tag--lands")?.textContent]);
    const landed = state().filter(([, open]) => open === "true");
    expect(landed).toEqual([["Shop details", "true", "change lands here"]]);
    expect(state().filter(([, , mark]) => mark !== undefined)).toHaveLength(1);
    fireEvent.click(part("Change").getByRole("button", { name: /^Confirm/ }));
    await part("Result").findByRole("list", { name: "Results" });
    expect(state().find(([title]) => title === "Shop details")).toEqual(["Shop details", "true", undefined]);
  });

  it("says how the model drafted the change in plain words, with no task key", async () => {
    await proposalFor();
    expect(part("Action").getByText("drafted the change in 1.500 s")).toBeTruthy();
    expect(part("Action").queryByText("scheme-edit")).toBeNull();
  });

  it("shows no API path or Field names control in Context after the loop stops", async () => {
    await proposalFor({ extra: { [ACT_URL]: () => json(500, { error: "x", message: "x" }) }, waitFor: "The loop stopped" });
    const context = screen.getByRole("region", { name: "Context" });
    expect(context.textContent).not.toContain("/questionsets/");
    expect(within(context).queryByRole("button", { name: "Field names" })).toBeNull();
  });

  it("shows each step as a card with its state label, where it lands, and its checks", async () => {
    await proposalFor();
    const save = stepCard(1);
    expect(save.getByText("Save the question set")).toBeTruthy();
    expect(save.getByText("Included")).toBeTruthy();
    expect(save.queryByRole("checkbox")).toBeNull();
    expect(save.getByText("Lands on")).toBeTruthy();
    expect(save.getByText("DEV")).toBeTruthy();
    expect(save.getByText("Saved question set")).toBeTruthy();
    expect(save.getByText("Checks passed")).toBeTruthy();

    // Step 2 is not a card in the list. It sits in the Confirm box.
    expect(within(part("Change").getByRole("list", { name: "Changes" })).getAllByRole("listitem", { name: /^Step/ })).toHaveLength(1);
    expect(part("Change").queryByRole("listitem", { name: /^Step 2/ })).toBeNull();
  });

  it("shows Publish as step 2 in the Confirm box, with its include control and plain words, as design A02 does", async () => {
    await proposalFor();
    const box = within(confirmBox());
    expect(box.getByText("Step 1 of 2: save")).toBeTruthy();
    expect(box.getByText(SAVE_PLAIN)).toBeTruthy();
    expect(box.getByRole("button", { name: "Confirm 2 steps on dev" })).toBeTruthy();

    const publish = publishInBox();
    expect(confirmBox().contains(part("Change").getByRole("group", { name: "Step 2: Publish the saved set" }))).toBe(true);
    expect(publish.getByText("Step 2 of 2: publish")).toBeTruthy();
    expect(publish.getByText(PUBLISH_PLAIN)).toBeTruthy();
    expect(publish.getByText("Included")).toBeTruthy();
    // With Debug off, no target and no technical note shows.
    expect(publish.queryByText(`scheme ${SCHEME_ID}, published question set`)).toBeNull();
    expect(publish.queryByText(PUBLISH_TEXT)).toBeNull();

    const include = publish.getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement;
    expect(include.checked).toBe(true);
    fireEvent.click(include);
    expect(include.checked).toBe(false);
    expect(publish.getByText("Left out")).toBeTruthy();
    expect(publish.queryByText("Included")).toBeNull();
    expect(box.getByRole("button", { name: "Confirm 1 step on dev" })).toBeTruthy();
    fireEvent.click(include);
    expect(box.getByRole("button", { name: "Confirm 2 steps on dev" })).toBeTruthy();
  });

  it("shows the result of step 2 in the Confirm box after Confirm, and locks the include control", async () => {
    await proposalFor();
    fireEvent.click(part("Change").getByRole("button", { name: /^Confirm/ }));
    await part("Result").findByRole("list", { name: "Results" });
    await act(async () => {});
    expect(part("Change").getByText("Confirmed")).toBeTruthy();
    expect(publishInBox().getByText("Done")).toBeTruthy();
    expect((publishInBox().getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement).disabled).toBe(true);
  });

  it("shows the result of each step in its card after Confirm, and the read-back in plain words", async () => {
    await proposalFor({
      extra: {
        [SAVE_URL]: (_url, init) => {
          const back = savedReply(init.body);
          back.questionPages[0].questions[0].text = "Business name";
          return json(200, back);
        },
      },
    });
    fireEvent.click(part("Change").getByRole("button", { name: /^Confirm/ }));
    await part("Result").findByRole("list", { name: "Results" });
    await act(async () => {});

    expect(part("Change").getByText("what was signed off")).toBeTruthy();
    expect(stepCard(1).getByText("Failed")).toBeTruthy();
    expect(publishInBox().getByText("Not run")).toBeTruthy();
    const summary = within(part("Result").getByRole("list", { name: "Result summary" }));
    expect(summary.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Failed: 1 step", "Not run: 1 step"]);
    const table = within(part("Result").getByRole("table", { name: "Read-back differences" }));
    const rows = table.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["Shop details / Shop name (ShopName) / Question text", "Shop name", "Business name"],
    ]);
    expect(proposalPanel().getByRole("region", { name: "Result" }).textContent).not.toContain("Page1");
  });
});

describe("the scheme-edit proposal with Debug on", () => {
  it("keeps the model reply, the raw diff with its paths, the targets, the risk groups, and the reads", async () => {
    await proposalFor({ superUser: true });
    fireEvent.click(screen.getByRole("button", { name: "Debug" }));

    expect(part("Action").getByText("Model reply")).toBeTruthy();
    expect(part("Action").getByText("scheme-edit")).toBeTruthy();
    expect(part("Action").getByText(/"op": "update-question"/)).toBeTruthy();

    const save = stepCard(1);
    expect(save.getByText(`scheme ${SCHEME_ID}, saved question set`).tagName).toBe("CODE");
    const row = within(save.getByRole("row", { name: /Page1 \/ ShopName \/ required/ }));
    expect(row.getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Page1 / ShopName / required", "true", "false"]);
    // The change card stays beside the raw diff.
    expect(changeCards()).toEqual([card({ head: "Change question Shop name (ShopName)", before: ["Required: yes"], after: ["Required: no"] })]);

    const publish = publishInBox();
    expect(publish.getByText(`scheme ${SCHEME_ID}, published question set`).tagName).toBe("CODE");
    expect(publish.getByText("Depends on step 1")).toBeTruthy();
    expect(publish.getByText("Main, Contents")).toBeTruthy();
    expect(publish.getByText("Not read")).toBeTruthy();
    expect(publish.getByText(PUBLISH_TEXT)).toBeTruthy();

    const reads = within(contextPanel().getByRole("list", { name: "Reads" }));
    expect(reads.getByText(`/questionsets/scheme/${SCHEME_ID}/saved`)).toBeTruthy();
    expect(reads.getByText("/datalookups")).toBeTruthy();
    expect(reads.getAllByRole("button", { name: "Field names" }).length).toBeGreaterThan(0);
  });
});

describe("the layout at narrow width", () => {
  it("puts the summary tiles in two columns, and stacks the step head and the Before and After boxes below 640", () => {
    const css = partsCss.replace(/\s+/g, " ");
    expect(css).toContain(".workspace.narrow .change-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }");
    expect(css).toContain(".workspace.narrow .step-row__state { margin-left: 0; }");
    expect(css).toContain(".workspace.narrow .change-grid { grid-template-columns: minmax(0, 1fr); }");
  });
});

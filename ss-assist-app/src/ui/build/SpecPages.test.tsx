// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { pdfOf } from "../../../test/pdf-fixture";
import { deferred, fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { specAct } from "../../../test/spec-build";
import { summariesOf } from "../../../test/usage-jobs";
import { openCookieSession } from "../../client/cookie-session";
import { buildIds } from "../../domain/build/built-bundle";
import { createJobs, USAGE_ROUTE } from "../../jobs/usage/job";
import { BUILD_TEXT, BuildPanel, type BuildActivity } from "./BuildPanel";
import { SPEC_PAGES_TEXT } from "./SpecPages";
import { PICTURE_TEXT } from "./SpecPictures";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// A PDF specification with pages that are pictures (slice 11 Task 35, Part D): the reader of slice 5 reads them, and only after the person
// starts it. Synthetic values only.

vi.mock("../../jobs/submission/pdf-js", () => ({ loadPdfJs: () => import("pdfjs-dist/legacy/build/pdf.mjs") }));
vi.mock("../../jobs/submission/page-render", () => ({
  openPageImages: async () => ({ read: async (page: number) => ({ image: `data:image/jpeg;base64,${btoa(`page-${page}`)}`, options: [], complete: false }), close: async () => {} }),
}));

afterEach(cleanup);

const draw = (text: string, y: number) => ({ font: "F1" as const, size: 10, x: 72, y, text });
const WORDS = [draw("1. Kennel", 780), draw("Ask the name of the kennel.", 760)];
const LINES: Record<number, string[]> = { 1: ["1. Kennel", "Ask the name of the kennel."], 2: ["2. Dogs", "Ask the number of dogs."], 3: ["Ask the vet of the dogs."] };

type Reply = (page: number) => Response | Promise<Response>;
const good: Reply = (page) => json(200, { lines: LINES[page], model: "vision", durationMs: 1, issues: [] });
const failed = () => json(502, { error: "model_failed", message: "Synthetic error." });
let answer: Reply;
beforeEach(() => void (answer = good));

function open(pages: Parameters<typeof pdfOf>[0]) {
  const session = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
  if (!session.ok) throw new Error("no session");
  const act = specAct();
  const read: number[] = [];
  const api = fakeFetch((url, init) => {
    if (url === USAGE_ROUTE) return new Response(null, { status: 204 });
    const body = JSON.parse(String(init.body)) as { task: string; image: string };
    if (body.task !== "read-page") return act.fetch(url, init);
    const page = Number(atob(body.image.split(",")[1]!).slice("page-".length));
    read.push(page);
    return answer(page);
  });
  const jobs = createJobs("build", session.session, api.fetch);
  const activity: BuildActivity[] = [];
  const onSessionEnded = vi.fn();
  const handOver = { environment: "dev" as const, ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => {}, download: () => {} };
  const { unmount } = render(<BuildPanel handOver={handOver} jobs={jobs} onSessionEnded={onSessionEnded} onActivity={(now) => void activity.push(now)} />);
  drop(new File([pdfOf(pages)], "kennel.pdf"));
  return { api, read, activity, onSessionEnded, unmount };
}
function drop(file: File) {
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [file] } });
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const step = () => screen.findByRole("region", { name: SPEC_PAGES_TEXT.title });
const pageLines = () => within(screen.getByRole("list", { name: SPEC_PAGES_TEXT.list })).getAllByRole("listitem").map(({ textContent }) => textContent);
const holds = () => screen.findByRole("region", { name: SPEC_PLAN_TEXT.readTitle });

it("names each page with no text, and sends nothing before the person starts the read", async () => {
  const { api } = open([WORDS, [], []]);
  await step();
  expect(pageLines()).toEqual(["Page 2: This page is a picture, so it has no text to read.", "Page 3: This page is a picture, so it has no text to read."]);
  expect(api.calls).toEqual([]);
  expect(screen.queryByRole("button", { name: SPEC_PLAN_TEXT.make })).toBeNull();
});

it("reads a PDF of pictures only, and marks the text that comes from a picture", async () => {
  const { read } = open([[], [], []]);
  await step();
  // The build has no text without the pages.
  expect(screen.queryByRole("button", { name: SPEC_PAGES_TEXT.goOn(3) })).toBeNull();
  press(SPEC_PAGES_TEXT.read(3));
  const view = await holds();
  expect(read).toEqual([1, 2, 3]);
  expect(screen.queryByRole("region", { name: SPEC_PAGES_TEXT.title })).toBeNull();
  expect(within(view).getByRole("list", { name: PICTURE_TEXT.list }).textContent).toContain(PICTURE_TEXT.page({ page: 2, checked: false }));
  fireEvent.click(within(view).getByRole("button", { name: "Open the sections" }));
  fireEvent.click(within(view).getByRole("button", { name: "Open the text of 2. Dogs" }));
  expect(within(view).getByText(PICTURE_TEXT.section([2, 3]))).toBeTruthy();
  expect(within(view).getByText(/Ask the number of dogs/).textContent).toContain("Ask the vet of the dogs.");
  expect(screen.getByRole("button", { name: SPEC_PLAN_TEXT.make })).toBeTruthy();
});

it("marks only the sections with text from a picture", async () => {
  open([WORDS, []]);
  await step();
  press(SPEC_PAGES_TEXT.read(1));
  const view = await holds();
  fireEvent.click(within(view).getByRole("button", { name: "Open the sections" }));
  fireEvent.click(within(view).getByRole("button", { name: "Open the text of 1. Kennel" }));
  expect(within(view).queryByText(PICTURE_TEXT.section([2]))).toBeNull();
});

it("shows the progress of each page, and holds the panel open while the model reads", async () => {
  const held = deferred<Response>();
  answer = (page) => (page === 2 ? held.promise : good(page));
  const { activity } = open([WORDS, [], []]);
  await step();
  press(SPEC_PAGES_TEXT.read(2));
  await waitFor(() => expect(pageLines()[1]).toMatch(/^Page 3: read from a picture/));
  expect(pageLines()[0]).toBe("Page 2: This page is a picture, so it has no text to read. Assist reads it.");
  expect(activity.at(-1)?.running).toBe(true);
  held.resolve(await good(2));
  await holds();
  await waitFor(() => expect(activity.at(-1)?.running).toBe(false));
});

it("names the page that the model did not read, and builds without it only when the person says so", async () => {
  answer = (page) => (page === 3 ? failed() : good(page));
  const { read } = open([WORDS, [], []]);
  await step();
  press(SPEC_PAGES_TEXT.read(2));
  await waitFor(() => expect(within(screen.getByRole("region", { name: SPEC_PAGES_TEXT.title })).getByRole("alert").textContent).toBe(SPEC_PAGES_TEXT.notRead(1)));
  expect(pageLines()).toEqual([expect.stringMatching(/^Page 3: .*The model call failed|^Page 3: .*the model call failed/)]);
  expect(screen.queryByRole("button", { name: SPEC_PLAN_TEXT.make })).toBeNull();
  // Only the open page goes to the model again.
  press(SPEC_PAGES_TEXT.again(1));
  await waitFor(() => expect(read).toEqual([2, 3, 3]));
  await screen.findByRole("button", { name: SPEC_PAGES_TEXT.goOn(1) });
  press(SPEC_PAGES_TEXT.goOn(1));
  const view = await holds();
  expect(within(view).getByRole("alert").textContent).toContain("Page 3:");
  expect(within(view).getByRole("list", { name: PICTURE_TEXT.list }).textContent).toContain("Page 2:");
});

it("goes on without the open pages", async () => {
  answer = () => new Promise<Response>(() => {});
  open([WORDS, []]);
  await step();
  press(SPEC_PAGES_TEXT.read(1));
  await waitFor(() => expect(screen.getByRole("button", { name: SPEC_PAGES_TEXT.skip(1, 0) })).toBeTruthy());
  press(SPEC_PAGES_TEXT.skip(1, 0));
  expect(within(await holds()).getByRole("alert").textContent).toContain("Page 2:");
});

it("counts the pages that failed in the button that goes on without the open pages", async () => {
  answer = (page) => (page === 2 ? failed() : new Promise<Response>(() => {}));
  open([WORDS, [], [], []]);
  await step();
  press(SPEC_PAGES_TEXT.read(3));
  const button = await screen.findByRole("button", { name: "Continue without the 3 pages that are not read" });
  expect(document.body.textContent).not.toMatch(/vision model|text layer/i);
  expect(within(screen.getByRole("list", { name: "The loop" })).getAllByRole("listitem")[0]!.textContent).toContain("in progress");
  fireEvent.click(button);
  const alert = within(await holds()).getByRole("alert").textContent;
  for (const page of [2, 3, 4]) expect(alert).toContain(`Page ${page}:`);
});

it("says to the model route that the page is of a specification", async () => {
  const { api } = open([WORDS, []]);
  await step();
  press(SPEC_PAGES_TEXT.read(1));
  await holds();
  const bodies = api.calls.map(({ init }) => JSON.parse(String(init.body)) as Record<string, unknown>).filter(({ task }) => task === "read-page");
  expect(bodies).toEqual([expect.objectContaining({ document: "specification" })]);
});

it("keeps the build in the panel when the person does not use the file", async () => {
  const { api, unmount } = open([[]]);
  await step();
  press(SPEC_PAGES_TEXT.cancel);
  expect(screen.queryByRole("region", { name: SPEC_PAGES_TEXT.title })).toBeNull();
  expect(document.activeElement?.textContent).toBe(BUILD_TEXT.title);
  unmount();
  expect(summariesOf(api)).toEqual([]);
});

it("stops the read when a new file comes, and ends its job", async () => {
  const held = deferred<Response>();
  answer = () => held.promise;
  const { api, read } = open([WORDS, [], [], []]);
  await step();
  press(SPEC_PAGES_TEXT.read(3));
  await waitFor(() => expect(read).toEqual([2, 3]));
  drop(new File(["1. Boat\nAsk the name of the boat."], "boat.txt"));
  expect(screen.getByRole("alertdialog", { name: "You have a document that Assist reads now. Replace it?" })).toBeTruthy();
  leaveWork();
  const view = await holds();
  held.resolve(await good(2));
  await waitFor(() => expect(summariesOf(api)).toMatchObject([{ outcome: "not-confirmed", browserInputKind: "pdf" }]));
  expect(read).toEqual([2, 3]);
  expect(within(view).queryByRole("list", { name: PICTURE_TEXT.list })).toBeNull();
});

it("tells the page that the session ended", async () => {
  answer = () => json(401, { error: "session" });
  const { onSessionEnded } = open([WORDS, []]);
  await step();
  press(SPEC_PAGES_TEXT.read(1));
  await waitFor(() => expect(onSessionEnded).toHaveBeenCalledTimes(1));
});

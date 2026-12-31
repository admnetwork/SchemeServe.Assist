// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { openPages } from "../../../test/build-pages";
import { afterEach, expect, it, vi } from "vitest";
import { deferred, json, type FakeFetch } from "../../../test/fake-fetch";
import { buildJobs } from "../../../test/build-hand-over";
import { addColumns, addQuestion, addTable, modelFailure, planReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { ACT_SILENCE_LIMIT_MS } from "../../domain/act-stream";
import { buildIds } from "../../domain/build/built-bundle";
import { BuildPanel } from "./BuildPanel";
import { SECTION_NOTE_TEXT } from "./SpecSectionNotes";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";

// The build of the sections at the same time (slice 11 Task 39), with a fake of the act route. Synthetic values only.

// Five sections show what a full pool does with 3 calls at one time. The product has more (CALLS_IN_FLIGHT).
vi.mock("../../domain/build/spec-schedule", async (original) => ({ ...(await original<object>()), CALLS_IN_FLIGHT: 3 }));

configure({ asyncUtilTimeout: 4000 });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const [OWNER, PENS, HEATING, STAFF, FENCES] = ["1. Owner", "2. Pens", "3. Heating", "4. Staff", "5. Fences"] as const;
const TEXT = [OWNER, PENS, HEATING, STAFF, FENCES].map((title) => `${title}\nAsk it.\n`).join("");
// The heating is in the table of the pens.
const PLAN = {
  pages: [
    { title: "Client Details", sectionIds: ["section-1"] },
    { title: "Pens", sectionIds: ["section-2", "section-3"] },
    { title: "Staff", sectionIds: ["section-4", "section-5"] },
  ],
  notUsed: [],
  needs: { "section-1": [], "section-2": [], "section-3": ["section-2"], "section-4": [], "section-5": [] },
};
const REPLIES: Record<string, object> = {
  [OWNER]: { operations: [addQuestion("Page1", "TradingName")], notBuilt: null },
  [PENS]: { operations: [addTable("PagePens", "Pens", ["Size"])], notBuilt: null },
  [HEATING]: { operations: [addColumns("Pens", "Heating")], notBuilt: null },
  [STAFF]: { operations: [addQuestion("PageStaff", "Remark", { text: "Remark about the staff" })], notBuilt: null },
  [FENCES]: { operations: [addQuestion("PageStaff", "Remark", { text: "Remark about the fences" })], notBuilt: null },
};
const good = (body: ActBody) => sectionReply(REPLIES[body.section.title]);

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const section = (title: string) => {
  openPages();
  return within(screen.getByRole("listitem", { name: title }));
};
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const pill = (title: string, state: keyof typeof SPEC_BUILD_TEXT.states) => section(title).getByText(SPEC_BUILD_TEXT.states[state]);
const titles = (api: ReturnType<typeof specAct>) => api.bodies("build-page").map((body) => body.section.title);
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));

async function toBuild(api: FakeFetch, text = TEXT) {
  const ended = vi.fn();
  render(<BuildPanel handOver={{ environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: () => undefined, download: () => undefined }} jobs={buildJobs(api.fetch)} onSessionEnded={ended} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  const confirm = await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  return { ended, confirm: () => fireEvent.click(confirm) };
}

// Each section call waits for the test.
function held() {
  const calls = new Map<string, ReturnType<typeof deferred<Response>>>();
  const api = specAct({
    plan: () => planReply(PLAN),
    section: ({ section: { title } }) => {
      calls.set(title, deferred<Response>());
      return calls.get(title)!.promise;
    },
  });
  const end = (title: string, answer: Response = sectionReply(REPLIES[title])) => act(async () => calls.get(title)!.resolve(answer));
  return { api, end };
}

it("shows what a section waits for in the plan, and how many calls run at one time", async () => {
  const { api } = held();
  await toBuild(api);
  const pages = within(screen.getByRole("list", { name: "Pages of the plan" }));
  expect(pages.getByText(new RegExp(`${HEATING}.*after.*${PENS}`))).toBeTruthy();
  expect(screen.getByText(SPEC_PLAN_TEXT.calls(5, 3))).toBeTruthy();
});

it("runs 3 sections at one time, starts a section after its need, and says how far it is", async () => {
  const { api, end } = held();
  (await toBuild(api)).confirm();
  await waitFor(() => expect(titles(api)).toEqual([OWNER, PENS, STAFF]));
  await waitFor(() => expect(status()).toContain("Assist builds the sections: 0 of 5 complete, 3 at work."));
  for (const title of [OWNER, PENS, STAFF]) expect(pill(title, "running")).toBeTruthy();
  expect(section(HEATING).getByText(SECTION_NOTE_TEXT.after([PENS]))).toBeTruthy();
  await end(STAFF);
  await waitFor(() => expect(titles(api)).toEqual([OWNER, PENS, STAFF, FENCES]));
  // The section did not need the staff, so its call does not have the question of it.
  expect(JSON.stringify(api.bodies("build-page")[3]!.index)).not.toContain("Remark");
  await waitFor(() => expect(status()).toContain("1 of 5 complete, 3 at work."));
  await end(PENS);
  await waitFor(() => expect(titles(api)).toHaveLength(5));
  expect(JSON.stringify(api.bodies("build-page")[4]!.index)).toContain('"columns":["Size"]');
  for (const title of [FENCES, HEATING, OWNER]) await end(title);
  await finished();
  expect(section(FENCES).getByText(SECTION_NOTE_TEXT.renamed("Remark about the fences", "Remark", "Remark2"))).toBeTruthy();
});

it("says that a section waits for a free call when it needs no other section", async () => {
  const { api, end } = held();
  (await toBuild(api)).confirm();
  await waitFor(() => expect(titles(api)).toHaveLength(3));
  expect(section(FENCES).getByText(SECTION_NOTE_TEXT.noFreeCall)).toBeTruthy();
  await end(STAFF);
  await waitFor(() => expect(titles(api)).toHaveLength(4));
  expect(screen.queryByText(SECTION_NOTE_TEXT.noFreeCall)).toBeNull();
});

it("says on the row when another section asks the same question, and keeps both", async () => {
  const both = { operations: [addQuestion("PageStaff", "Remark", { text: "Other remarks" })], notBuilt: null };
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => ([STAFF, FENCES].includes(body.section.title as never) ? sectionReply(both) : good(body)) });
  (await toBuild(api)).confirm();
  await finished();
  const text = `The section "${STAFF}" also asks "Other remarks". The build has both questions. Keep one of them if they ask for the same thing.`;
  expect(section(FENCES).getByText(text)).toBeTruthy();
  expect(section(STAFF).queryByText(/also asks/)).toBeNull();
});

it("says which answers and questions it did not add to a list and a table that the section did not see", async () => {
  const option = (value: string) => ({ op: "add-option", formName: "TradingName", option: { key: value, value } });
  const chance = { operations: [option("Red"), option("Blue"), addColumns("Pens", "Roof"), addQuestion("PageStaff", "Extra")], notBuilt: null };
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title === FENCES ? sectionReply(chance) : good(body)) });
  (await toBuild(api)).confirm();
  await finished();
  expect(pill(FENCES, "built")).toBeTruthy();
  expect(section(FENCES).getByText(SECTION_NOTE_TEXT.answersNotSeen("TradingName", ["Red", "Blue"]))).toBeTruthy();
  expect(section(FENCES).getByText(/did not see the table Pens/)).toBeTruthy();
});

it("builds a section again when it names a need, says so, and keeps the count and the calls true", async () => {
  const text = SECTION_NOTE_TEXT.again([STAFF]);
  const waits = { [STAFF]: deferred<Response>(), again: deferred<Response>() };
  let ownerCalls = 0;
  const api = specAct({
    plan: () => planReply(PLAN),
    section: (body) => {
      if (body.section.title === STAFF) return waits[STAFF].promise;
      if (body.section.title !== OWNER) return good(body);
      return (ownerCalls += 1) === 1 ? sectionReply({ ...REPLIES[OWNER], needs: ["section-4"] }) : waits.again.promise;
    },
  });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain("3 of 5 complete"));
  expect(section(OWNER).getByText(text)).toBeTruthy();
  expect(pill(OWNER, "running")).toBeTruthy();
  await act(async () => waits[STAFF].resolve(sectionReply(REPLIES[STAFF])));
  await waitFor(() => expect(ownerCalls).toBe(2));
  await waitFor(() => expect(status()).toContain("4 of 5 complete"));
  expect(section(OWNER).getByText(text)).toBeTruthy();
  const [first, again] = api.bodies("build-page").filter((body) => body.section.title === OWNER) as unknown as { others: { id: string; title: string }[]; index: object }[];
  expect(first!.others).toEqual([PENS, HEATING, STAFF, FENCES].map((title, index) => ({ id: `section-${index + 2}`, title })));
  expect(again!.others).toEqual([]);
  expect(JSON.stringify(again!.index)).toContain("Remark");
  await act(async () => waits.again.resolve(sectionReply({ operations: [addQuestion("Page1", "Second")], notBuilt: null })));
  await finished();
  expect(screen.queryByText(text)).toBeNull();
  expect(titles(api)).toHaveLength(6);
});

it("goes on with the second call after Stop, and says before it what is left", async () => {
  let ownerCalls = 0;
  const wait = deferred<Response>();
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title !== OWNER ? good(body) : (ownerCalls += 1) === 1 ? sectionReply({ ...REPLIES[OWNER], needs: ["section-4"] }) : ownerCalls === 2 ? wait.promise : good(body)) });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain("4 of 5 complete"));
  press(SPEC_BUILD_TEXT.stopBuild);
  expect(section(OWNER).getByText(SECTION_NOTE_TEXT.againLater([STAFF]))).toBeTruthy();
  expect(section(OWNER).queryByText(SECTION_NOTE_TEXT.again([STAFF]))).toBeNull();
  expect(status()).toContain(SPEC_BUILD_TEXT.againLater(1));
  press(SPEC_BUILD_TEXT.goOn);
  await finished();
  expect(status()).not.toContain(SPEC_BUILD_TEXT.againLater(1));
  expect(ownerCalls).toBe(3);
  expect(titles(api)).toHaveLength(7);
});

const NOTHING = { operations: [], notBuilt: "The table is not in the set." };
const isSecond = (body: ActBody) => (body.others as unknown[]).length === 0;

it("builds a section after Run again when the section that it needs is not built", async () => {
  let calls = 0;
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title === PENS ? sectionReply(NOTHING) : body.section.title === HEATING ? ((calls += 1) === 1 ? modelFailure() : sectionReply({ operations: [addQuestion("PagePens", "Heating")], notBuilt: null })) : good(body)) });
  (await toBuild(api)).confirm();
  await finished();
  expect(pill(PENS, "not-built")).toBeTruthy();
  press(`${SPEC_BUILD_TEXT.runAgain}: ${HEATING}`);
  await waitFor(() => expect(pill(HEATING, "built")).toBeTruthy());
  await finished();
  press(`${SPEC_BUILD_TEXT.runAgain}: ${PENS}`);
  await waitFor(() => expect(titles(api)).toHaveLength(7));
  expect(titles(api).at(-1)).toBe(PENS);
});

it("never has the first and the second call of a section open together after Stop and Run again", async () => {
  const open: { second: boolean; wait: ReturnType<typeof deferred<Response>> }[] = [];
  const api = specAct({
    plan: () => planReply(PLAN),
    section: (body) => {
      if (body.section.title !== OWNER) return good(body);
      const one = { second: isSecond(body), wait: deferred<Response>() };
      open.push(one);
      return one.wait.promise;
    },
  });
  const end = (at: number, reply: object) => act(async () => open[at]!.wait.resolve(sectionReply(reply)));
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain("4 of 5 complete"));
  await end(0, { ...NOTHING, needs: ["section-4"] });
  await waitFor(() => expect(open).toHaveLength(2));
  press(SPEC_BUILD_TEXT.stopBuild);
  press(`${SPEC_BUILD_TEXT.runAgain}: ${OWNER}`);
  await waitFor(() => expect(open).toHaveLength(3));
  await end(1, { operations: [addQuestion("Page1", "OldSecond")], notBuilt: null });
  expect(open.map(({ second }) => second)).toEqual([false, true, false]);
  await end(2, { operations: [addQuestion("Page1", "NewFirst")], notBuilt: "NEW", needs: ["section-2"] });
  await waitFor(() => expect(open).toHaveLength(4));
  await end(3, { operations: [addQuestion("Page1", "NewSecond")], notBuilt: "LAST" });
  await finished();
  expect(open.map(({ second }) => second)).toEqual([false, true, false, true]);
  expect(section(OWNER).getByText(/LAST/)).toBeTruthy();
});

it("makes a second call again after a 401, and says when it failed for another reason", async () => {
  const seconds = [() => json(401, { error: "unauthorized" }), () => modelFailure()];
  let calls = 0;
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title !== OWNER ? good(body) : isSecond(body) ? seconds[calls++]!() : sectionReply({ ...REPLIES[OWNER], needs: ["section-2", "section-4"] })) });
  const { ended, confirm } = await toBuild(api);
  confirm();
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.againLater(1)));
  const text = `This section did not see the questions of "${PENS}" and "${STAFF}". Check its answers against the specification.`;
  expect(section(OWNER).queryByText(text)).toBeNull();
  press(SPEC_BUILD_TEXT.goOn);
  await finished();
  expect(calls).toBe(2);
  expect(pill(OWNER, "built")).toBeTruthy();
  expect(section(OWNER).getByText(text)).toBeTruthy();
  // The section needs the list of the pens, and its question is on the page.
  expect(section(OWNER).getByText(/^A case asks this question of this section one time, on the page: "[^"]+"\. .*can belong to each item of it\./)).toBeTruthy();
});

it("does not say that a needed section failed while it runs again", async () => {
  let calls = 0;
  const wait = deferred<Response>();
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title !== PENS ? good(body) : (calls += 1) === 1 ? modelFailure(3046) : wait.promise) });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.notComplete));
  press(SPEC_BUILD_TEXT.goOn);
  await waitFor(() => expect(calls).toBe(2));
  expect(section(HEATING).getByText(SECTION_NOTE_TEXT.after([PENS]))).toBeTruthy();
  expect(section(HEATING).queryByText(/failed/)).toBeNull();
  await act(async () => wait.resolve(sectionReply(REPLIES[PENS])));
  await finished();
});

it("holds only the section that needs a failed one, says why, and goes on with both", async () => {
  let works = false;
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title === PENS && !works ? modelFailure(3046) : good(body)) });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.notComplete));
  expect(pill(PENS, "failed")).toBeTruthy();
  expect(pill(HEATING, "not-run")).toBeTruthy();
  expect(section(HEATING).getByText(SECTION_NOTE_TEXT.needsFailed([PENS]))).toBeTruthy();
  for (const title of [OWNER, STAFF, FENCES]) expect(pill(title, "built")).toBeTruthy();
  works = true;
  press(SPEC_BUILD_TEXT.goOn);
  await finished();
  expect(titles(api).slice(-2)).toEqual([PENS, HEATING]);
  expect(pill(HEATING, "built")).toBeTruthy();
});

it("goes on with the waiting section after Run again of the failed one", async () => {
  let works = false;
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title === PENS && !works ? modelFailure() : good(body)) });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.notComplete));
  works = true;
  press(`${SPEC_BUILD_TEXT.runAgain}: ${PENS}`);
  await finished();
  expect(titles(api)).toHaveLength(6);
  expect(pill(HEATING, "built")).toBeTruthy();
});

it("stops each call at the press of Stop, keeps the results, and goes on with the others", async () => {
  const { api, end } = held();
  (await toBuild(api)).confirm();
  await waitFor(() => expect(titles(api)).toHaveLength(3));
  await end(OWNER);
  await waitFor(() => expect(titles(api)).toHaveLength(4));
  press(SPEC_BUILD_TEXT.stopBuild);
  const calls = api.calls.filter(({ init }) => String(init.body).includes("build-page"));
  expect(calls.slice(1).every(({ init }) => init.signal?.aborted)).toBe(true);
  await end(PENS);
  expect(pill(OWNER, "built")).toBeTruthy();
  for (const title of [PENS, STAFF, FENCES]) expect(pill(title, "not-run")).toBeTruthy();
  press(SPEC_BUILD_TEXT.goOn);
  await waitFor(() => expect(titles(api).slice(4)).toEqual([PENS, STAFF, FENCES]));
});

it("ends the session one time on a 401 of more calls, and starts no other call", async () => {
  const { api, end } = held();
  const { ended, confirm } = await toBuild(api);
  confirm();
  await waitFor(() => expect(titles(api)).toHaveLength(3));
  for (const title of [OWNER, PENS, STAFF]) await end(title, json(401, { error: "unauthorized" }));
  await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
  expect(titles(api)).toHaveLength(3);
});

it("stops after 3 failed calls in a row, and Go on makes the calls that are left", async () => {
  const api = specAct({ plan: () => planReply(PLAN), section: () => modelFailure() });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.stoppedByFailures));
  expect(titles(api).length).toBeLessThan(5);
  expect(screen.getByRole("button", { name: SPEC_BUILD_TEXT.goOn })).toBeTruthy();
});

it("builds one section after the other when the needs of the plan are not usable", async () => {
  const wait = deferred<Response>();
  const api = specAct({ plan: () => planReply({ ...PLAN, needs: { ...PLAN.needs, "section-2": ["section-3"] } }), section: () => wait.promise });
  await toBuild(api).then(({ confirm }) => {
    expect(screen.getByText(SPEC_PLAN_TEXT.calls(5, 1))).toBeTruthy();
    confirm();
  });
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.building(1, 5, OWNER)));
  expect(titles(api)).toEqual([OWNER]);
});

const NEEDS_STAFF = { ...REPLIES[OWNER], needs: ["section-4"] };

it("keeps a second call that waits after Run again of another section, and Go on makes it", async () => {
  let isStopped = false;
  let heating = 0;
  const api = specAct({
    plan: () => planReply(PLAN),
    section: (body) => {
      const { title } = body.section;
      if (title === OWNER) return sectionReply(isSecond(body) ? { operations: [addQuestion("Page1", "Second")], notBuilt: "SECOND" } : NEEDS_STAFF);
      if (title === STAFF && !isStopped) return deferred<Response>().promise;
      return title === HEATING && (heating += 1) === 1 ? modelFailure() : good(body);
    },
  });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(pill(HEATING, "failed")).toBeTruthy());
  await waitFor(() => expect(pill(FENCES, "built")).toBeTruthy());
  isStopped = true;
  press(SPEC_BUILD_TEXT.stopBuild);
  press(`${SPEC_BUILD_TEXT.runAgain}: ${HEATING}`);
  await waitFor(() => expect(pill(HEATING, "built")).toBeTruthy());
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.againLater(1)));
  expect(section(OWNER).getByText(SECTION_NOTE_TEXT.againLater([STAFF]))).toBeTruthy();
  expect(api.bodies("build-correct")).toHaveLength(0);
  press(SPEC_BUILD_TEXT.goOn);
  await finished();
  expect(section(OWNER).getByText(/SECOND/)).toBeTruthy();
  expect(section(OWNER).queryByText(/did not see/)).toBeNull();
});

it("says that a section did not see a named section that failed and was built later, or that names it too", async () => {
  let works = false;
  const api = specAct({
    plan: () => planReply(PLAN),
    section: (body) => {
      const { title } = body.section;
      if (title === OWNER) return sectionReply(NEEDS_STAFF);
      if (title === STAFF && !works) return modelFailure();
      if (title === PENS && !isSecond(body)) return sectionReply({ ...REPLIES[PENS], needs: ["section-5"] });
      return title === FENCES && !isSecond(body) ? sectionReply({ ...REPLIES[FENCES], needs: ["section-2"] }) : good(body);
    },
  });
  (await toBuild(api)).confirm();
  await finished();
  works = true;
  press(`${SPEC_BUILD_TEXT.runAgain}: ${STAFF}`);
  await waitFor(() => expect(pill(STAFF, "built")).toBeTruthy());
  await finished();
  expect(section(OWNER).getByText(SECTION_NOTE_TEXT.needNotSeen([STAFF]))).toBeTruthy();
  expect(section(FENCES).getByText(SECTION_NOTE_TEXT.needNotSeen([PENS]))).toBeTruthy();
  expect(section(PENS).queryByText(/did not see/)).toBeNull();
});

it("does not say that a needed section failed while its second call waits", async () => {
  const wait = deferred<Response>();
  const api = specAct({
    plan: () => planReply(PLAN),
    section: (body) => {
      const { title } = body.section;
      if (title === PENS) return sectionReply(isSecond(body) ? REPLIES[PENS] : { operations: [addQuestion("PageNone", "Wrong")], notBuilt: null, needs: ["section-4"] });
      return title === STAFF ? wait.promise : good(body);
    },
  });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(section(PENS).getByText(SECTION_NOTE_TEXT.again([STAFF]))).toBeTruthy());
  await waitFor(() => expect(pill(FENCES, "built")).toBeTruthy());
  expect(section(HEATING).getByText(SECTION_NOTE_TEXT.after([PENS]))).toBeTruthy();
  expect(section(HEATING).queryByText(/failed/)).toBeNull();
  await act(async () => wait.resolve(sectionReply(REPLIES[STAFF])));
  await finished();
});

it("does not count a section as complete while it runs again, and gives the reason when it cannot run again", async () => {
  const calls: Record<string, number> = {};
  const wait = deferred<Response>();
  const api = specAct({
    plan: () => planReply(PLAN),
    section: (body) => {
      const { title } = body.section;
      calls[title] = (calls[title] ?? 0) + 1;
      if (title === PENS) return calls[title] === 1 ? sectionReply(NOTHING) : wait.promise;
      return title === HEATING ? modelFailure() : good(body);
    },
  });
  (await toBuild(api)).confirm();
  await finished();
  const again = (title: string) => screen.getByRole<HTMLButtonElement>("button", { name: `${SPEC_BUILD_TEXT.runAgain}: ${title}` });
  expect(again(HEATING).disabled).toBe(false);
  press(`${SPEC_BUILD_TEXT.runAgain}: ${PENS}`);
  await waitFor(() => expect(status()).toContain("3 of 5 complete"));
  await act(async () => wait.resolve(modelFailure()));
  await finished();
  expect(pill(PENS, "failed")).toBeTruthy();
  expect(again(HEATING).disabled).toBe(true);
  expect(section(HEATING).getByText(SECTION_NOTE_TEXT.notAgain([PENS]))).toBeTruthy();
  expect(again(PENS).disabled).toBe(false);
  expect(section(PENS).queryByText(SECTION_NOTE_TEXT.notAgain([PENS]))).toBeNull();
});

it("makes a section call one more time when the model gave no sign, and says so", async () => {
  const silent = () => json(502, { error: "unavailable", message: "The model gave no sign for 2 minutes, so Assist stopped the call.", silent: true });
  const second = deferred<Response>();
  let pensCalls = 0;
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title !== PENS ? good(body) : (pensCalls += 1) === 1 ? silent() : second.promise) });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.tryingAgain(1)));
  expect(pill(PENS, "running")).toBeTruthy();
  await act(async () => second.resolve(silent()));
  // The heating needs the pens, so it did not start.
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.notComplete));
  expect(status()).not.toContain(SPEC_BUILD_TEXT.tryingAgain(1));
  expect(pensCalls).toBe(2);
  expect(pill(PENS, "failed")).toBeTruthy();
  expect(section(PENS).getByText(/no sign for 2 minutes/)).toBeTruthy();
});

it("fails only the section whose second try also repeats itself, and it can run again", async () => {
  let pensCalls = 0;
  const repeated = () => json(502, { error: "repeated", message: "The model repeated itself, so Assist stopped the call." });
  const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title === PENS && (pensCalls += 1) <= 2 ? repeated() : good(body)) });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.notComplete));
  expect(pensCalls).toBe(2);
  expect(pill(PENS, "failed")).toBeTruthy();
  expect(section(PENS).getByText(/The model repeated itself/)).toBeTruthy();
  const built = api.bodies("build-page").map((body) => (body as { section: { title: string } }).section.title).filter((title) => title !== PENS);
  expect(built.length).toBeGreaterThan(0);
  for (const title of built) expect(pill(title, "built")).toBeTruthy();
  // The run goes on from the failed section only.
  press(SPEC_BUILD_TEXT.goOn);
  await finished();
  expect(pensCalls).toBe(3);
  const later = api.bodies("build-page").map((body) => (body as { section: { title: string } }).section.title);
  for (const title of built) expect(later.filter((one) => one === title)).toHaveLength(1);
});

it("stops during the second try, and the next run does not say that Assist tries again", async () => {
  const waits: ReturnType<typeof deferred<Response>>[] = [];
  let pensCalls = 0;
  const api = specAct({
    plan: () => planReply(PLAN),
    section: (body) => {
      if (body.section.title !== PENS) return good(body);
      pensCalls += 1;
      if (pensCalls === 1) return json(502, { error: "unavailable", silent: true });
      waits.push(deferred<Response>());
      return waits.at(-1)!.promise;
    },
  });
  (await toBuild(api)).confirm();
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.tryingAgain(1)));
  press(SPEC_BUILD_TEXT.stopBuild);
  await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.stoppedByPerson));
  expect(status()).not.toContain(SPEC_BUILD_TEXT.tryingAgain(1));
  press(SPEC_BUILD_TEXT.goOn);
  await waitFor(() => expect(waits).toHaveLength(2));
  expect(status()).not.toContain(SPEC_BUILD_TEXT.tryingAgain(1));
  await act(async () => waits[1]!.resolve(sectionReply(REPLIES[PENS])));
  await finished();
});

it("makes a section call one more time when the connection is dead, with the same words", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    let pensCalls = 0;
    const second = deferred<Response>();
    const api = specAct({ plan: () => planReply(PLAN), section: (body) => (body.section.title !== PENS ? good(body) : (pensCalls += 1) === 1 ? new Promise<Response>(() => undefined) : second.promise) });
    (await toBuild(api)).confirm();
    await waitFor(() => expect(pensCalls).toBe(1));
    await act(async () => void (await vi.advanceTimersByTimeAsync(ACT_SILENCE_LIMIT_MS + 5_000)));
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.tryingAgain(1)));
    expect(pensCalls).toBe(2);
    await act(async () => second.resolve(sectionReply(REPLIES[PENS])));
    await finished();
    expect(pill(PENS, "built")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

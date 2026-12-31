// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { deferred, json } from "../../../test/fake-fetch";
import { buildJobs, noHandOver } from "../../../test/build-hand-over";
import { SPEC, addQuestion, modelFailure, planReply, questionsReply, sectionReply, specAct, type ActBody } from "../../../test/spec-build";
import { DIVIDE_PART_CHARS } from "../../domain/build/spec-divide";
import { CALLS_IN_FLIGHT } from "../../domain/build/spec-schedule";
import { BuildPanel } from "./BuildPanel";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { SPEC_READ_TEXT } from "../../jobs/build/spec-read";

// The first calls of a specification with no heading (slice 11 Task 35): the parts of the text at the same time, then the calls that list the
// questions of each section, and then the plan call with these questions. Synthetic values only.

configure({ asyncUtilTimeout: 4000 });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const RULE = "Where we ask about a dog, ask it one time for each dog.";
const FILLER = "It also says why the fact is needed. ".repeat(30).trim();
const TEXT = `The owner gives a name. ${FILLER}\n\nEach dog needs a breed. ${FILLER}\n\nThe team knows this. ${RULE} ${FILLER}\n`;
const STARTS = [{ quote: "The owner gives a name", title: "Owner", asks: true }, { quote: "Each dog needs a breed", title: "Dogs", asks: true }, { quote: "The team knows this", title: "Team", asks: false }];
const divided = (starts: object[] = STARTS, general: string[] = [], changes: string[] = []) => json(200, { starts, general, changes, model: "synth-model", durationMs: 1000, issues: [] });
const planOf = (pages: string[], notUsed: string[] = []) => () => planReply({ pages: [{ title: "Kennel", sectionIds: pages }], notUsed: notUsed.map((sectionId) => ({ sectionId, reason: "It asks nothing." })), needs: Object.fromEntries(pages.map((id) => [id, []])) });
const listed = (quote: string, text: string) => ({ quote, text, type: "text", options: [], optionsQuote: "", required: "not said", requiredQuote: "", conditionQuote: "", conditionQuestion: "", conditionAnswers: [], placeQuote: "" });
const NAMES: Record<string, string> = { Owner: "OwnerName", Dogs: "Breed" };
const section = ({ section: { title } }: ActBody) => sectionReply({ operations: NAMES[title] === undefined ? [] : [addQuestion("PageKennel", NAMES[title]!)], notBuilt: NAMES[title] === undefined ? "Nothing to ask." : null });

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";
const titlesOf = (api: ReturnType<typeof specAct>, task: "build-checklist" | "build-page") => api.bodies(task).map((body) => body.section.title);
const load = (text: string) => fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });

async function make(api: ReturnType<typeof specAct>, text = TEXT) {
  const ended = vi.fn();
  render(<BuildPanel handOver={noHandOver()} jobs={buildJobs(api.fetch)} onSessionEnded={ended} />);
  load(text);
  fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
  return ended;
}
const confirm = async () => fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm }));
const finished = () => waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));

describe("the calls that list questions before the plan", () => {
  it("run for each section that asks or can ask, and the plan call waits for them and gets the questions", async () => {
    const list = deferred<Response>();
    const api = specAct({
      divide: () => divided([STARTS[0]!, { quote: "Each dog needs a breed", title: "Dogs" }, STARTS[2]!]),
      plan: planOf(["section-1", "section-2", "section-3"]),
      section,
      list: ({ section: { title } }) => (title === "Dogs" ? list.promise : questionsReply([])),
    });
    // The rule has the word "ask", so the section would get its call before the plan.
    await make(api, TEXT.replace(` ${RULE}`, ""));
    await waitFor(() => expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs"]));
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.listing(1, 2)));
    expect(api.bodies("build-plan")).toEqual([]);
    await act(async () => list.resolve(questionsReply([listed("Each dog needs a breed", "Breed of each dog")])));
    await waitFor(() => expect(api.bodies("build-plan")).toHaveLength(1));
    expect(api.bodies("build-plan")[0]!.sections).toEqual([
      { id: "section-1", title: "Owner", questions: [] },
      { id: "section-2", title: "Dogs", questions: [{ text: "Breed of each dog" }] },
      { id: "section-3", title: "Team", asks: false },
    ]);
    await confirm();
    await finished();
    // The plan put a section on a page that said that it asks nothing, so it gets its call now. No other call is made again.
    expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs", "Team"]);
  });

  it("run for a section that asks nothing for the model, when its words ask", async () => {
    const text = TEXT.replace(RULE, "Ask what the team knows this year.");
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1", "section-2"], ["section-3"]), section, list: (body) => questionsReply(body.section.title === "Team" ? [listed("Ask what the team knows this year", "What the team knows this year")] : []) });
    await make(api, text);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs", "Team"]);
    expect(api.bodies("build-plan")[0]!.sections[2]).toEqual({ id: "section-3", title: "Team", questions: [{ text: "What the team knows this year" }] });
    expect(screen.getByRole("list", { name: SPEC_PLAN_TEXT.placedTitle }).textContent).toContain("Team");
    const against = within(screen.getByRole("list", { name: SPEC_PLAN_TEXT.againstTitle })).getAllByRole("listitem").map((item) => item.textContent);
    expect(against).toEqual(['"Team": The first reading said that this part asks nothing, but Assist found these questions: "What the team knows this year".']);
    expect(screen.queryByRole("button", { name: /words ask for nothing/ })).toBeNull();
  });

  it("leave out a question whose own sentence asks for nothing, and show it", async () => {
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1", "section-2"], ["section-3"]), section, list: (body) => questionsReply(body.section.title === "Team" ? [listed("whether the team knows this year", "What the team knows this year")] : []) });
    await make(api, TEXT.replace(RULE, "The certificate states whether the team knows this year."));
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(api.bodies("build-plan")[0]!.sections[2]).toEqual({ id: "section-3", title: "Team", questions: [] });
    expect(screen.queryByRole("list", { name: SPEC_PLAN_TEXT.againstTitle })).toBeNull();
    // Nothing of the part is built, so the list is open.
    const items = () => within(screen.getByRole("list", { name: SPEC_PLAN_TEXT.noAskTitle })).getAllByRole("listitem").map((item) => item.firstChild?.textContent);
    expect(items()).toEqual(['"Team": "What the team knows this year", from "The certificate states whether the team knows this year."']);
    await confirm();
    await finished();
    expect(items()).toHaveLength(1);
  });

  it("show a question that code left out in a closed list, when the part builds something", async () => {
    const rule = "We decline a dog that bites.";
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1", "section-2"], ["section-3"]), section, list: (body) => questionsReply(body.section.title === "Dogs" ? [listed("Each dog needs a breed", "Breed of each dog"), listed("a dog that bites", "Is there a dog that bites?")] : []) });
    await make(api, TEXT.replace("Each dog needs a breed.", `Each dog needs a breed. ${rule}`));
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    const isClosed = () => {
      expect(screen.queryByRole("list", { name: SPEC_PLAN_TEXT.noAskTitle })).toBeNull();
      return screen.getByRole("button", { name: `Open ${SPEC_PLAN_TEXT.noAskLabel(1)}` });
    };
    isClosed();
    await confirm();
    await finished();
    fireEvent.click(isClosed());
    expect(within(screen.getByRole("list", { name: SPEC_PLAN_TEXT.noAskTitle })).getAllByRole("listitem").map((item) => item.firstChild?.textContent)).toEqual([`"Dogs": "Is there a dog that bites?", from "${rule}"`]);
  });

  it("put a section with questions on a page when the plan leaves it out, and the person sees it", async () => {
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1"], ["section-2", "section-3"]), section, list: (body) => questionsReply(body.section.title === "Dogs" ? [listed("Each dog needs a breed", "Breed of each dog")] : []) });
    await make(api);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    const shown = () => within(screen.getByRole("list", { name: SPEC_PLAN_TEXT.placedTitle })).getAllByRole("listitem").map((item) => item.textContent);
    expect(shown()).toEqual([SPEC_PLAN_TEXT.placedItem("Dogs", "Kennel", "It asks nothing.")]);
    expect(within(screen.getByRole("list", { name: "Sections of Kennel" })).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("list", { name: SPEC_PLAN_TEXT.leftOutTitle })).toBeNull();
    await confirm();
    await finished();
    expect(titlesOf(api, "build-page")).toEqual(["Owner", "Dogs"]);
    expect(shown()).toHaveLength(1);
  });

  it("say that a section on no page asks for something when its call failed", async () => {
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1"], ["section-2", "section-3"]), section, list: () => modelFailure() });
    await make(api);
    expect(await screen.findByText(SPEC_PLAN_TEXT.leftOutItem("Dogs", null))).toBeTruthy();
    expect(api.bodies("build-plan")[0]!.sections[1]).toEqual({ id: "section-2", title: "Dogs", asks: true });
  });

  it("keep their results at a stop, and the next plan makes only the calls that are left", async () => {
    let isHeld = true;
    const api = specAct({ divide: () => divided(), plan: planOf(["section-1", "section-2"], ["section-3"]), section, list: (body) => (isHeld && body.section.title === "Dogs" ? deferred<Response>().promise : questionsReply([])) });
    await make(api);
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.listing(2, 3)));
    fireEvent.click(button(SPEC_BUILD_TEXT.stop));
    expect(api.calls.at(-1)!.init.signal!.aborted).toBe(true);
    isHeld = false;
    fireEvent.click(button(SPEC_PLAN_TEXT.make));
    await confirm();
    await finished();
    expect(titlesOf(api, "build-checklist")).toEqual(["Owner", "Dogs", "Team", "Dogs"]);
    expect(api.bodies("build-sections")).toHaveLength(1);
  });

  it("stop when the person loads another file", async () => {
    const api = specAct({ divide: () => divided(), section, list: () => deferred<Response>().promise });
    await make(api);
    await waitFor(() => expect(titlesOf(api, "build-checklist")).toHaveLength(3));
    load(SPEC);
    leaveWork();
    await screen.findByText(/^4 sections,/);
    const lists = api.calls.filter(({ init }) => String(init.body).includes('"build-checklist"'));
    expect(lists.map(({ init }) => init.signal!.aborted)).toEqual([true, true, true]);
    expect(api.bodies("build-plan")).toEqual([]);
  });

  it("end the session one time, and make no plan call", async () => {
    const api = specAct({ divide: () => divided(), list: () => json(401, { error: "session-ended" }) });
    const ended = await make(api);
    await waitFor(() => expect(ended).toHaveBeenCalled());
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make });
    expect(ended).toHaveBeenCalledTimes(1);
    expect(api.bodies("build-plan")).toEqual([]);
  });

  it("keep the limit of the calls at the same time", async () => {
    const many = Array.from({ length: 12 }, (_, index) => ({ quote: `Subject ${index} asks`, title: `Subject ${index}`, asks: true }));
    const text = many.map(({ quote }) => `${quote} for one fact. ${"It says why. ".repeat(15)}`).join("\n\n");
    let [atWork, most] = [0, 0];
    const counted = (answer: (body: ActBody) => Response) => async (body: ActBody) => {
      most = Math.max(most, (atWork += 1));
      await new Promise((done) => setTimeout(done, 3));
      atWork -= 1;
      return answer(body);
    };
    const api = specAct({ divide: () => divided(many), plan: counted(planOf(many.map((_, index) => `section-${index + 1}`))), section: counted(section), list: counted(() => questionsReply([])) });
    await make(api, text);
    await confirm();
    await finished();
    expect(most).toBe(CALLS_IN_FLIGHT);
    expect(api.bodies("build-checklist")).toHaveLength(12);
  });

  it("are not made for a specification with headings before the Confirm", async () => {
    const api = specAct();
    await make(api, SPEC);
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(api.bodies("build-checklist")).toEqual([]);
    expect(api.bodies("build-plan")[0]!.sections.every((one) => Object.keys(one).join() === "id,title")).toBe(true);
  });
});

describe("the general sentences", () => {
  it("go to each call, but not to the section that has them, and the person sees them", async () => {
    const api = specAct({
      divide: () => divided(STARTS, ["ask it one time for each dog", "This is not in the text"]),
      plan: planOf(["section-1", "section-3"], ["section-2"]),
      section,
      list: (body) => questionsReply(body.section.title === "Owner" ? [listed("The owner gives a name", "Postcode and name")] : []),
    });
    await make(api);
    await confirm();
    await finished();
    expect(api.bodies("build-plan")[0]!.general).toEqual([RULE]);
    const general = (task: "build-page" | "build-checklist") => Object.fromEntries(api.bodies(task).map((body) => [body.section.title, body.general]));
    for (const task of ["build-page", "build-correct"] as const) expect(api.bodies(task).every(({ divided }) => divided === true)).toBe(true);
    expect(general("build-page")).toEqual({ Owner: [RULE], Team: undefined });
    expect(general("build-checklist")).toEqual({ Owner: [RULE], Dogs: [RULE], Team: undefined });
    expect(api.bodies("build-correct")[0]!.general).toEqual([RULE]);
    fireEvent.click(screen.getByRole("button", { name: `Show ${SPEC_PLAN_TEXT.readTitle}` }));
    const list = screen.getByRole("list", { name: SPEC_PLAN_TEXT.general });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual([RULE]);
    expect(screen.getByText(SPEC_PLAN_TEXT.generalNotUsed(1))).toBeTruthy();
  });
});

describe("the later changes", () => {
  const CHANGE = "Each dog needs a chip number now, and not a breed.";
  it("go to the calls of the sections before them, and the person sees them", async () => {
    const api = specAct({
      divide: () => divided(STARTS, [], ["needs a chip number now", "This is not in the text"]),
      plan: planOf(["section-1", "section-2"], ["section-3"]),
      section,
      list: (body) => questionsReply(body.section.title === "Owner" ? [listed("The owner gives a name", "Postcode and name")] : []),
    });
    await make(api, `${TEXT.trimEnd()} ${CHANGE}\n`);
    await confirm();
    await finished();
    for (const task of ["build-page", "build-checklist", "build-correct"] as const) {
      expect(api.bodies(task).length).toBeGreaterThan(0);
      expect(api.bodies(task).every(({ changes }) => JSON.stringify(changes) === JSON.stringify([CHANGE]))).toBe(true);
    }
    expect(api.bodies("build-plan")[0]).not.toHaveProperty("changes");
    await waitFor(() => expect(api.bodies("build-suggest").length).toBeGreaterThan(0));
    expect(api.bodies("build-suggest").every(({ changes }) => JSON.stringify(changes) === JSON.stringify([CHANGE]))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: `Show ${SPEC_PLAN_TEXT.readTitle}` }));
    const list = screen.getByRole("list", { name: SPEC_PLAN_TEXT.changes });
    expect(within(list).getAllByRole("listitem").map((item) => item.textContent)).toEqual([CHANGE]);
    expect(screen.getByText(SPEC_PLAN_TEXT.changesNotUsed(1))).toBeTruthy();
  });
});

describe("a long text", () => {
  const LONG = Array.from({ length: 30 }, (_, index) => `Subject ${index} asks for one fact. ${"It also says why the fact is needed. ".repeat(20).trim()}`).join("\n\n");
  const startsIn = (text: string) => [...text.matchAll(/Subject (\d+) asks/g)].map((found) => ({ quote: found[0], title: `Title ${found[1]}`, asks: false }));
  const all = ({ sections }: ActBody) => planReply({ pages: [{ title: "Kennel", sectionIds: sections.map(({ id }) => id) }], notUsed: [] });

  it("goes to the model in parts at the same time, and gives one list of sections", async () => {
    const held: { body: ActBody; answer: ReturnType<typeof deferred<Response>> }[] = [];
    const api = specAct({ divide: (body) => (held.push({ body, answer: deferred<Response>() }), held.at(-1)!.answer.promise), plan: all });
    await make(api, LONG);
    const count = Math.ceil(LONG.length / DIVIDE_PART_CHARS);
    await waitFor(() => expect(held).toHaveLength(count));
    expect(held.map(({ body }) => body.part)).toEqual(held.map((_, index) => ({ n: index + 1, of: count })));
    for (const { body, answer } of [...held].reverse()) await act(async () => answer.resolve(divided(startsIn(String(body.text)))));
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(api.bodies("build-plan")[0]!.sections.map(({ title }) => title)).toEqual(Array.from({ length: 30 }, (_, index) => `Title ${index}`));
  });

  it("keeps the parts that ended at a stop, and the next plan makes only the calls that are left", async () => {
    let isHeld = true;
    const api = specAct({ divide: (body) => (isHeld && (body.part as { n: number }).n === 2 ? deferred<Response>().promise : divided(startsIn(String(body.text)))), plan: all });
    await make(api, LONG);
    const count = Math.ceil(LONG.length / DIVIDE_PART_CHARS);
    await waitFor(() => expect(api.bodies("build-sections")).toHaveLength(count));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
    fireEvent.click(screen.getByRole("button", { name: SPEC_BUILD_TEXT.stop }));
    isHeld = false;
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make }));
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(api.bodies("build-sections").slice(count).map(({ part }) => (part as { n: number }).n)).toEqual([2]);
    expect(api.bodies("build-plan")[0]!.sections).toHaveLength(30);
  });

  it("says which part of the text failed, and a new plan makes only that call again", async () => {
    let isDown = true;
    const api = specAct({ divide: (body) => (isDown && (body.part as { n: number }).n === 2 ? modelFailure(3046) : divided(startsIn(String(body.text)))), plan: all });
    await make(api, LONG);
    const note = await screen.findByText(/did not find the subjects in 1 part of the text/);
    expect(note.textContent).toContain("3046");
    const calls = api.bodies("build-sections").length;
    isDown = false;
    fireEvent.click(await screen.findByRole("button", { name: SPEC_PLAN_TEXT.again }));
    await waitFor(() => expect(api.bodies("build-plan")).toHaveLength(2));
    expect(api.bodies("build-sections")).toHaveLength(calls + 1);
    expect(api.bodies("build-plan")[1]!.sections).toHaveLength(30);
    expect(screen.getByText(SPEC_READ_TEXT.byModel(0))).toBeTruthy();
  });
});

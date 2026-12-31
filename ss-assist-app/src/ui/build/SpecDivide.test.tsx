// @vitest-environment jsdom
import { act, cleanup, configure, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../../test/leave-work";
import { openAct } from "../../../test/act-stream";
import { buildJobs, noHandOver } from "../../../test/build-hand-over";
import { deferred, json, type FakeFetch } from "../../../test/fake-fetch";
import { SPEC, addPage, addQuestion, modelFailure, planReply, sectionReply, specAct, startsReply, type ActBody } from "../../../test/spec-build";
import { actPhaseLine } from "../../domain/act-stream";
import { newSchemeSet } from "../../domain/build/new-scheme-set";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { specSections } from "../../domain/build/spec-sections";
import { PHASE_TEXT } from "../../jobs/usage/model-progress";
import { BuildPanel } from "./BuildPanel";
import { SPEC_BUILD_TEXT } from "./SpecBuild";
import { SPEC_PLAN_TEXT } from "./SpecPlan";
import { SPEC_READ_TEXT } from "../../jobs/build/spec-read";
import { useSpecBuild, type SpecSource } from "../../jobs/build/useSpecBuild";

// The build of a long specification with no heading (slice 11 Task 35): the model first finds the sections. Synthetic values only.

configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FILLER = "It also says why the fact is needed. ".repeat(90).trim();
const TEXT = `The owner gives a name and an address. ${FILLER}\n\nEach dog needs a breed. ${FILLER}\n`;
const STARTS = [{ quote: "The owner gives a name", title: "Owner" }, { quote: "Each dog needs a breed", title: "Dogs" }];

const planOfAll = ({ sections }: ActBody) => planReply({ pages: [{ title: "Kennel", sectionIds: sections.map(({ id }) => id) }], notUsed: [] });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const status = () => screen.getByRole("status", { name: SPEC_BUILD_TEXT.statusLabel }).textContent ?? "";

async function open(api: FakeFetch, text = TEXT) {
  const ended = vi.fn();
  render(<BuildPanel handOver={noHandOver()} jobs={buildJobs(api.fetch)} onSessionEnded={ended} />);
  fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([text], "synth.txt")] } });
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.make });
  return ended;
}

async function toPlan(api: FakeFetch) {
  const ended = await open(api);
  fireEvent.click(button(SPEC_PLAN_TEXT.make));
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  return ended;
}

const sectionNames = () => {
  fireEvent.click(button("Open the sections"));
  return within(screen.getByRole("list", { name: "Sections of the specification" })).getAllByRole("listitem").map((item) => item.querySelector(".build-item__name")!.textContent);
};

describe("a specification with no heading", () => {
  it("says before the call that the model gets the text, and sends nothing before the person asks", async () => {
    const api = specAct();
    await open(api);
    expect(screen.getByText(SPEC_READ_TEXT.startOnly)).toBeTruthy();
    expect(screen.getByText(SPEC_PLAN_TEXT.makeNoteDivide)).toBeTruthy();
    expect(screen.queryByText(SPEC_PLAN_TEXT.makeNote)).toBeNull();
    expect(api.calls).toEqual([]);
  });

  it("sends the text once, cuts it at the places, and then sends the new titles for the plan", async () => {
    const api = specAct({ divide: () => startsReply(STARTS), plan: planOfAll });
    await toPlan(api);
    expect(api.bodies("build-sections")).toEqual([{ task: "build-sections", text: TEXT }]);
    expect(api.bodies("build-plan")[0]!.sections).toEqual([{ id: "section-1", title: "Owner", questions: [] }, { id: "section-2", title: "Dogs", questions: [] }]);
    expect(screen.getByText(SPEC_READ_TEXT.byModel(0))).toBeTruthy();
    expect(screen.queryByText(SPEC_READ_TEXT.startOnly)).toBeNull();
    expect(screen.getByText(SPEC_PLAN_TEXT.sections(2, TEXT.length))).toBeTruthy();
    expect(sectionNames()).toEqual(["Owner", "Dogs"]);
  });

  it("builds each of the new sections with its own text", async () => {
    const api = specAct({
      divide: () => startsReply(STARTS),
      plan: planOfAll,
      section: ({ section: { title } }) => sectionReply({ operations: title === "Owner" ? [addPage("PageKennel", "Kennel"), addQuestion("PageKennel", "OwnerName")] : [addQuestion("PageKennel", "Breed")], notBuilt: null }),
    });
    await toPlan(api);
    fireEvent.click(button(SPEC_PLAN_TEXT.confirm));
    await waitFor(() => expect(status()).toContain(SPEC_BUILD_TEXT.done));
    expect(status()).toContain("2 sections built");
    expect(api.bodies("build-page").map(({ section }) => section.text).join("")).toBe(TEXT);
  });

  it("keeps the sections of the model for a second plan", async () => {
    const api = specAct({ divide: () => startsReply(STARTS), plan: planOfAll });
    await toPlan(api);
    fireEvent.click(button(SPEC_PLAN_TEXT.again));
    await waitFor(() => expect(api.bodies("build-plan")).toHaveLength(2));
    expect(api.bodies("build-sections")).toHaveLength(1);
  });

  it("counts the places that Assist did not use", async () => {
    await toPlan(specAct({ divide: () => startsReply([...STARTS, { quote: "Each cat needs", title: "Cats" }]), plan: planOfAll }));
    expect(screen.getByText(SPEC_READ_TEXT.byModel(1)).textContent).toContain("1 place");
  });

  it("shows the working line with what the model does, and Stop ends the call", async () => {
    const call = openAct(actPhaseLine("thinking"));
    let isFirst = true;
    const api = specAct({ divide: () => (isFirst ? call.response : startsReply(STARTS)), plan: planOfAll });
    await open(api);
    fireEvent.click(button(SPEC_PLAN_TEXT.make));
    await waitFor(() => expect(status()).toContain(`${SPEC_BUILD_TEXT.dividing} ${PHASE_TEXT.thinking}`));
    fireEvent.click(button(SPEC_BUILD_TEXT.stop));
    expect(api.calls[0]!.init.signal!.aborted).toBe(true);
    await waitFor(() => expect(status()).toBe(SPEC_BUILD_TEXT.noPlan));
    expect(screen.getByText(SPEC_READ_TEXT.startOnly)).toBeTruthy();
    expect(api.bodies("build-plan")).toEqual([]);

    isFirst = false;
    fireEvent.click(button(SPEC_PLAN_TEXT.make));
    await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
    expect(api.bodies("build-sections")).toHaveLength(2);
  });

  it.each<[string, () => Response, RegExp]>([
    ["a failed call", () => modelFailure(3046), /Workers AI error 3046/],
    ["a reply that Assist cannot read", () => startsReply(null), /cannot read/],
    ["places that are not in the text", () => startsReply([{ quote: "Each cat needs", title: "Cats" }]), /one clear place in the text/],
  ])("cuts the text itself and says why after %s, and a new plan asks the model again", async (_name, answer, why) => {
    let isGood = false;
    const api = specAct({ divide: () => (isGood ? startsReply(STARTS) : answer()), plan: planOfAll });
    await toPlan(api);
    const note = screen.getByText(/Assist cut the text at paragraphs/);
    expect(note.textContent).toMatch(why);
    const sent = api.bodies("build-plan")[0]!.sections;
    expect(sent.map(({ title }) => title)).toEqual([expect.stringMatching(/^Part 1 of 2: The owner gives a name/), expect.stringMatching(/^Part 2 of 2: Each dog needs a breed/)]);

    isGood = true;
    fireEvent.click(button(SPEC_PLAN_TEXT.again));
    await waitFor(() => expect(screen.getByText(SPEC_READ_TEXT.byModel(0))).toBeTruthy());
    await waitFor(() => expect(api.bodies("build-plan")).toHaveLength(2));
    expect(api.bodies("build-plan")[1]!.sections.map(({ title }) => title)).toEqual(["Owner", "Dogs"]);
  });

  it("makes no plan when the session ended", async () => {
    const api = specAct({ divide: () => json(401, { error: "unauthorized" }) });
    const ended = await open(api);
    fireEvent.click(button(SPEC_PLAN_TEXT.make));
    await waitFor(() => expect(ended).toHaveBeenCalledTimes(1));
    expect(api.bodies("build-plan")).toEqual([]);
    expect(screen.getByText(SPEC_READ_TEXT.startOnly)).toBeTruthy();
  });

  it("drops the sections of a file when the person loads another file during the call", async () => {
    const late = deferred<Response>();
    const api = specAct({ divide: () => late.promise });
    await open(api);
    fireEvent.click(button(SPEC_PLAN_TEXT.make));
    await waitFor(() => expect(api.calls).toHaveLength(1));
    fireEvent.change(screen.getByLabelText("Source specification"), { target: { files: [new File([SPEC], "other.txt")] } });
    leaveWork();
    await screen.findByText(/^4 sections,/);
    late.resolve(startsReply(STARTS));
    await waitFor(() => expect(status()).toBe(SPEC_BUILD_TEXT.noPlan));
    expect(screen.getByText(/^4 sections,/)).toBeTruthy();
    expect(api.bodies("build-plan")).toEqual([]);
  });
});

it("keeps the sections of the text when the person loads a reference scheme", async () => {
  const api = specAct({ divide: () => startsReply(STARTS), plan: planOfAll });
  const source: SpecSource = { file: "synth.txt", read: { ok: true, kind: "text", text: TEXT, sections: specSections(TEXT), startOnly: true, unread: [] } };
  const reference: LoadedReference = { file: "synth.zip", set: newSchemeSet() } as unknown as LoadedReference;
  const hook = renderHook((given: { reference?: LoadedReference }) => useSpecBuild({ send: api.fetch, onSessionEnded: vi.fn(), source, reference: given.reference }), { initialProps: {} });
  act(() => hook.result.current.makePlan());
  await waitFor(() => expect(hook.result.current.plan).toBeDefined());
  hook.rerender({ reference });
  expect(hook.result.current.plan).toBeUndefined();
  expect(hook.result.current.sections.map(({ title }) => title)).toEqual(["Owner", "Dogs"]);
});

it("makes no call for the sections of a specification with headings", async () => {
  const api = specAct();
  await open(api, SPEC);
  expect(screen.getByText(SPEC_PLAN_TEXT.makeNote)).toBeTruthy();
  fireEvent.click(button(SPEC_PLAN_TEXT.make));
  await screen.findByRole("button", { name: SPEC_PLAN_TEXT.confirm });
  expect(api.bodies("build-sections")).toEqual([]);
});

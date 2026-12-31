// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewFile } from "../../../test/file-viewer";
import { referenceSet } from "../../../test/acturis-reference";
import { makeUnits, type UnitFields } from "../../../test/acturis-units";
import { NO_CALLS } from "../../../test/build-hand-over";
import { loadedFile, referenceBundle, REFERENCE_SCHEME, referenceLookup, setOnLookup, zipOf } from "../../../test/reference-bundle";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { HAND_OVER_TEXT } from "../../domain/build/hand-over";
import { REFERENCE_READ_TEXT } from "../../domain/build/reference-bundle";
import type { ActurisSource } from "../../domain/build/units";
import { checkBundle } from "../../domain/bundle/check";
import { readBundleFiles } from "../../domain/bundle/read";
import { BuildPanel, type BuildHandOver } from "./BuildPanel";
import { FROM_TEXT, STEP_TEXT } from "./HandOverStep";
import type * as ReadModule from "../../jobs/build/read-view";
import { REFERENCE_TEXT } from "./ReferenceStep";

// The last steps of the build panel (slice 11 Task 15): the reference scheme, the built set, the scheme name, the import,
// and the download. Synthetic sources only.

const mocks = vi.hoisted(() => ({ source: undefined as unknown }));
vi.mock("../../jobs/build/read-view", async (load) => ({ ...(await load<typeof ReadModule>()), readSourceBytes: () => ({ ok: true, source: mocks.source }) }));

// The default wait is 1 s, and a bundle takes longer at a high machine load. The test timeout is 5 s.
configure({ asyncUtilTimeout: 4000 });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const LONG = Array.from({ length: 120 }, (_, index) => `Answer ${index}`);
const ROWS: UnitFields[] = [{ question: "Trade", type: "Drop Down", answers: LONG }, { question: "Name" }, { part: ["Staff"], max: 3, question: "Role" }];

function sourceOf(rows: UnitFields[]): ActurisSource {
  const units = makeUnits(...rows);
  return { cover: { category: null, policyType: null, productTarget: null }, units, failed: [], blank: [], counts: { questionRows: units.length, answerRows: units.reduce((sum, unit) => sum + unit.answerRows.length, 0) } };
}

type Saved = { name: string; content: Uint8Array | Blob };

async function open(overrides: Partial<BuildHandOver> = {}, rows = ROWS) {
  mocks.source = sourceOf(rows);
  const imported: BuiltBundle[] = [];
  const saved: Saved[] = [];
  const handOver: BuildHandOver = {
    environment: "dev",
    ids: buildIds(),
    off: false,
    schemeOf: () => undefined,
    onImport: (bundle) => void imported.push(bundle),
    download: (name, content) => void saved.push({ name, content }),
    ...overrides,
  };
  render(<BuildPanel handOver={handOver} {...NO_CALLS} />);
  fireEvent.change(screen.getByLabelText("Source workbook"), { target: { files: [new File(["x"], "Synth.xlsx")] } });
  await screen.findByRole("heading", { name: STEP_TEXT.title });
  return { imported, saved };
}

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const nameInput = () => screen.getByRole<HTMLInputElement>("textbox", { name: STEP_TEXT.name });
const setName = (value: string) => fireEvent.change(nameInput(), { target: { value } });

async function loadReference(options?: Parameters<typeof referenceBundle>[0], change?: (files: Map<string, Uint8Array>) => void) {
  const bundle = await referenceBundle(options);
  change?.(bundle.files);
  const files = change === undefined ? [new File([await zipOf(bundle) as BlobPart], "reference.zip")] : [...bundle.files].map(([name, bytes]) => new File([bytes as BlobPart], name));
  fireEvent.change(screen.getByLabelText(REFERENCE_TEXT.input), { target: { files } });
}

describe("the scheme name", () => {
  it("is a suggestion from the workbook until the person changes it", async () => {
    await open();
    expect(nameInput().value).toBe("Synth Product");
    expect(screen.getByText(STEP_TEXT.suggested)).toBeTruthy();
    setName("Other");
    expect(screen.queryByText(STEP_TEXT.suggested)).toBeNull();
  });

  it("starts again with the suggestion of a new workbook", async () => {
    await open();
    setName("Other");
    mocks.source = sourceOf([{ question: "Trade" }]);
    fireEvent.change(screen.getByLabelText("Source workbook"), { target: { files: [new File(["y"], "Second.xlsx")] } });
    await waitFor(() => expect(nameInput().value).toBe("Synth Product"));
    expect(screen.getByText(STEP_TEXT.suggested)).toBeTruthy();
  });

  it("turns off both actions with its reason when SchemeServe refuses it", async () => {
    const { imported } = await open();
    setName("x".repeat(65));
    expect([button(STEP_TEXT.import).disabled, button(STEP_TEXT.download).disabled]).toEqual([true, true]);
    expect(nameInput().getAttribute("aria-invalid")).toBe("true");
    expect(within(screen.getByRole("list", { name: "Reasons that block the import" })).getByText("The name has 65 characters. SchemeServe allows 64.")).toBeTruthy();
    press(STEP_TEXT.import);
    expect(imported).toEqual([]);
    setName("Synth");
    expect(button(STEP_TEXT.import).disabled).toBe(false);
  });
});

describe("the import and the download", () => {
  it("give the same bundle, and a double click gives one bundle id", async () => {
    const { imported, saved } = await open();
    press(STEP_TEXT.import);
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText(STEP_TEXT.working)).toBeNull());
    press(STEP_TEXT.download);
    await waitFor(() => expect(saved).toHaveLength(1));
    // The second click made no second bundle: the download came after it, and there is still one import.
    expect(imported).toHaveLength(1);
    expect(saved[0].name).toBe("assist-build-synth-product.zip");
    const zip = new Uint8Array(await (saved[0].content as Blob).arrayBuffer());
    const read = await readBundleFiles([loadedFile("built.zip", zip)]);
    if (!read.ok) throw new Error(read.refusal);
    expect((await checkBundle(read.files)).manifest).toEqual(imported[0].manifest);
    // Slice 19 Task 25: the viewer shows the summary.md of the zip, and gives no file.
    expect(await viewFile("View summary")).toEqual({ name: "summary.md", text: new TextDecoder().decode(unzipSync(zip)["summary.md"]) });
    expect(saved).toHaveLength(1);
    // The line about the download stays.
    await waitFor(() => expect(screen.queryByText(STEP_TEXT.working)).toBeNull());
    expect(screen.getByText(STEP_TEXT.downloaded(saved[0].name))).toBeTruthy();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
  });

  it.each([["import", STEP_TEXT.import], ["download", STEP_TEXT.download]])("drop the result of the %s and say so, when the name or a choice changes while Assist makes the bundle", async (_, action) => {
    const { imported, saved } = await open();
    for (const change of [() => setName("Changed"), () => fireEvent.change(screen.getByRole("combobox", { name: "Choice for Long lists" }), { target: { value: "text" } })]) {
      const release = slowHash();
      press(action);
      await screen.findByText(STEP_TEXT.working);
      change();
      release();
      expect(await screen.findByText(STEP_TEXT.changed)).toBeTruthy();
      expect([imported, saved]).toEqual([[], []]);
    }
    press(action);
    await waitFor(() => expect(imported.length + saved.length).toBe(1));
    expect(screen.queryByText(STEP_TEXT.changed)).toBeNull();
  });

  it("take a new bundle id after a change", async () => {
    const { imported } = await open();
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
    setName("Second");
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(2));
    expect(imported[0].manifest.bundleId).not.toBe(imported[1].manifest.bundleId);
    expect(imported[1].manifest.origin?.schemeName).toBe("Second");
  });

  it("warn when an import of this session made a scheme", async () => {
    const ids = buildIds(() => "b-1", () => "2026-12-23T10:00:00.000Z");
    ids.idFor("a build");
    await open({ ids, schemeOf: (bundleId) => (bundleId === "b-1" ? { id: 77, name: "Synth" } : undefined) });
    expect(screen.getByText(STEP_TEXT.made("Synth", 77, "dev"))).toBeTruthy();
    expect(button(STEP_TEXT.import).disabled).toBe(false);
  });

  it("say what a change does after an import, for the same name and for a new name", () => {
    const text = STEP_TEXT.made("Synth", 77, "dev");
    expect(text).toContain("With the same name, the import stops");
    expect(text).toContain("With a new name, it makes a second scheme");
  });

  it("tell the person to download the bundle before the import", async () => {
    await open();
    expect(screen.getByText(STEP_TEXT.keepZip)).toBeTruthy();
  });

  it("wait while a run is in progress", async () => {
    await open({ off: true });
    expect(button(STEP_TEXT.import).disabled).toBe(true);
    expect(button(STEP_TEXT.download).disabled).toBe(false);
  });

  it("say what a scheme with no reference does not have, and give the lookup warning", async () => {
    await open();
    expect(screen.getByText(HAND_OVER_TEXT.noFixedPages)).toBeTruthy();
    // The default is Text, so the warning shows only after the person chooses the lookup.
    expect(screen.queryByText(HAND_OVER_TEXT.lookupEmpty)).toBeNull();
    chooseLookup();
    expect(screen.getByText(HAND_OVER_TEXT.lookupEmpty)).toBeTruthy();
  });
});

const chooseLookup = () => fireEvent.change(screen.getByRole("combobox", { name: "Choice for Long lists" }), { target: { value: "lookup" } });

// The next hash waits until the test calls the function that this gives.
function slowHash(): () => void {
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  let release = () => {};
  const wait = new Promise<void>((resolve) => (release = resolve));
  vi.spyOn(crypto.subtle, "digest").mockImplementationOnce(async (...given) => (await wait, digest(...given)));
  return release;
}

// A file whose bytes come when the test calls release.
function slowFile(bytes: Uint8Array, name: string) {
  let release = () => {};
  const file = new File([bytes as BlobPart], name);
  const wait = new Promise<void>((resolve) => (release = resolve));
  Object.defineProperty(file, "arrayBuffer", { value: async () => (await wait, bytes.slice().buffer) });
  return { file, release };
}
const chooseReference = (file: File) => fireEvent.change(screen.getByLabelText(REFERENCE_TEXT.input), { target: { files: [file] } });

describe("the reference scheme", () => {
  it("turns off both actions while Assist reads it, also when it replaces a loaded one", async () => {
    const { imported, saved } = await open();
    await loadReference();
    await screen.findByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"));
    const slow = slowFile(await zipOf(await referenceBundle()), "reference.zip");
    chooseReference(slow.file);
    await screen.findByText(REFERENCE_TEXT.reading);
    expect([button(STEP_TEXT.import).disabled, button(STEP_TEXT.download).disabled]).toEqual([true, true]);
    expect(within(screen.getByRole("list", { name: "Reasons that block the import" })).getByText(HAND_OVER_TEXT.reading)).toBeTruthy();
    press(STEP_TEXT.import);
    press(STEP_TEXT.download);
    slow.release();
    await waitFor(() => expect([button(STEP_TEXT.import).disabled, button(STEP_TEXT.download).disabled]).toEqual([false, false]));
    expect(screen.getByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"))).toBeTruthy();
    expect([imported, saved]).toEqual([[], []]);
  });

  it("is the last one that the person chose, when an earlier one takes longer to read", async () => {
    await open();
    const slow = slowFile(new Uint8Array([1]), "damaged.zip");
    chooseReference(slow.file);
    await loadReference();
    await screen.findByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"));
    slow.release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"))).toBeTruthy();
    expect(screen.queryByText(new RegExp(REFERENCE_TEXT.refused))).toBeNull();
  });

  it("asks for the full export when its risk groups are cut", async () => {
    await open();
    await loadReference({ cut: ["Contents"] });
    expect(await screen.findByText(new RegExp(REFERENCE_READ_TEXT.riskGroupCut))).toBeTruthy();
  });

  it("shows what comes from it: the insurers, each setting with an effect, and the count of the other settings", async () => {
    await open();
    expect(screen.queryByRole("region", { name: FROM_TEXT.title("Synth Reference") })).toBeNull();
    await loadReference({
      scheme: { ...REFERENCE_SCHEME, fields: [{ name: "autoOnCover", value: true }], settings: [{ key: "AutomaticallyInviteAgents", value: "True" }, { key: "DaysQuoteValid", value: "30" }] },
    });
    const part = within(await screen.findByRole("region", { name: FROM_TEXT.title("Synth Reference") }));
    expect(part.getByText(FROM_TEXT.lead("Synth Reference"))).toBeTruthy();
    expect(part.getByText(FROM_TEXT.insurers(["Synth Insurer"]))).toBeTruthy();
    const automatic = within(part.getByRole("list", { name: FROM_TEXT.effects.automatic }));
    expect(automatic.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["autoOnCover: true", "AutomaticallyInviteAgents: True"]);
    expect(part.queryByText(/DaysQuoteValid/)).toBeNull();
    fireEvent.click(part.getByRole("button", { name: "Open the 1 other setting" }));
    expect(part.getByText("DaysQuoteValid: 30")).toBeTruthy();
  });


  it("adds the fixed pages, and shows the copied pages and what the build does not copy", async () => {
    const { imported } = await open();
    await loadReference();
    await screen.findByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"));
    const fixed = within(screen.getByRole("region", { name: "Fixed pages" }));
    expect(within(fixed.getByRole("list", { name: "Copied pages" })).getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(fixed.getByRole("button", { name: /^Open the 3 pages that Assist did not copy/ }));
    expect(fixed.getByText(/^Buildings/)).toBeTruthy();
    fireEvent.click(fixed.getByRole("button", { name: /^Open the .* product columns/ }));
    expect(fixed.getByText(/RowRequestedSum/)).toBeTruthy();
    expect(fixed.getByText(/RowCharge/)).toBeTruthy();
    press(STEP_TEXT.import);
    await waitFor(() => expect(imported).toHaveLength(1));
    expect(imported[0].manifest.scheme.primaryCategory.name).toBe("Synth Category");
  });

  it("shows the problems of a damaged bundle, and builds with no reference", async () => {
    await open();
    await loadReference({}, (files) => files.delete("question-set-1.json"));
    expect(await screen.findByText(/question-set-1\.json/)).toBeTruthy();
    expect(screen.getByText(REFERENCE_TEXT.without)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Fixed pages" })).toBeNull();
    expect(button(STEP_TEXT.import).disabled).toBe(false);
  });

  it("goes when the person removes it", async () => {
    await open();
    await loadReference({ set: setOnLookup(), lookups: [referenceLookup()] });
    await screen.findByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"));
    press(REFERENCE_TEXT.remove);
    expect(screen.queryByRole("region", { name: "Fixed pages" })).toBeNull();
    expect(document.activeElement).toBe(button(REFERENCE_TEXT.choose));
  });

  it("blocks the import when a check fails with it", async () => {
    await open();
    await loadReference({ set: { ...referenceSet(), riskGroups: referenceSet().riskGroups.filter((group) => group.name !== "Main") } });
    await screen.findByText(REFERENCE_TEXT.loaded("Synth Reference", "labs"));
    expect(button(STEP_TEXT.import).disabled).toBe(true);
    expect(within(screen.getByRole("list", { name: "Reasons that block the import" })).getAllByText(/named Main/).length).toBeGreaterThan(0);
  });
});

describe("the built set", () => {
  it("keeps the questions and the columns out of the page until the person opens them", async () => {
    await open();
    chooseLookup();
    const set = within(screen.getByRole("region", { name: "Built question set" }));
    const pages = within(set.getByRole("list", { name: "Built pages" }));
    expect(pages.getAllByRole("listitem").map((page) => page.getAttribute("aria-label"))).toEqual(["Client Details", "Staff"]);
    expect(set.queryByRole("table")).toBeNull();
    fireEvent.click(set.getByRole("button", { name: "Open the 2 questions of Client Details" }));
    expect(set.getByText("Trade")).toBeTruthy();
    expect(set.getByText(/Synth Product - Trade/)).toBeTruthy();
    fireEvent.click(set.getByRole("button", { name: "Open the 1 question of Staff" }));
    expect(set.queryByText("Role")).toBeNull();
    fireEvent.click(set.getByRole("button", { name: /^Open the 1 column of / }));
    expect(set.getByText("Role")).toBeTruthy();
  });

  it("shows the checks of SchemeServe on request", async () => {
    await open();
    press(/^Open the checks/);
    expect(screen.getAllByText(/risk group named Main/).length).toBeGreaterThan(0);
  });
});

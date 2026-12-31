// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { buildJobs } from "../../../test/build-hand-over";
import { json } from "../../../test/fake-fetch";
import { SPEC, REPLIES, sectionReply, specAct } from "../../../test/spec-build";
import { buildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import { useBuild } from "./useBuild";
import { useHandOver, type HandOverActions } from "./useHandOver";
import { useSpecHandOver } from "./useSpecHandOver";

// Slice 19 Task 15: a second UI takes a specification from the drop to a built bundle with the hooks of the job only. No view of V1 renders
// here. The model is fake, and the specification is made up.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const textOf = ({ files }: Pick<BuiltBundle, "files">) => [...files.values()].map((bytes) => new TextDecoder().decode(bytes)).join("\n");

function open(api: ReturnType<typeof specAct>) {
  const imported: BuiltBundle[] = [];
  const downloaded: string[] = [];
  const handOver: HandOverActions = { environment: "dev", ids: buildIds(), off: false, schemeOf: () => undefined, onImport: (bundle) => void imported.push(bundle), download: (name) => void downloaded.push(name) };
  const jobs = buildJobs(api.fetch);
  const onSessionEnded = vi.fn();
  const isKept = () => false;
  const view = renderHook(() => {
    const build = useBuild({ isKept, handOver, jobs, onSessionEnded, onPagesRead: () => {} });
    const review = useSpecHandOver({ spec: build.spec, handedOver: build.spec.result?.build, reading: build.readingReference, name: build.schemeName, reference: build.loaded });
    return { build, review };
  });
  return { now: () => view.result.current, imported, downloaded, onSessionEnded };
}

// The steps of the person up to the end of the build.
async function build({ now }: ReturnType<typeof open>) {
  act(() => now().build.choose([new File([SPEC], "synth.txt")]));
  await waitFor(() => expect(now().build.specSource?.read.sections).toHaveLength(4));
  act(() => now().build.spec.makePlan());
  await waitFor(() => expect(now().build.spec.plan).toBeDefined());
  act(() => now().build.spec.confirm());
  await waitFor(() => expect(now().build.spec.work).toBeUndefined());
}

function handOverOf({ now }: ReturnType<typeof open>) {
  const { build, review } = now();
  return renderHook(() => useHandOver({ build: build.spec.result!.build, reference: build.loaded, file: build.specSource!.file, fileKind: "specification", name: build.schemeName, state: review.state!, actions: build.specActions }));
}

it("takes a specification from the drop to a built bundle, and writes and stores nothing", async () => {
  const stored = vi.spyOn(Storage.prototype, "setItem");
  const api = specAct();
  const view = open(api);
  act(() => view.now().build.choose([new File([SPEC], "synth.txt")]));
  await waitFor(() => expect(view.now().build.specSource).toBeDefined());
  // The drop sends nothing. Each step starts when the person asks for it.
  expect(api.calls).toEqual([]);
  act(() => view.now().build.spec.makePlan());
  await waitFor(() => expect(view.now().build.spec.plan).toBeDefined());
  expect(api.bodies("build-page")).toEqual([]);
  act(() => view.now().build.spec.confirm());
  await waitFor(() => expect(view.now().build.spec.work).toBeUndefined());
  expect(api.bodies("build-page").map(({ section }) => section.title)).toEqual(["1. Proposer", "2. Premises", "3. Heating"]);
  expect(view.now().review.state).toMatchObject({ canGo: true, reasons: [] });

  const step = handOverOf(view);
  await act(() => step.result.current.onImport());
  expect(view.imported).toHaveLength(1);
  const { manifest, files } = view.imported[0]!;
  expect(manifest.origin).toMatchObject({ file: "synth.txt", fileKind: "specification" });
  const text = textOf({ files });
  expect(["TradingName", "Premises", "Street", "Use", "Heating"].filter((name) => !text.includes(name))).toEqual([]);
  // The same build also goes to a zip.
  await act(() => step.result.current.onDownload());
  expect(view.downloaded).toHaveLength(1);
  expect(step.result.current.work.status).toBe("saved");

  // Each request is a model call of the Worker. The import writes, and it is not part of the build.
  expect(api.calls.filter(({ url }) => !url.endsWith("/api/act"))).toEqual([]);
  expect(stored).not.toHaveBeenCalled();
});

it("blocks the hand over while a section failed, and completes the build after another run of that section", async () => {
  let works = false;
  const api = specAct({ section: ({ section: { title } }) => (title === "1. Proposer" && !works ? json(502, { error: "failed", message: "The model call failed." }) : sectionReply(REPLIES[title])) });
  const view = open(api);
  await build(view);
  expect(view.now().review.state?.canGo).toBe(false);
  expect(view.now().review.state?.reasons.join(" ")).not.toBe("");
  works = true;
  act(() => view.now().build.spec.runAgain("section-1"));
  await waitFor(() => expect(view.now().review.state?.canGo).toBe(true));
  await waitFor(() => expect(view.now().build.spec.work).toBeUndefined());
  const step = handOverOf(view);
  await act(() => step.result.current.onImport());
  expect(view.imported.map(textOf).join("")).toContain("TradingName");
});

import { useEffect, useRef, useState } from "react";
import { builtBundle, builtContent, contentKey, type BuildIds, type BuiltBundle } from "../../domain/build/built-bundle";
import type { HandOver, HandOverBuild } from "../../domain/build/hand-over";
import type { LoadedReference } from "../../domain/build/reference-bundle";
import { bundleDownloads, SUMMARY_FILE } from "../../domain/bundle/shape";
import { bundleSummary } from "../../domain/bundle/summary";
import type { BuiltFileKind } from "../../domain/bundle/types";
import { markdownDocument, type FileDocument } from "../../domain/office/file-document";
import { downloadFile, type Download } from "../download";

// The hand over of a build (slice 11 Task 15). It makes the bundle in memory, and gives it to the import panel, to a zip, or to the view of
// summary.md. Nothing here writes to SchemeServe, to the Worker, or to browser storage. handOver() in the domain says if it can go.

export type HandOverActions = {
  environment: string;
  // The ids of the bundles of this session. The workspace keeps them, so a new build panel uses them again.
  ids: BuildIds;
  // True while a run is in progress.
  off: boolean;
  // The scheme that an import of the bundle made on the environment.
  schemeOf: (bundleId: string) => { id: number; name: string } | undefined;
  onImport: (bundle: BuiltBundle) => void;
  // The build no longer gives the bundle that the import panel has. It is only there while that panel shows.
  onStale?: (bundleId: string) => void;
  download?: Download;
};

type Options = { build: HandOverBuild; reference: LoadedReference | undefined; file: string; fileKind: BuiltFileKind; name: string; state: HandOver; actions: HandOverActions };

export function useHandOver({ build, reference, file, fileKind, name, state, actions }: Options) {
  const [work, setWork] = useState<{ status: "idle" | "working" | "changed" | "fault" } | { status: "saved"; name: string }>({ status: "idle" });
  // While Assist makes a bundle, a second click does nothing. The buttons stay on, because a button that goes off loses the
  // focus.
  const working = useRef(false);
  const mounted = useRef(true);
  // The props of the last render. A bundle takes some time to make, and the build, the name, or the view can change then.
  const latest = useRef({ build, reference, file, name, state, actions });
  latest.current = { build, reference, file, name, state, actions };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The bundle that went to the import panel last. The build stays behind that panel, and a call can still change it there.
  const sent = useRef<string>();
  const { canGo: canMake } = state;
  const isImportShown = actions.onStale !== undefined;
  useEffect(() => {
    const bundleId = sent.current;
    if (bundleId === undefined || !isImportShown) return;
    let isOld = false;
    void (async () => {
      const now = canMake ? latest.current.actions.ids.idFor(await contentKey(builtContent({ build, reference, file, fileKind, schemeName: name }))).bundleId : undefined;
      if (isOld || now === bundleId) return;
      sent.current = undefined;
      latest.current.actions.onStale?.(bundleId);
    })();
    return () => {
      isOld = true;
    };
  }, [build, reference, file, fileKind, name, canMake, isImportShown]);

  // Makes the bundle of the build that the person sees now, and gives it to one action.
  // isCurrent is false when the build or the name changed since the click. The result is then dropped, and the view says so.
  async function make(use: (bundle: BuiltBundle, isCurrent: () => boolean) => Promise<string | undefined>) {
    if (!state.canGo || working.current) return;
    working.current = true;
    const isCurrent = () => {
      const now = latest.current;
      return now.build === build && now.reference === reference && now.file === file && now.name === name && now.state.canGo;
    };
    setWork({ status: "working" });
    try {
      const content = builtContent({ build, reference, file, fileKind, schemeName: name });
      const bundle = await builtBundle(content, actions.ids.idFor(await contentKey(content)));
      if (!mounted.current) return;
      const saved = isCurrent() ? await use(bundle, isCurrent) : undefined;
      if (!mounted.current) return;
      if (!isCurrent()) setWork({ status: "changed" });
      else setWork(saved === undefined ? { status: "idle" } : { status: "saved", name: saved });
    } catch {
      if (mounted.current) setWork({ status: "fault" });
    } finally {
      working.current = false;
    }
  }

  const onDownload = () =>
    make(async ({ files, manifest }, isCurrent) => {
      const zipName = zipNameOf(name);
      for await (const item of bundleDownloads(files, manifest, { shape: "zip", zipName, summary: bundleSummary(manifest) })) {
        if (isCurrent()) (actions.download ?? downloadFile)(item.name, item.content, item.type);
      }
      return zipName;
    });
  // The same bundle as the download, so the same summary.md.
  const viewSummary = async () => {
    // The line about an earlier download stays.
    const saved = work.status === "saved" ? work.name : undefined;
    let file: FileDocument | undefined;
    await make(async ({ manifest }) => {
      file = markdownDocument(SUMMARY_FILE, bundleSummary(manifest), "build-summary");
      return saved;
    });
    return file;
  };
  const onImport = () =>
    make(async (bundle) => {
      // The actions of the last render, because the click can be older than the view that shows now.
      sent.current = bundle.manifest.bundleId;
      latest.current.actions.onImport(bundle);
      return undefined;
    });

  // The schemes that an import from this session already made.
  const made = actions.ids.all().flatMap(({ bundleId }) => actions.schemeOf(bundleId) ?? []);
  return { work, isWorking: work.status === "working", made, onDownload, viewSummary, onImport };
}

// The name of the zip, from the scheme name. Only letters and digits stay, so the name needs no escape.
function zipNameOf(schemeName: string): string {
  const words = schemeName.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return `${["assist-build", ...words].join("-")}.zip`;
}

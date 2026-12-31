import { useEffect, useMemo, useRef, useState } from "react";
import { handOver, suggestedSchemeName, suggestedSpecName } from "../../domain/build/hand-over";
import { readReferenceBundle, type LoadedReference, type ReferenceRead } from "../../domain/build/reference-bundle";
import type { ActurisSource } from "../../domain/build/units";
import { dropQuestion, referenceQuestion } from "../leave";
import type { Jobs } from "../usage/job";
import { useLeave } from "../useLeave";
import { useSpecActivity, useWorkbookActivity, type BuildActivity, type EditsActivity, type RulesActivity } from "./build-activity";
import { BUILD_TEXT, SPEC_REFUSAL } from "./build-words";
import { countChoices } from "./choice-edits";
import { readSourceBytes, type SourceRead } from "./read-view";
import { pagesToRead, useSpecPages, type PagesToRead } from "./spec-pages";
import { readSpecification, specKind, specReadOf } from "./spec-read";
import { useActurisBuild } from "./useActurisBuild";
import { useBuildJob } from "./useBuildJob";
import type { HandOverActions } from "./useHandOver";
import { useSpecBuild, type SpecSource } from "./useSpecBuild";

// "Build from a source" (slice 11 Tasks 7, 15, 22, and 25): the read of a workbook or of a specification, its reference scheme, the build,
// the scheme name, and the work in progress. All of it stays in React state. Nothing here calls SchemeServe.

// The last file that Assist read. A file in progress, and a file that Assist refuses, do not change it, so a wrong file
// cannot remove a build. n is new for each file, so each one starts with closed lists.
type Loaded = { status: "empty" } | { status: "spec"; n: number; source: SpecSource } | { status: "read"; n: number; source: ActurisSource; file: string };

// loaded stays while Assist reads another bundle, and when Assist refuses that bundle.
export type ReferenceState = { loaded?: LoadedReference; reading: boolean; failed?: Extract<ReferenceRead, { ok: false }> };

// jobs holds the usage jobs of the builds. It makes the calls to the Worker for a specification.
// isKept: the import made the whole scheme of the bundle, so the build is no work in progress.
// onPagesRead: the step that reads the pages of a PDF ended with a text. The view can then move the focus.
type Options = { isKept: (bundleId: string | undefined) => boolean; handOver: HandOverActions; jobs: Jobs; onSessionEnded: () => void; onActivity?: (activity: BuildActivity) => void; onPagesRead: () => void };

export function useBuild({ isKept, handOver: actions, jobs, onSessionEnded, onActivity, onPagesRead }: Options) {
  const [state, setState] = useState<Loaded>({ status: "empty" });
  const [reading, setReading] = useState<{ spec: boolean }>();
  const [refused, setRefused] = useState<string>();
  const [firstOnly, setFirstOnly] = useState(false);
  // A newer drop replaces the read of an older one that is still in progress.
  const token = useRef(0);
  const usage = useBuildJob(jobs);
  const pages = useSpecPages(onSessionEnded);

  const [reference, setReference] = useState<ReferenceState>({ reading: false });
  const referenceToken = useRef(0);
  // The name that the person gave. Undefined shows the suggestion.
  const [name, setName] = useState<string>();

  // A new file replaces the build. The list of the input is empty after the choice, so the question keeps the files.
  const leaving = useLeave();
  const held = <T extends { bundleId?: string }>(part: T | undefined) => (part !== undefined && !isKept(part.bundleId) ? part : undefined);
  const dropped = () =>
    dropQuestion("replace", {
      build: { sections: held(now.results)?.sections ?? 0, changes: held(now.changes)?.count ?? 0, plan: now.plan, running: now.running, reading: now.reading },
      rules: held(now.rules),
      ratingEdits: held(now.ratings)?.count,
      documents: held(now.documents)?.count,
    });
  function choose(list: FileList | readonly File[] | null) {
    const files = [...(list ?? [])];
    if (files.length > 0) leaving.ask(dropped(), () => void take(files));
  }

  async function take(files: readonly File[]) {
    const [file] = files;
    if (!file) return;
    // A drop of more than one file reads the first file only, and says so.
    const mine = ++token.current;
    const isSpec = specKind(file.name) !== null;
    pages.close();
    setReading({ spec: isSpec });
    setRefused(undefined);
    const end = (result: { next: Loaded } | { reason: string }) => {
      setReading(undefined);
      setFirstOnly(files.length > 1);
      if ("reason" in result) return setRefused(result.reason);
      setState(result.next);
      setName(undefined);
    };
    if (isSpec) {
      const drop = usage.drop(file);
      const result = await readSpecification(drop.send, file).catch(() => ({ ok: false as const, reason: "failed" as const }));
      if (mine !== token.current) return drop.refused("not-confirmed");
      const accept = (read: SpecSource["read"]) => {
        drop.accepted(read.text.length);
        end({ next: { status: "spec", n: mine, source: { file: file.name, read } } });
      };
      const missing = pagesToRead(file, result);
      if (missing !== undefined) {
        setReading(undefined);
        const onDone = ({ text, unread, pictures }: PagesToRead) => {
          accept(specReadOf("pdf", text, unread, pictures));
          onPagesRead();
        };
        return pages.open({ pages: missing, send: drop.send, onDone, onClosed: () => drop.refused("not-confirmed") });
      }
      if (result.ok) return accept(result);
      drop.refused("failed");
      end({ reason: SPEC_REFUSAL[result.reason] });
      if (result.reason === "session-ended") onSessionEnded();
      return;
    }
    let read: SourceRead;
    try {
      read = readSourceBytes(await bytesOf(file));
    } catch {
      read = { ok: false, reason: BUILD_TEXT.unreadable };
    }
    if (mine !== token.current) return;
    if (read.ok) usage.close();
    end(read.ok ? { next: { status: "read", n: mine, source: read.source, file: file.name } } : { reason: read.reason });
  }

  // Another reference scheme, or none, starts a specification build again. A workbook build keeps the changes of the person.
  function askReference(verb: "change" | "remove", go: () => void) {
    const { results, plan, running } = activity.now;
    leaving.ask(state.status === "spec" ? referenceQuestion(verb, { build: { sections: held(results)?.sections ?? 0, changes: 0, plan, running }, rules: held(now.rules), ratingEdits: held(now.ratings)?.count, documents: held(now.documents)?.count }) : undefined, go);
  }

  async function takeReference(files: File[]) {
    const mine = ++referenceToken.current;
    setReference(({ loaded }) => ({ loaded, reading: true }));
    const result = await readReferenceBundle(files);
    if (mine === referenceToken.current) setReference(({ loaded }) => (result.ok ? { loaded: result.reference, reading: false } : { loaded, reading: false, failed: result }));
  }

  const removeReference = () => setReference(({ reading }) => ({ reading }));

  const source = state.status === "read" ? state.source : undefined;
  const specSource = state.status === "spec" ? state.source : undefined;
  // While Assist reads a reference scheme, handOver blocks both actions, because the build can change at the end of the read.
  const { loaded, reading: readingReference } = reference;
  const { choices, change, undo, defaults, result, stopped } = useActurisBuild(source, loaded);
  const spec = useSpecBuild({ send: usage.send, onCall: usage.onCall, onSessionEnded, source: specSource, reference: loaded });
  const activity = useSpecActivity(spec, actions, usage.handedOver);
  const [rules, setRules] = useState<RulesActivity>();
  const [documents, setDocuments] = useState<EditsActivity>();
  const [ratings, setRatings] = useState<EditsActivity>();
  const rulesCalls = useMemo(() => ({ send: usage.send, onCall: usage.onCall, onSessionEnded, onActivity: setRules }), [usage.send, usage.onCall, onSessionEnded]);
  const readsPages = pages.state?.busy === true;
  const schemeName = name ?? (source !== undefined ? suggestedSchemeName(source) : specSource !== undefined ? suggestedSpecName({ file: specSource.file, kind: specSource.read.kind, text: specSource.read.text }) : "");
  const handOverState = useMemo(() => (result === undefined ? undefined : handOver({ result, stopped, reading: readingReference, schemeName, reference: loaded })), [result, stopped, readingReference, schemeName, loaded]);
  const changed = countChoices(choices);
  const workbook = useWorkbookActivity(choices, source === undefined ? 0 : changed, actions);
  const now = useMemo<BuildActivity>(() => ({ ...activity.now, ...workbook.now, running: activity.now.running || readsPages, ...(readsPages ? { reading: true } : {}), ...(rules === undefined || (!rules.running && rules.decisions === undefined && rules.drafts === undefined && rules.questions === undefined) ? {} : { rules: { decisions: rules.decisions ?? 0, ...(rules.drafts === undefined ? {} : { drafts: rules.drafts }), ...(rules.questions === undefined ? {} : { questions: rules.questions }), ...(rules.running ? { running: true } : {}), ...(rules.bundleId === undefined ? {} : { bundleId: rules.bundleId }) } }), ...(ratings === undefined ? {} : { ratings }), ...(documents === undefined ? {} : { documents }) }), [activity.now, workbook.now, readsPages, rules, ratings, documents]);
  useEffect(() => onActivity?.(now), [onActivity, now]);
  // A build that starts or ends closes the question, because the question was about the work of that moment.
  const { stay } = leaving;
  useEffect(() => stay(), [now.running, stay]);
  return {
    state,
    // The file that Assist reads now, and why it refused the last one.
    reading,
    refused,
    firstOnly,
    // Asks before the files replace work in progress. leaving has the question.
    choose,
    leaving,
    hasWork: dropped() !== undefined,
    // The step that reads the pages of a PDF with no text.
    pages,
    reference,
    loaded,
    readingReference,
    askReference,
    takeReference,
    removeReference,
    schemeName,
    isSuggested: name === undefined && schemeName !== "",
    setName,
    // A workbook, its choices, and its result.
    source,
    choices,
    change,
    undo,
    defaults,
    result,
    stopped,
    changed,
    handOverState,
    workbookActions: workbook.actions,
    // A specification and its build.
    specSource,
    spec,
    specActions: activity.actions,
    rulesCalls,
    setDocuments,
    setRatings,
  };
}

// Blob.arrayBuffer() where the browser has it, else FileReader.
async function bytesOf(file: Blob): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === "function") return new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(file);
  });
}

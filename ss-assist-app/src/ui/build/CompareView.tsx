import { Fragment, memo, useId, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { REFERENCE_READ_TEXT, type LoadedReference } from "../../domain/build/reference-bundle";
import { compareBundles, type BundleCompare, type CompareItem, type ComparedQuestion, type CompareSide, type SideCounts } from "../../domain/bundle/compare";
import { lostLinksOf, readComparedBundle, type ComparedBundle, type ComparedRead } from "../../domain/bundle/compare-read";
import { questionSetRecords } from "../../domain/bundle/question-set";
import type { BuiltFileKind, BuiltOrigin, IdKind, Unmoved, UnmovedItem } from "../../domain/bundle/types";
import { isBlank } from "../../domain/question-set/blank";
import { CALCULATION_PAGE_ID, CALCULATION_PAGE_NAMES } from "../../domain/question-set/calculation-page";
import type { QuestionSet } from "../../domain/question-set/types";
import { REFUSAL_TEXT } from "../../jobs/import/problem-words";
import { ProblemRows } from "../bundle/ImportPanel";
import { WorkingLine } from "../parts/WorkingLine";
import { FIELD_LABELS } from "../plain-values";
import { Disclosure } from "./choice-parts";

// The compare view (slice 11 Task 17): a finished scheme against the current build, or against the export of the new
// scheme after its import. compareBundles() gives each match. The view reads files and the build in memory. It makes no
// request, it stores nothing, and it never changes the build.
//
// The finished scheme is not the reference scheme of the build (ReferenceStep.tsx). The build copies from the reference
// scheme. The compare only reads the finished scheme. The person can use one bundle for both.
//
// A set can have more than 1,000 questions. So the totals come first, and the rows of a page are not in the document until
// the person opens the page. No list is cut.

const count = (value: number) => value.toLocaleString("en-GB");
const items = (value: number) => `${count(value)} ${value === 1 ? "item" : "items"}`;
const day = (time: string) => new Date(time).toLocaleDateString("en-GB");

type SideLabel = "finished scheme" | "built side";

export const COMPARE_TEXT = {
  title: "Compare with a finished scheme (optional)",
  lead: "Load the bundle of a finished scheme that Assist exported. Assist shows what the build has, what it misses, and what differs. The browser reads the files. It sends nothing and writes nothing.",
  notReference: "The finished scheme is only for this compare. It is not the reference scheme of the build, and it never changes the build.",
  finishedInput: "Bundle of the finished scheme",
  chooseFinished: "Choose the finished scheme",
  useReference: (name: string) => `Compare with the reference scheme "${name}"`,
  remove: "Remove the finished scheme",
  clear: "Clear the message",
  builtInput: "Export of the new scheme",
  chooseBuilt: "Use the export of the new scheme",
  useCurrent: "Use the current build",
  builtNote: "The built side is the current build. After an import, you can export the new scheme and use that bundle in its place.",
  kinds: "Each bundle is a zip, or manifest.json with all its batch files.",
  noBuild: "There is no current build. Build from a source, or use the export of the new scheme.",
  reading: "Assist is checking the bundle.",
  refused: "Assist cannot compare this bundle:",
  refusedLabel: (side: SideLabel) => `Problems of the ${side}`,
  current: ({ file, state }: CurrentBuild) => `Current build: from "${file}". ${state}`,
  resultLabel: "Result of the compare",
  fault: "Assist cannot compare these question sets, because one of them has a fault.",
  counts: "Size of each side",
  filter: "Show",
  all: "All of the finished scheme",
  results: { exact: "Exact", fields: "Other fields differ", type: "Other type", missing: "Missing", extra: "Only in the build" },
  meaning: "An item is a question, or a column of a table. Exact means that each field is equal. The page and the position do not count. The value of a source id does not count, because it means nothing in another environment.",
  missingNote: "On a page with another title, Assist matches a question by its system id only. So a question can show as missing when the build has it on a renamed page with another system id. Look for it in \"Only in the build\".",
  calculationPage: (missing: number) =>
    `The built side has no calculation page. SchemeServe adds that page (${CALCULATION_PAGE_ID}) with its standard questions when it saves the set. So ${items(missing)} of that page ${missing === 1 ? "shows" : "show"} as missing here, and the new scheme gets ${missing === 1 ? "it" : "them"}. To compare ${missing === 1 ? "its" : "their"} fields, use the export of the new scheme.`,
  copied: {
    acturis: "This finished scheme is also the reference scheme of the build. The build copied its fixed pages from this scheme, so the questions of those pages match. They do not measure the build.",
    specification: "This finished scheme is also the reference scheme of the build. The build started from the whole question set of this scheme, so each question that it did not change matches. Those matches do not measure the build.",
    export: "This finished scheme is also the reference scheme of the build in this view. If the export comes from that build, the questions that Assist copied from this scheme match. They do not measure the build.",
  } satisfies Record<BuiltFileKind | "export", string>,
  idsNote: (rows: number) => `${items(rows)} with a match ${rows === 1 ? "has" : "have"} a source id that Assist did not compare. The row names the kind of the id. Check that both sides use the same item.`,
  ids: (kinds: readonly IdKind[]) => `Not compared: ${kinds.map((kind) => `${kind.replace(/-/g, " ")} id`).join(", ")}.`,
  byText: "Matched by text.",
  onPage: (title: string) => `On the page "${title}".`,
  differs: "Different fields:",
  leftOut: (side: SideLabel) => `Not in the compare: pages, triggers, and validators of the ${side} that a bundle cannot hold`,
  cut: (side: SideLabel, names: readonly string[]) => `The bundle of the ${side} comes from an export with a cut. It holds the main pages, the risk group Main, and only these other risk groups: ${names.join(", ")}. So a question of a risk group that is not in the bundle can show as missing, or as "Only in the build".`,
  pages: "Pages of the compare",
  none: "No item has this result.",
  noTitle: "Page with no title",
} as const;

export type CurrentBuild = { set: QuestionSet; file: string; fileKind: BuiltFileKind; state: string };

type Props = { build: CurrentBuild | undefined; reference?: LoadedReference };

// One side with the words that name it.
// - bundleId: absent for the current build, because a build gets its id at the hand-over.
// - lost: the triggers and validators with no target. The records can hold them, but the counts do not include them.
type Side = CompareSide & { about: string; bundleId?: string; origin?: BuiltOrigin; riskGroupCut: readonly string[]; unmoved: readonly Unmoved[]; lost: readonly Unmoved[] };

type Load = { status: "none" } | { status: "reading" } | { status: "failed"; read: Exclude<ComparedRead, { ok: true }> } | { status: "loaded"; side: Side };

function aboutBundle({ source, origin }: ComparedBundle): string {
  if (origin) return `"${origin.schemeName}", a bundle that Assist built from "${origin.file}" on ${day(origin.builtAt)}. It is not an export of a scheme.`;
  return aboutExport(source);
}

function aboutExport({ schemeName, schemeId, environment, questionSetVersion, readAt }: Pick<NonNullable<ComparedBundle["source"]>, "schemeName" | "schemeId" | "environment" | "questionSetVersion" | "readAt">): string {
  return `"${schemeName}" from ${environment}. Scheme id ${String(schemeId)}, ${questionSetVersion} question set, exported ${day(readAt)}.`;
}

function bundleSide(bundle: ComparedBundle): Side {
  const { records, bundleId, origin, riskGroupCut, unmoved } = bundle;
  return { records, bundleId, origin, riskGroupCut, unmoved, about: aboutBundle(bundle), lost: lostLinksOf(records) };
}

function referenceSide({ set, source, exported, unmoved }: LoadedReference): Side {
  const { records } = questionSetRecords(set);
  return { records, bundleId: source.bundleId, about: aboutExport({ ...source, ...exported }), riskGroupCut: [], unmoved, lost: lostLinksOf(records) };
}

function currentSide(set: QuestionSet): Side {
  const { records, unmoved } = questionSetRecords(set);
  return { records, unmoved, about: "", riskGroupCut: [], lost: lostLinksOf(records) };
}

// The note when the built side copied questions from the finished scheme. An export does not name the reference of its
// build, so its note is conditional.
function copiedNote(from: Side, to: Side, build: CurrentBuild | undefined, reference: LoadedReference | undefined): string | undefined {
  if (to.origin) return to.origin.reference?.bundleId === from.bundleId ? COMPARE_TEXT.copied[to.origin.fileKind] : undefined;
  if (build === undefined || reference?.source.bundleId !== from.bundleId) return undefined;
  return COMPARE_TEXT.copied[to.bundleId === undefined ? build.fileKind : "export"];
}

// The load of one side. A newer load replaces an older one that is still in progress.
function useLoad() {
  const [load, setLoad] = useState<Load>({ status: "none" });
  const token = useRef(0);
  const set = (next: Load) => {
    token.current++;
    setLoad(next);
  };
  async function take(files: File[]) {
    set({ status: "reading" });
    const mine = token.current;
    const read = await readComparedBundle(files);
    if (mine !== token.current) return;
    setLoad(read.ok ? { status: "loaded", side: bundleSide(read.bundle) } : { status: "failed", read });
  }
  return { load, set, take };
}

// The panel renders at each drag event and each letter of the scheme name, so the view renders only for a new value.
export const CompareView = memo(
  function CompareView({ build, reference }: Props) {
    const id = useId();
    const finished = useLoad();
    const other = useLoad();
    const chooseFinished = useRef<HTMLButtonElement>(null);
    const chooseBuilt = useRef<HTMLButtonElement>(null);
    const from = finished.load.status === "loaded" ? finished.load.side : undefined;
    const isCurrent = other.load.status === "none";
    const set = isCurrent && from !== undefined ? build?.set : undefined;
    const current = useMemo((): Side | undefined => (set === undefined ? undefined : currentSide(set)), [set]);
    const to = other.load.status === "loaded" ? other.load.side : current;
    const compare = useMemo(() => (from === undefined || to === undefined ? undefined : compareBundles(from, to)), [from, to]);
    return (
      <div className="build-steps">
        <section className="export-card" aria-labelledby={id}>
          <h2 id={id} className="export-card__title">
            {COMPARE_TEXT.title}
          </h2>
          <p className="compare__note">{COMPARE_TEXT.lead}</p>
          <p className="compare__note">{COMPARE_TEXT.notReference}</p>
          <LoadState load={finished.load} side="finished scheme" name="Finished scheme" />
          <div className="export-row">
            <FileButton buttonRef={chooseFinished} text={COMPARE_TEXT.chooseFinished} label={COMPARE_TEXT.finishedInput} name="compare-finished" onFiles={(files) => void finished.take(files)} />
            {reference && (
              <button type="button" className="small-button" onClick={() => finished.set({ status: "loaded", side: referenceSide(reference) })}>
                {COMPARE_TEXT.useReference(reference.source.schemeName)}
              </button>
            )}
            {(from || finished.load.status === "failed") && (
              <button
                type="button"
                className="small-button"
                onClick={() => {
                  finished.set({ status: "none" });
                  // This button goes, so the focus goes to the one that stays.
                  chooseFinished.current?.focus();
                }}
              >
                {from ? COMPARE_TEXT.remove : COMPARE_TEXT.clear}
              </button>
            )}
          </div>
          {/* The panel shows the state of the build above, so this card repeats it only next to a result. */}
          {isCurrent ? (build === undefined || from) && <p>{build === undefined ? COMPARE_TEXT.noBuild : COMPARE_TEXT.current(build)}</p> : <LoadState load={other.load} side="built side" name="Built side" />}
          <div className="export-row">
            <FileButton buttonRef={chooseBuilt} text={COMPARE_TEXT.chooseBuilt} label={COMPARE_TEXT.builtInput} name="compare-built" onFiles={(files) => void other.take(files)} />
            {!isCurrent && (
              <button
                type="button"
                className="small-button"
                onClick={() => {
                  other.set({ status: "none" });
                  chooseBuilt.current?.focus();
                }}
              >
                {COMPARE_TEXT.useCurrent}
              </button>
            )}
          </div>
          {isCurrent && build !== undefined && <p className="compare__note">{COMPARE_TEXT.builtNote}</p>}
          <p className="compare__note">{COMPARE_TEXT.kinds}</p>
          {from && to && compare && (compare.ok ? <Result compare={compare} from={from} to={to} copied={copiedNote(from, to, build, reference)} /> : <Fault />)}
        </section>
      </div>
    );
  },
  (a, b) => a.reference === b.reference && a.build?.set === b.build?.set && a.build?.file === b.build?.file && a.build?.fileKind === b.build?.fileKind && a.build?.state === b.build?.state,
);

// Each side has a question set and passed its checks, so this is a fault of Assist or of a build.
function Fault() {
  return (
    <p className="error" role="alert">
      {COMPARE_TEXT.fault}
    </p>
  );
}

function LoadState({ load, side, name }: { load: Load; side: SideLabel; name: string }) {
  if (load.status === "none") return null;
  if (load.status === "reading") return <WorkingLine text={COMPARE_TEXT.reading} />;
  if (load.status === "loaded") return <p role="status">{`${name}: ${load.side.about}`}</p>;
  const { read } = load;
  const reason = read.kind === "files" ? ` ${REFUSAL_TEXT[read.refusal]}` : read.kind === "no-question-set" ? ` ${REFERENCE_READ_TEXT.noSet}` : "";
  return (
    <div role="alert" aria-label={COMPARE_TEXT.refusedLabel(side)}>
      <p className="error">{`${COMPARE_TEXT.refused}${reason}`}</p>
      {read.kind === "bundle" && <ProblemRows checked={read.checked} />}
    </div>
  );
}

type FileButtonProps = { buttonRef: Ref<HTMLButtonElement>; text: string; label: string; name: string; onFiles: (files: File[]) => void };

function FileButton({ buttonRef, text, label, name, onFiles }: FileButtonProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button ref={buttonRef} type="button" className="small-button" onClick={() => input.current?.click()}>
        {text}
      </button>
      <label htmlFor={id} className="visually-hidden">
        {label}
      </label>
      <input
        id={id}
        name={name}
        ref={input}
        type="file"
        multiple
        accept=".zip,.json,.md,application/zip,application/json"
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          if (files.length > 0) onFiles(files);
          event.target.value = "";
        }}
      />
    </>
  );
}

// Each item of the finished scheme has one of the first four results. An item that only the built side has is "extra". So
// the first four add up to the finished scheme, and the first three and "extra" add up to the built side.
type ResultKind = keyof typeof COMPARE_TEXT.results;
type Found = Extract<ComparedQuestion, { found: true }>;
type Row = { result: ResultKind; item: CompareItem; match?: Found };

const RESULT_KINDS: readonly ResultKind[] = ["exact", "fields", "type", "missing", "extra"];
const TONES: Readonly<Record<ResultKind, string>> = { exact: "matched", fields: "choice", type: "choice", missing: "unresolved", extra: "choice" };

function rowOf(row: ComparedQuestion): Row {
  if (!row.found) return { result: "missing", item: row.reference };
  const { reference, built } = row;
  // The domain takes a null name and an empty name as two names, and the same for a type. For the person, both are blank.
  const differs = row.differs.filter((field) => (field !== "formName" && field !== "parent") || !isSame(reference[field], built[field]));
  const sameType = row.sameType || isSame(reference.controlType, built.controlType);
  return { result: differs.length === 0 ? "exact" : sameType ? "fields" : "type", item: reference, match: { ...row, differs, sameType } };
}

function isSame(a: string | null, b: string | null): boolean {
  return a === b || (isBlank(a) && isBlank(b));
}

type Compared = Extract<BundleCompare, { ok: true }>;

function Result({ compare, from, to, copied }: { compare: Compared; from: Side; to: Side; copied: string | undefined }) {
  const { totals, counts, extra } = compare;
  const [filter, setFilter] = useState<ResultKind | "all">("all");
  const rows = useMemo((): Row[] => [...compare.questions.map(rowOf), ...compare.extra.built.map((item): Row => ({ result: "extra", item }))], [compare]);
  const countOf = (kind: ResultKind) => rows.filter(({ result }) => result === kind).length;
  const shown = useMemo(() => rows.filter(({ result }) => (filter === "all" ? result !== "extra" : result === filter)), [rows, filter]);
  // Core adds the calculation page only (QSA/BLL/QuestionSetSerializerService.cs:924-936). PageUnderwriting comes with the
  // set of a new scheme (QuestionSetInput.cs:75), and it has no question.
  const hasCalculationPage = to.records.some(({ unit }) => unit.kind === "page" && unit.sourceId === CALCULATION_PAGE_ID);
  const isAdded = ({ result, item }: Row) => !hasCalculationPage && result === "missing" && item.pageId === CALCULATION_PAGE_ID && CALCULATION_PAGE_NAMES.includes(item.formName ?? "");
  const added = shown.filter(isAdded).length;
  const withIds = rows.filter(({ match }) => match !== undefined && match.idsNotCompared.length > 0).length;
  const builtTotal = counts.built.questions + counts.built.columns;
  return (
    <>
      <p role="status" aria-label={COMPARE_TEXT.resultLabel} className="banner">
        {`The finished scheme has ${count(totals.questions)} questions and columns: ${count(totals.found)} found in the build and ${count(extra.reference.length)} missing. ` +
          `Of the found items, ${count(totals.found - countOf("type"))} have the same type and ${count(countOf("exact"))} are exact. Assist matched ${count(totals.byFormName)} by system id and ${count(totals.byText)} by text. ` +
          `The built side has ${count(builtTotal)} questions and columns: ${count(totals.found)} with a match and ${count(extra.built.length)} that the finished scheme does not have.`}
      </p>
      {copied !== undefined && <p className="banner banner--unknown-outcome">{copied}</p>}
      <SizeTable finished={counts.reference} built={counts.built} from={from} to={to} />
      <Warnings side={from} name="finished scheme" />
      <Warnings side={to} name="built side" />
      <p className="compare__note">{COMPARE_TEXT.meaning}</p>
      {withIds > 0 && <p className="compare__note">{COMPARE_TEXT.idsNote(withIds)}</p>}
      <div className="trace-filter" role="group" aria-label={COMPARE_TEXT.filter}>
        <FilterButton text={COMPARE_TEXT.all} total={totals.questions} pressed={filter === "all"} onPress={() => setFilter("all")} />
        {RESULT_KINDS.map((kind) => (
          <FilterButton key={kind} text={COMPARE_TEXT.results[kind]} total={countOf(kind)} pressed={filter === kind} onPress={() => setFilter(kind)} />
        ))}
      </div>
      {added > 0 && <p className="banner banner--unknown-outcome">{COMPARE_TEXT.calculationPage(added)}</p>}
      {shown.some((row) => row.result === "missing" && !isAdded(row)) && <p className="banner banner--unknown-outcome">{COMPARE_TEXT.missingNote}</p>}
      {shown.length === 0 ? <p className="compare__note">{COMPARE_TEXT.none}</p> : <PageGroups key={filter} rows={shown} withCounts={filter === "all"} />}
    </>
  );
}

function FilterButton({ text, total, pressed, onPress }: { text: string; total: number; pressed: boolean; onPress: () => void }) {
  return (
    <button type="button" className="trace-filter__choice" aria-pressed={pressed} onClick={onPress}>
      {`${text} ${count(total)}`}
    </button>
  );
}

const SIZES: readonly [name: string, field: keyof SideCounts][] = [
  ["Pages", "pages"],
  ["Questions", "questions"],
  ["Columns", "columns"],
  ["Risk groups", "riskGroups"],
  ["Question triggers", "questionTriggers"],
  ["Page triggers", "pageTriggers"],
];

// The count that holds each kind of lost item. No count holds the validators.
const LOST_COUNT: Readonly<Partial<Record<UnmovedItem, keyof SideCounts>>> = { "page-trigger": "pageTriggers", "question-trigger": "questionTriggers" };

const isPage = ({ kind, item }: Unmoved) => kind === "page" && item === undefined;

function SizeTable({ finished, built, from, to }: { finished: SideCounts; built: SideCounts; from: Side; to: Side }) {
  const size = (counts: SideCounts, { lost }: Side, field: keyof SideCounts) => counts[field] - lost.filter(({ item }) => item !== undefined && LOST_COUNT[item] === field).length;
  const rows = [...SIZES.map(([name, field]) => [name, size(finished, from, field), size(built, to, field)] as const), ["Pages not counted", from.unmoved.filter(isPage).length, to.unmoved.filter(isPage).length] as const];
  return (
    <div className="export-table">
      <table aria-label={COMPARE_TEXT.counts}>
        <thead>
          <tr>
            <th scope="col">Count</th>
            <th scope="col" className="export-table__number">
              Finished scheme
            </th>
            <th scope="col" className="export-table__number">
              Built side
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, a, b]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td className="export-table__number mono">{count(a)}</td>
              <td className="export-table__number mono">{count(b)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PART_NAMES: Readonly<Record<UnmovedItem, string>> = { "page-trigger": "Page trigger", "question-trigger": "Question trigger", validator: "Validator" };

// sourceId is the position of a page in the set, from 0. A trigger or a validator has the name of its target.
function unmovedText({ sourceId, item, name, reason }: Unmoved): string {
  if (item !== undefined) return `${PART_NAMES[item]}${name === undefined ? "" : ` for "${name}"`}: ${reason}`;
  return `Page ${Number(sourceId) + 1} of the set${name === undefined ? "" : `, with the page id "${name}"`}: ${reason}`;
}

function Warnings({ side, name }: { side: Side; name: SideLabel }) {
  const { riskGroupCut } = side;
  const unmoved = [...side.unmoved, ...side.lost];
  return (
    <>
      {riskGroupCut.length > 0 && <p className="banner banner--unknown-outcome">{COMPARE_TEXT.cut(name, riskGroupCut)}</p>}
      {unmoved.length > 0 && (
        <div className="banner banner--unknown-outcome">
          <p className="build-limits__lead">{COMPARE_TEXT.leftOut(name)}</p>
          <ul className="build-limits" aria-label={COMPARE_TEXT.leftOut(name)}>
            {unmoved.map((item, index) => (
              <li key={index}>{unmovedText(item)}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// The rows of each page, in the order of the set. A page of the finished scheme groups its items, and a page of the built
// side groups the items that only the built side has. A bundle holds each page id once.
function PageGroups({ rows, withCounts }: { rows: readonly Row[]; withCounts: boolean }) {
  const groups = new Map<string | null, Row[]>();
  for (const row of rows) {
    const list = groups.get(row.item.pageId);
    if (list) list.push(row);
    else groups.set(row.item.pageId, [row]);
  }
  return (
    <ul className="build-list" aria-label={COMPARE_TEXT.pages}>
      {[...groups].map(([pageId, own]) => {
        const title = titleOf(own[0].item);
        // Two pages can have one title, so the name for a screen reader also has the page id.
        const name = `${title} (${pageId ?? ""})`;
        return (
          <li key={pageId} className="build-item">
            <span className="build-item__name">{title}</span>
            <span className="mapping-row__source">{withCounts ? pageCounts(own) : items(own.length)}</span>
            <Disclosure label={`the ${items(own.length)}`} of={name}>
              {() => <RowTable label={`Items of ${name}`} rows={own} />}
            </Disclosure>
          </li>
        );
      })}
    </ul>
  );
}

function pageCounts(rows: readonly Row[]): string {
  const parts = RESULT_KINDS.flatMap((kind) => {
    const total = rows.filter(({ result }) => result === kind).length;
    return total === 0 ? [] : [`${COMPARE_TEXT.results[kind]} ${count(total)}`];
  });
  return `${items(rows.length)}: ${parts.join(", ")}`;
}

function RowTable({ label, rows }: { label: string; rows: readonly Row[] }) {
  return (
    <div className="export-table build-compare">
      <table aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Text</th>
            <th scope="col">System id</th>
            <th scope="col">Type</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, result, match }, index) => (
            <tr key={index}>
              <td>{item.text}</td>
              <td className="mono build-id">
                <SystemId item={item} />
              </td>
              <td>{item.controlType}</td>
              <td>
                <span className={`mapping-pill mapping-pill--${TONES[result]}`}>{COMPARE_TEXT.results[result]}</span>
                {match && <Match row={match} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A column shows the system id of its question first.
function SystemId({ item: { parent, formName, kind } }: { item: CompareItem }) {
  return <>{kind === "column" ? `${parent ?? ""} > ${formName ?? ""}` : formName}</>;
}

function titleOf({ pageTitle }: CompareItem): string {
  return pageTitle === null || isBlank(pageTitle) ? COMPARE_TEXT.noTitle : pageTitle;
}

// The words for the fields that a compare shows often. Another field keeps its name in Core's JSON. A column has the fields
// of a question too, so its text is not a "Question text".
const FIELD_NAMES: Readonly<Record<string, string>> = {
  ...FIELD_LABELS,
  text: "Text",
  parent: "Question of the column",
  columns: "Columns",
  options: "Options",
  key: "Key column",
  group: "Question group",
  riskGroup: "Risk group",
  defaultValue: "Default value",
  readOnly: "Read only",
  resetIfHidden: "Reset when hidden",
  linkText: "Link text",
  maxPageLimit: "Row limit",
  charges: "Charges",
  modifiers: "Modifiers",
  terms: "Policy terms",
};

function FieldName({ field }: { field: string }) {
  return Object.hasOwn(FIELD_NAMES, field) ? <>{FIELD_NAMES[field]}</> : <span className="mono">{field}</span>;
}

// How the match differs from the item of the finished scheme.
function Match({ row: { reference, built, matchedBy, sameType, differs, idsNotCompared } }: { row: Found }) {
  const lines: [key: string, line: ReactNode][] = [];
  if (matchedBy === "text") lines.push(["by", COMPARE_TEXT.byText]);
  if (!isSame(reference.formName, built.formName) || !isSame(reference.parent, built.parent)) {
    lines.push(["id", <>System id in the build: <span className="mono"><SystemId item={built} /></span></>]);
  }
  if (!sameType) lines.push(["type", `Type in the build: ${built.controlType || "none"}`]);
  if (!isSame(reference.text, built.text)) lines.push(["text", `Text in the build: ${built.text || "none"}`]);
  if (!isSame(reference.pageTitle, built.pageTitle)) lines.push(["page", COMPARE_TEXT.onPage(titleOf(built))]);
  if (differs.length > 0) lines.push(["fields", <>{COMPARE_TEXT.differs} {differs.map((field, index) => <Fragment key={field}>{index > 0 && ", "}<FieldName field={field} /></Fragment>)}</>]);
  if (idsNotCompared.length > 0) lines.push(["ids", COMPARE_TEXT.ids(idsNotCompared)]);
  return lines.map(([key, line]) => (
    <p key={key} className="compare__note">
      {line}
    </p>
  ));
}

import { memo, useCallback, useRef, useState, type ReactNode } from "react";
import type { ApiClient, ApiResult } from "../../client/api";
import { VIEW_PAGE_SIZE } from "../../client/data-lookups";
import { readCaseDocumentPage, type CaseDocument } from "../../client/documents";
import { readInsurerPage } from "../../client/insurers";
import { getTemplateRecord, readEndorsementPage, readTemplatePage, type EndorsementListItem } from "../../client/library";
import { getInsurer, getRules, insurerName } from "../../client/rules";
import { getQuestionSet, getQuestionSetById } from "../../client/schemes";
import type { SourceRecord } from "../../domain/proposal";
import { parseQuestionSet } from "../../domain/question-set/parse";
import type { QuestionSet } from "../../domain/question-set/types";
import { parseRules } from "../../domain/rules/parse";
import { searchQuery } from "../../domain/rules/search";
import type { Rule } from "../../domain/rules/types";
import { ruleSummary, wordsText, type QuestionTexts } from "../../domain/rules/words";
import { findDateText } from "../../jobs/case/find-format";
import { NoteButton, NotesScope, useNotesReady } from "../notes/NoteMarks";
import { QuestionSetTree } from "../QuestionSetTree";
import { insurerLabel, type InsurerNames } from "../rules/insurer-label";
import { RuleSearchInput } from "../rules/RulesToolbar";
import { ruleMatchesSearch } from "../rules/RulesView";
import { failureReason } from "../text";
import type { SourceReader, SourceViewerKind } from "./source-reader";
import { TemplateView } from "./TemplateView";
import { MAX_VIEWER_ROWS, PageControls, usePages, type PageRead } from "./viewer-pages";

// Slice 7 Task 19 (Nic, 2026-12-02): a viewer for each source of scheme configuration. Each one follows the rules of
// Task 9af of slice 5: Show reads the source again with the session of the page, a long list reads one page at a time
// with More and keeps at most 1,000 rows, and Hide unmounts the viewer, so the data goes. Nothing goes to browser
// storage. The question set and the rules use the searches of the scheme edit and the rules view. No viewer adds a
// search of its own.

// The viewers read no question text and no insurer name for the rules, so a rule shows form names and insurer ids.
const NO_TEXTS: QuestionTexts = new Map();
const NO_NAMES: InsurerNames = new Map();

type Column<T> = { header: string; cell: (item: T) => ReactNode };

// One row of a table. More adds rows, so the rows already shown do not render again.
const ItemRow = memo(function ItemRow({ item, columns }: { item: unknown; columns: readonly Column<unknown>[] }) {
  return (
    <tr>
      {columns.map((column) => (
        <td key={column.header}>{column.cell(item)}</td>
      ))}
    </tr>
  );
});

// A table of the items read so far, with the source name as its name.
function ItemTable<T>({ name, items, columns, keyOf }: { name: string; items: readonly T[]; columns: readonly Column<T>[]; keyOf: (item: T) => number }) {
  return (
    <div className="source-viewer__scroll">
      <table className="source-viewer__table" aria-label={name}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.header} scope="col">
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <ItemRow key={keyOf(item)} item={item} columns={columns as readonly Column<unknown>[]} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A list viewer: read gives one page. noun names the items in the count line, such as "Insurers".
function ListViewer<T>({
  reader,
  read,
  pageSize = VIEW_PAGE_SIZE,
  name,
  noun,
  columns,
  keyOf,
  keepsWords = false,
}: {
  reader: SourceReader;
  read: (skip: number, isCurrent: () => boolean) => Promise<PageRead<T>>;
  pageSize?: number;
  name: string;
  noun: string;
  columns: readonly Column<T>[];
  keyOf: (item: T) => number;
  // For a table with many short columns: no column gets smaller than its longest word.
  keepsWords?: boolean;
}) {
  const { pages, more, retry } = usePages(reader, read, pageSize);
  return (
    <div className={keepsWords ? "source-viewer source-viewer--words" : "source-viewer"}>
      {pages.items.length > 0 && <ItemTable name={name} items={pages.items} columns={columns} keyOf={keyOf} />}
      <PageControls pages={pages} noun={noun} onMore={more} onRetry={retry} />
    </div>
  );
}

// The question set: one read, parsed in the browser, shown as the question-set tree of the scheme row with its search.
export function QuestionSetViewer({ reader, kind }: { reader: SourceReader; kind: Extract<SourceViewerKind, { kind: "question-set" }> }) {
  const read = useCallback(async (): Promise<PageRead<QuestionSet>> => {
    const result = "questionSetId" in kind ? await getQuestionSetById(reader.api, kind.questionSetId) : await getQuestionSet(reader.api, kind.schemeId, kind.version);
    if (!result.ok) return result;
    const parsed = parseQuestionSet(result.data);
    if (!parsed.ok) return { ok: false, kind: "bad-shape" };
    return { ok: true, status: result.status, data: { items: [parsed.set], total: 1 } };
  }, [reader, kind]);
  const { pages, more, retry } = usePages(reader, read);
  const set = pages.items[0];
  return (
    <div className="source-viewer">
      {set && <QuestionSetTree set={set} />}
      <PageControls pages={pages} noun={null} onMore={more} onRetry={retry} />
    </div>
  );
}

type Insurer = { insurerId: number; name: string };

const INSURER_COLUMNS: readonly Column<Insurer>[] = [
  { header: "Id", cell: (insurer) => insurer.insurerId },
  { header: "Name", cell: (insurer) => insurer.name },
];

// The insurers of a scheme, or of the account when schemeId is null: the id and the name of each, 50 a page.
export function InsurersViewer({ reader, schemeId, name }: { reader: SourceReader; schemeId: number | null; name: string }) {
  const read = useCallback((skip: number) => readInsurerPage(reader.api, schemeId, skip, VIEW_PAGE_SIZE), [reader, schemeId]);
  return <ListViewer reader={reader} read={read} name={name} noun="Insurers" columns={INSURER_COLUMNS} keyOf={(insurer) => insurer.insurerId} />;
}

// The page size of a viewer that reads each record by id. The paced queue reads one record a second.
const BY_ID_PAGE_SIZE = 10;

// One record that a viewer read again by id, or the reason that Assist could not read it.
type ByIdItem<T> = { id: number; read: T } | { id: number; failed: string };

// A page of records read again by id, one GET each, through the paced queue of the session (src/client/retry.ts):
// one GET at a time, and a wait and a retry after a 429. SchemeServe returns 429 on a burst of reads (slice 7 plan,
// "Found in use, 2026-11-27"). isCurrent is the check of the load, so the queue sends nothing for a load that is no
// longer needed. A page holds BY_ID_PAGE_SIZE records, so the first rows show after about 10 seconds. A session that
// ended stops the page. Any other failure shows on the row of its record.
async function readByIds<T>(
  reader: SourceReader,
  records: readonly SourceRecord[],
  skip: number,
  isCurrent: () => boolean,
  readOne: (api: ApiClient, id: number) => Promise<ApiResult<T>>,
): Promise<PageRead<ByIdItem<T>>> {
  const api = reader.queue.reads({ isCurrent });
  const ids = records.slice(skip, skip + BY_ID_PAGE_SIZE).map((record) => record.id);
  const results: { id: number; result: ApiResult<T> }[] = [];
  for (const id of ids) {
    const result = await readOne(api, id);
    results.push({ id, result });
    if (!result.ok && (result.kind === "session-ended" || result.kind === "signed-out")) break;
  }
  const ended = results.find(({ result }) => !result.ok && (result.kind === "session-ended" || result.kind === "signed-out"));
  if (ended && !ended.result.ok) return ended.result;
  const items = results.map(({ id, result }): ByIdItem<T> => (result.ok ? { id, read: result.data } : { id, failed: failureReason("Not read.", result.kind, result.status) }));
  return { ok: true, status: 200, data: { items, total: records.length } };
}

function byIdCell<T>(item: ByIdItem<T>, cell: (read: T) => ReactNode): ReactNode {
  return "read" in item ? cell(item.read) : item.failed;
}

const INSURER_BY_ID_COLUMNS: readonly Column<ByIdItem<Record<string, unknown>>>[] = [
  { header: "Id", cell: (item) => item.id },
  { header: "Name", cell: (item) => byIdCell(item, (record) => insurerName(record) ?? "") },
];

// Each insurer that a loop read by id, such as the insurers on the scheme of the rules view. Each is read again by id
// (GET /insurers/{id}, InsurersApi/Controllers/InsurersController.cs:61-65).
export function InsurersByIdViewer({ reader, records, name }: { reader: SourceReader; records: readonly SourceRecord[]; name: string }) {
  const read = useCallback(
    (skip: number, isCurrent: () => boolean) => readByIds(reader, records, skip, isCurrent, (api, id) => getInsurer(api, id)),
    [reader, records],
  );
  return <ListViewer reader={reader} read={read} pageSize={BY_ID_PAGE_SIZE} name={name} noun="Insurers" columns={INSURER_BY_ID_COLUMNS} keyOf={(item) => item.id} />;
}

const NO_SUMMARY = "No summary in words.";

const RULE_COLUMNS: readonly Column<Rule>[] = [
  { header: "Id", cell: (rule) => rule.ruleId },
  // Core gives a rule no name (RulesApi/Models/Rule.cs:21-42, :66-76), so the card shows its summary in words.
  {
    header: "Summary",
    cell: (rule) => {
      const words = ruleSummary(rule, NO_TEXTS);
      return words === null ? NO_SUMMARY : wordsText(words) || NO_SUMMARY;
    },
  },
  { header: "Insurer", cell: (rule) => insurerLabel(rule.insurerId, NO_NAMES) },
  { header: "On or off", cell: (rule) => (rule.enabled ? "On" : "Off") },
];

type KeptRules = { rules: Rule[]; total: number; problems: number };

// The rules of a scheme. Core gives every rule in one list, with no paging (RulesApi/Controllers/RulesController.cs:28-44,
// RulesApi/DAL/RulesData.cs:84-92). So the viewer reads the list once, keeps at most 1,000 rules, and shows 50 a page
// with More. The rule search of the rules view searches the rules that the viewer keeps.
export function RulesViewer({ reader, schemeId, name }: { reader: SourceReader; schemeId: number; name: string }) {
  const kept = useRef<KeptRules | null>(null);
  const read = useCallback(
    async (skip: number): Promise<PageRead<Rule>> => {
      if (kept.current === null) {
        const result = await getRules(reader.api, schemeId);
        if (!result.ok) return result;
        if (!Array.isArray(result.data)) return { ok: false, kind: "bad-shape" };
        const parsed = parseRules(result.data);
        kept.current = { rules: parsed.rules.slice(0, MAX_VIEWER_ROWS), total: parsed.rules.length, problems: parsed.problems.length };
      }
      const { rules, total } = kept.current;
      return { ok: true, status: 200, data: { items: rules.slice(skip, skip + VIEW_PAGE_SIZE), total } };
    },
    [reader, schemeId],
  );
  const { pages, more, retry } = usePages(reader, read);
  const [text, setText] = useState("");
  const searching = searchQuery(text) !== null;
  const all = kept.current?.rules ?? [];
  const shown = searching ? all.filter((rule) => ruleMatchesSearch(rule, text, { insurerNames: NO_NAMES, questionTexts: NO_TEXTS })) : pages.items;
  const problems = kept.current?.problems ?? 0;
  return (
    <div className="source-viewer">
      {pages.items.length > 0 && <RuleSearchInput value={text} onChange={setText} />}
      {shown.length > 0 && <ItemTable name={name} items={shown} columns={RULE_COLUMNS} keyOf={(rule) => rule.ruleId} />}
      {searching ? (
        <p role="status" className="source-viewer__count">
          {`${shown.length} of the ${all.length} rules that Assist keeps match.`}
        </p>
      ) : (
        <PageControls pages={pages} noun="Rules" onMore={more} onRetry={retry} />
      )}
      {problems > 0 && <p className="source-viewer__hint">{`${problems} ${problems === 1 ? "rule does" : "rules do"} not have a shape that Assist reads.`}</p>}
    </div>
  );
}

const ENDORSEMENT_COLUMNS: readonly Column<EndorsementListItem>[] = [
  { header: "Id", cell: (item) => item.endorsementLibId },
  { header: "Code", cell: (item) => item.identifier ?? "" },
  { header: "Title", cell: (item) => item.title ?? "" },
  { header: "Insurer", cell: (item) => insurerLabel(item.insurerId, NO_NAMES) },
];

// With the notes of the open scheme, each endorsement has its note.
const ENDORSEMENT_NOTE_COLUMNS: readonly Column<EndorsementListItem>[] = [
  ...ENDORSEMENT_COLUMNS,
  { header: "Note", cell: (item) => <NoteButton item={{ kind: "endorsement", id: String(item.endorsementLibId) }} name={item.title || item.identifier || `Endorsement ${item.endorsementLibId}`} /> },
];

// The endorsement library of a scheme: the id, the code, the title, and the insurer of each endorsement, 50 a page.
export function EndorsementsViewer({ reader, schemeId, name }: { reader: SourceReader; schemeId: number; name: string }) {
  const read = useCallback((skip: number) => readEndorsementPage(reader.api, schemeId, skip, VIEW_PAGE_SIZE), [reader, schemeId]);
  const hasNotes = useNotesReady(schemeId);
  return (
    <NotesScope schemeId={schemeId}>
      <ListViewer reader={reader} read={read} name={name} noun="Endorsements" columns={hasNotes ? ENDORSEMENT_NOTE_COLUMNS : ENDORSEMENT_COLUMNS} keyOf={(item) => item.endorsementLibId} keepsWords />
    </NotesScope>
  );
}

type TemplateRow = { documentTemplateId: number; name: string | null; insurerId: number };

const TEMPLATE_COLUMNS: readonly Column<TemplateRow>[] = [
  { header: "Id", cell: (item) => item.documentTemplateId },
  { header: "Name", cell: (item) => item.name ?? "" },
  { header: "Insurer", cell: (item) => insurerLabel(item.insurerId, NO_NAMES) },
  { header: "File", cell: (item) => <TemplateView id={item.documentTemplateId} name={item.name} /> },
];

// The document templates of a scheme, in debug only: the id, the name, and the insurer of each, 50 a page. The list
// route gives no file link. Assist reads a file only when the person presses its View.
export function TemplatesViewer({ reader, schemeId, name }: { reader: SourceReader; schemeId: number; name: string }) {
  const read = useCallback((skip: number) => readTemplatePage(reader.api, schemeId, skip, VIEW_PAGE_SIZE), [reader, schemeId]);
  return <ListViewer reader={reader} read={read} name={name} noun="Templates" columns={TEMPLATE_COLUMNS} keyOf={(item) => item.documentTemplateId} />;
}

// The record of one template, without its file link. getTemplateRecord drops the link and never follows it.
async function readTemplateRow(api: ApiClient, id: number): Promise<ApiResult<TemplateRow>> {
  const result = await getTemplateRecord(api, id);
  if (!result.ok) return result;
  const { record } = result.data;
  const name = typeof record.name === "string" ? record.name : null;
  const insurerId = typeof record.insurerId === "number" ? record.insurerId : 0;
  return { ok: true, status: result.status, data: { documentTemplateId: id, name, insurerId } };
}

const TEMPLATE_BY_ID_COLUMNS: readonly Column<ByIdItem<TemplateRow>>[] = [
  { header: "Id", cell: (item) => item.id },
  { header: "Name", cell: (item) => byIdCell(item, (row) => row.name ?? "") },
  { header: "Insurer", cell: (item) => byIdCell(item, (row) => insurerLabel(row.insurerId, NO_NAMES)) },
  { header: "File", cell: (item) => "read" in item && <TemplateView id={item.id} name={item.read.name} /> },
];

// Each template that the export read by id, in debug only. Each is read again by id (GET /documenttemplates/{id},
// DocumentTemplatesApi/Controllers/DocumentTemplateController.cs:75-96). Assist reads a file only when the person presses its View.
export function TemplatesByIdViewer({ reader, records, name }: { reader: SourceReader; records: readonly SourceRecord[]; name: string }) {
  const read = useCallback((skip: number, isCurrent: () => boolean) => readByIds(reader, records, skip, isCurrent, readTemplateRow), [reader, records]);
  return <ListViewer reader={reader} read={read} pageSize={BY_ID_PAGE_SIZE} name={name} noun="Templates" columns={TEMPLATE_BY_ID_COLUMNS} keyOf={(item) => item.id} />;
}

// Slice 7 Task 21: the documents on a case. The card shows the fields of the list item. Template 0 means that no template
// made the document, such as an upload.
const CASE_DOCUMENT_COLUMNS: readonly Column<CaseDocument>[] = [
  { header: "Id", cell: (item) => item.documentId },
  { header: "Type", cell: (item) => item.type ?? NOT_KNOWN },
  { header: "Status at generation", cell: (item) => item.generatedAtStatus ?? NOT_KNOWN },
  { header: "Created", cell: (item) => findDateText(item.createdDate) },
  { header: "Template", cell: (item) => (item.documentTemplateId === null ? "" : item.documentTemplateId === 0 ? "None" : item.documentTemplateId) },
];

// The text for a missing type or status, the same as findDateText gives for a missing date.
const NOT_KNOWN = "not known";

// Core refuses the whole page with 403 when the user may not open one document on it
// (DocumentsApi/Controllers/DocumentsController.cs:43-50).
export const CASE_DOCUMENTS_REFUSED = "SchemeServe refused the list. One or more documents on this case are not open to this user.";

// The documents on a case, 50 a page with More. The viewer reads the list only, never a document by id or a file. The
// rows stay in React state of the open viewer only, and Hide drops them. Nothing goes to browser storage.
export function CaseDocumentsViewer({ reader, caseId, name }: { reader: SourceReader; caseId: number; name: string }) {
  // A page with an item that Assist cannot read, such as an item of another case, gives bad-json from the client. The
  // viewer keeps none of that page and shows the shape text.
  const read = useCallback(
    async (skip: number): Promise<PageRead<CaseDocument>> => {
      const result = await readCaseDocumentPage(reader.api, caseId, skip, VIEW_PAGE_SIZE);
      if (result.ok) return result;
      if (result.kind === "http" && result.status === 403) return { ok: false, kind: "refused", text: CASE_DOCUMENTS_REFUSED };
      if (result.kind === "bad-json") return { ok: false, kind: "bad-shape" };
      return result;
    },
    [reader, caseId],
  );
  return <ListViewer reader={reader} read={read} name={name} noun="Documents" columns={CASE_DOCUMENT_COLUMNS} keyOf={(item) => item.documentId} />;
}

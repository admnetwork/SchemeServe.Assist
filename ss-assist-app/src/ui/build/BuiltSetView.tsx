import { useId } from "react";
import type { ActurisBuild } from "../../domain/build/acturis-build";
import { checksOf } from "../../domain/build/acturis-result";
import type { HandOverBuild } from "../../domain/build/hand-over";
import type { FixedPagesRecord, ReferencePremises } from "../../domain/build/fixed-pages";
import type { Question, QuestionPage, QuestionSet, TableColumn } from "../../domain/question-set/types";
import { CheckList, checkSummary } from "../CheckList";
import { plural } from "../text";
import { Disclosure } from "./choice-parts";

// The built set and the fixed pages (slice 11 Task 15). A set can have hundreds of questions and columns, so each list
// is closed at first, and its content is not in the page until the person opens it.

export const SET_TEXT = {
  title: "Built question set",
  lead: "These are the pages that Assist built from the workbook, in the order of the quote.",
  checks: "The checks that Assist makes on a question set before a save:",
  fixedTitle: "Fixed pages",
  source: ({ schemeName, bundleId, schemeId }: FixedPagesRecord["pages"][number]["source"]) => `Assist copied these pages from "${schemeName}", scheme id ${String(schemeId)}, bundle ${bundleId}.`,
  none: "Assist copied no page.",
  notCounted: "The coverage does not count a copied page, because the page does not come from the workbook.",
  hidden: (to: string) => `Its trigger now tests "${to}".`,
  otherPages: "Assist did not copy these pages, because the workbook gives them or no rule names them:",
  premises: ({ multiPage, pageTitle }: ReferencePremises) => `Assist did not copy the product columns and the charges of "${multiPage}" on the page "${pageTitle}". The workbook does not ask them, so add the ones that the product needs in SchemeServe.`,
} as const;

// The pages of a workbook build. A specification build shows its pages in SpecPageList.tsx.
export function BuiltSetView({ build }: { build: HandOverBuild }) {
  const titleId = useId();
  const copied = new Set(build.fixedPages?.pages.map((page) => page.pageId));
  const lookups = lookupNames(build);
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {SET_TEXT.title}
      </h2>
      <p className="compare__note">{SET_TEXT.lead}</p>
      <ul className="build-list" aria-label="Built pages">
        {build.set.questionPages
          .filter((page) => !copied.has(page.questionPageId ?? ""))
          .map((page) => (
            <PageItem key={page.questionPageId} page={page} lookups={lookups} />
          ))}
      </ul>
      <p className="compare__note">{SET_TEXT.checks}</p>
      <SetChecks set={build.set} />
    </section>
  );
}

export const SetChecks = ({ set }: { set: QuestionSet }) => <Disclosure label="the checks">{() => <Checks set={set} />}</Disclosure>;

// All the checks of slice 1. They run only while the list is open, so a change of a choice stays fast. The fail checks run
// for each build, in acturisResult().
function Checks({ set }: { set: QuestionSet }) {
  const results = checksOf(set);
  return (
    <>
      <p className="compare__note">{checkSummary(results)}</p>
      <CheckList results={results} />
    </>
  );
}

function PageItem({ page, lookups, note }: { page: QuestionPage; lookups: ReadonlyMap<string, string>; note?: string }) {
  const title = page.pageTitle ?? "";
  const columns = page.questions.reduce((sum, question) => sum + question.columns.length, 0);
  return (
    <li className="build-item" aria-label={title}>
      <span className="build-item__name">{title}</span>
      <span className="mapping-row__source">{`${plural(page.questions.length, "question", "questions")}${columns === 0 ? "" : `, ${plural(columns, "column", "columns")}`}`}</span>
      {note !== undefined && <p className="compare__note">{note}</p>}
      <QuestionTables page={page} lookups={lookups} />
    </li>
  );
}

// The questions of one page, and the columns of its tables.
export function QuestionTables({ page, lookups, startsOpen = false }: { page: QuestionPage; lookups: ReadonlyMap<string, string>; startsOpen?: boolean }) {
  const title = page.pageTitle ?? "";
  if (page.questions.length === 0) return null;
  return (
    <Disclosure label={`the ${plural(page.questions.length, "question", "questions")}`} of={title} startsOpen={startsOpen}>
      {() => (
        <>
          <ControlTable label={`Questions of ${title}`} controls={page.questions} lookups={lookups} />
          {page.questions
            .filter((question) => question.columns.length > 0)
            .map((question) => (
              <Disclosure key={question.formName} label={`the ${plural(question.columns.length, "column", "columns")}`} of={question.formName ?? ""}>
                {() => <ControlTable label={`Columns of ${question.formName ?? ""}`} controls={question.columns} lookups={lookups} />}
              </Disclosure>
            ))}
        </>
      )}
    </Disclosure>
  );
}

function ControlTable({ label, controls, lookups }: { label: string; controls: readonly (Question | TableColumn)[]; lookups: ReadonlyMap<string, string> }) {
  return (
    <div className="export-table">
      <table aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Text</th>
            <th scope="col">System id</th>
            <th scope="col">Type</th>
          </tr>
        </thead>
        <tbody>
          {controls.map((control, index) => (
            <tr key={`${index}:${control.formName}`}>
              <td>{control.text}</td>
              <td className="mono build-id">{control.formName}</td>
              <td>{typeText(control, lookups)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function typeText({ controlType, fileLookup, required }: Question | TableColumn, lookups: ReadonlyMap<string, string>): string {
  const lookup = lookups.get(fileLookup ?? "");
  return [controlType ?? "", ...(lookup === undefined ? [] : [`lookup "${lookup}"`]), ...(required === true ? ["required"] : [])].join(", ");
}

export function lookupNames({ lookups }: Pick<ActurisBuild, "lookups">): Map<string, string> {
  return new Map(lookups.map(({ sourceId, name }) => [String(sourceId), name]));
}

export function FixedPagesView({ build, fixedPages }: { build: ActurisBuild; fixedPages: FixedPagesRecord }) {
  const titleId = useId();
  const { pages, notCopied } = fixedPages;
  const inSet = new Map(build.set.questionPages.map((page) => [page.questionPageId, page]));
  const lookups = lookupNames(build);
  return (
    <section className="export-card" aria-labelledby={titleId}>
      <h2 id={titleId} className="export-card__title">
        {SET_TEXT.fixedTitle}
      </h2>
      <p className="compare__note">{pages.length === 0 ? SET_TEXT.none : `${SET_TEXT.source(pages[0].source)} ${SET_TEXT.notCounted}`}</p>
      <ul className="build-list" aria-label="Copied pages">
        {pages.flatMap(({ pageId, triggerTests }) => {
          const page = inSet.get(pageId);
          const [test] = triggerTests;
          return page === undefined ? [] : [<PageItem key={pageId} page={page} lookups={lookups} {...(test === undefined ? {} : { note: SET_TEXT.hidden(test.to) })} />];
        })}
      </ul>
      {notCopied.pages.length > 0 && (
        <Disclosure label={`the ${plural(notCopied.pages.length, "page", "pages")} that Assist did not copy`}>
          {() => (
            <>
              <p className="compare__note">{SET_TEXT.otherPages}</p>
              <ul className="build-limits">
                {notCopied.pages.map((page) => (
                  <li key={page.pageId}>{`${page.title}: ${plural(page.questions, "question", "questions")}`}</li>
                ))}
              </ul>
            </>
          )}
        </Disclosure>
      )}
      {notCopied.premises.map((premises) => (
        <div key={premises.multiPage} className="build-open">
          <p className="compare__note">{SET_TEXT.premises(premises)}</p>
          <Disclosure label={`the ${plural(premises.columns.length, "product column", "product columns")} and ${plural(premises.charges.length, "charge", "charges")}`} of={premises.multiPage}>
            {() => (
              <ul className="build-limits">
                {premises.columns.map((column) => (
                  <li key={column.formName}>{`Column: ${column.text} (${column.formName}, ${column.controlType ?? ""})`}</li>
                ))}
                {premises.charges.map((charge) => (
                  <li key={charge.formName}>{`Charge: ${charge.name} (${charge.formName}${charge.riskGroup === null ? "" : `, ${charge.riskGroup}`})`}</li>
                ))}
              </ul>
            )}
          </Disclosure>
        </div>
      ))}
    </section>
  );
}

import { Fragment } from "react";
import type { SkippedParts } from "../../domain/build/spec-rerun";
import type { SpecReview as Review } from "../../domain/build/spec-result";
import type { RuleNote } from "../../domain/build/spec-rule-notes";
import type { SpecSection } from "../../domain/build/spec-sections";
import type { TableSetting } from "../../domain/build/spec-table";
import { Card } from "../bundle/Card";
import { useStepFold } from "../bundle/useStepFold";
import { SPEC_BUILD_TEXT } from "./spec-build-text";
import { recordText } from "./SpecSectionRow";

// "What to check": the points of the build that do not block the import. The card is one line with its counts until the person opens it,
// because each part that the build does not have is also in the list of SpecNotCovered.tsx.

export function SpecReview({ review: { tables, addedColumns, addedOptions, otherPages, emptyPages, conditions }, notes, sections, inPart, onSection }: { review: Review; notes: readonly RuleNote[]; sections: readonly SpecSection[]; inPart: readonly SkippedParts[]; onSection: (sectionId: string) => void }) {
  const titleOf = (sectionId: string) => sections.find((section) => section.id === sectionId)?.title ?? sectionId;
  const conditionLists = [
    { label: SPEC_BUILD_TEXT.conditions, lead: SPEC_BUILD_TEXT.conditionsLead, records: conditions.filter(({ state }) => state === "built") },
    { label: SPEC_BUILD_TEXT.openConditions, lead: SPEC_BUILD_TEXT.openConditionsLead, records: conditions.filter((record) => record.state === "not-built" && record.hasTarget) },
    { label: SPEC_BUILD_TEXT.lostConditions, lead: SPEC_BUILD_TEXT.lostConditionsLead, records: conditions.filter((record) => record.state === "not-built" && !record.hasTarget) },
  ];
  const count = tables.length + addedColumns.length + addedOptions.length + otherPages.length + emptyPages.length + conditions.length + notes.length + inPart.length;
  const notBuilt = inPart.length + conditions.filter(({ state }) => state === "not-built").length;
  const { fold } = useStepFold({ startsFolded: true, line: SPEC_BUILD_TEXT.reviewLine(count), warning: notBuilt === 0 ? undefined : SPEC_BUILD_TEXT.reviewOpen(notBuilt) });
  return (
    <Card title={SPEC_BUILD_TEXT.review} fold={fold}>
      {count === 0 && <p className="compare__note">{SPEC_BUILD_TEXT.nothingToCheck}</p>}
      {inPart.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.inPart}</h3>
          <p className="compare__note">{SPEC_BUILD_TEXT.inPartLead}</p>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.inPart}>
            {inPart.map(({ sectionId, count }) => (
              <li key={sectionId}>
                {SPEC_BUILD_TEXT.inPartItem(titleOf(sectionId), count)}
                <button type="button" className="small-button" onClick={() => onSection(sectionId)}>
                  {SPEC_BUILD_TEXT.toSection(titleOf(sectionId))}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {tables.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.tables}</h3>
          <p className="compare__note">{SPEC_BUILD_TEXT.tablesLead}</p>
          <div className="export-table">
            <table aria-label={SPEC_BUILD_TEXT.tables}>
              <thead>
                <tr>
                  {["Table", "Section", "Key question", "Link text", "Row limit"].map((text) => (
                    <th key={text} scope="col">
                      {text}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tables.map((table) => (
                  <tr key={table.formName}>
                    <th scope="row">{table.formName}</th>
                    <td>{titleOf(table.sectionId)}</td>
                    <SettingCell setting={table.keyQuestion} />
                    <SettingCell setting={table.linkText} />
                    <SettingCell setting={table.rowLimit} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {conditionLists.map(({ label, lead, records }) =>
        records.length === 0 ? null : (
          <Fragment key={label}>
            <h3 className="export-card__label">{label}</h3>
            <p className="compare__note">{lead}</p>
            <ul className="build-limits" aria-label={label}>
              {records.map((record) => (
                <li key={record.id}>{`${recordText(record)} From the section "${titleOf(record.sectionId)}".`}</li>
              ))}
            </ul>
          </Fragment>
        ),
      )}
      {otherPages.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.otherPages}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.otherPages}>
            {otherPages.map(({ sectionId, planned, page, isNew, names }, index) => (
              <li key={index}>{`Section "${titleOf(sectionId)}", planned for the page "${planned}": ${isNew ? `the section added the page "${page}"${names.length === 0 ? "" : ` with ${names.join(", ")}`}` : `${names.join(", ")} on the page "${page}"`}`}</li>
            ))}
          </ul>
        </>
      )}
      {addedOptions.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.addedOptions}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.addedOptions}>
            {addedOptions.map(({ sectionId, formName, options, inBase }) => (
              <li key={`${sectionId}:${formName}`}>{`${options.join(", ")}: in the question ${formName}${inBase ? " of the reference scheme" : ""}, from the section "${titleOf(sectionId)}"`}</li>
            ))}
          </ul>
        </>
      )}
      {addedColumns.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.addedColumns}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.addedColumns}>
            {addedColumns.map(({ sectionId, table, columns, inBase }) => (
              <li key={`${sectionId}:${table}`}>{`${columns.join(", ")}: in the table ${table}${inBase ? " of the reference scheme" : ""}, from the section "${titleOf(sectionId)}"`}</li>
            ))}
          </ul>
        </>
      )}
      {emptyPages.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.emptyPages}</h3>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.emptyPages}>
            {emptyPages.map(({ pageId, title }) => (
              <li key={pageId}>{title}</li>
            ))}
          </ul>
        </>
      )}
      {notes.length > 0 && (
        <>
          <h3 className="export-card__label">{SPEC_BUILD_TEXT.ruleNotes}</h3>
          <p className="compare__note">{SPEC_BUILD_TEXT.ruleNotesLead}</p>
          <ul className="build-limits" aria-label={SPEC_BUILD_TEXT.ruleNotes}>
            {notes.map(({ ruleId, text, names }) => (
              <li key={`${ruleId} ${names.join(" ")}`}>{`${text} ${names.join(", ")}`}</li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function SettingCell({ setting: { value, from } }: { setting: TableSetting<string | number> }) {
  return (
    <td>
      {value}
      <span className="compare__note">{` (${SPEC_BUILD_TEXT[from]})`}</span>
    </td>
  );
}

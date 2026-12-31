import { Fragment, useMemo, useState } from "react";
import { shownLayout, type Block, type DocumentLayout, type Row } from "../../domain/build/documents/layout";
import { SAMPLE_ROWS, sampleAnswers, sampleTable, sampleText, type SampleAnswers } from "../../domain/build/documents/sample";
import { WORDING_NEEDED } from "../../domain/build/documents/write";
import type { QuestionSet } from "../../domain/question-set/types";

// A document of a build with made-up answers. React draws it from the data that also gives the file. A test compares their texts
// (document-preview.test.tsx).

type View = "new" | "adjustment";
const VIEWS: readonly { view: View; label: string }[] = [
  { view: "new", label: "A new policy" },
  { view: "adjustment", label: "On an adjustment" },
];
// It is not a text of the document.
const Mark = () => (
  <span data-mark="" className="document-preview__only">
    Only on an adjustment
  </span>
);

const Rows = ({ rows, answers, view, at }: { rows: readonly Row[]; answers: SampleAnswers; view: View; at?: number }) => (
  <table>
    <tbody>
      {rows
        .filter(({ onAdjustment }) => !onAdjustment || view === "adjustment")
        .map(({ label, value, onAdjustment }, index) => (
          <tr key={index}>
            <th scope="row">
              {label}
              {onAdjustment && <Mark />}
            </th>
            <td>{sampleText(value, answers, at)}</td>
          </tr>
        ))}
    </tbody>
  </table>
);

function BlockView({ block, answers, set, view }: { block: Block; answers: SampleAnswers; set: QuestionSet; view: View }) {
  switch (block.kind) {
    case "rows":
      return <Rows rows={block.rows} answers={answers} view={view} />;
    case "each":
      return Array.from({ length: SAMPLE_ROWS }, (_, at) => (
        <Fragment key={at}>
          <h6>{`${block.heading} ${at + 1}`}</h6>
          <Rows rows={block.rows} answers={answers} view={view} at={at} />
          {block.withEndorsements && <p>{answers.facts["row-endorsements"]}</p>}
        </Fragment>
      ));
    case "table": {
      const { headings, rows } = sampleTable(set, block.name, answers);
      return (
        <>
          <h6>{block.heading}</h6>
          <table>
            <thead>
              <tr>
                {headings.map((heading, index) => (
                  <th key={index} scope="col">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((cells, row) => (
                <tr key={row}>
                  {cells.map((cell, index) => (
                    <td key={index}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      );
    }
    case "case":
      return <p>{answers.facts[block.item]}</p>;
    case "text":
      if (block.onAdjustment && view === "new") return null;
      return block.needsWording ? (
        <p>
          <strong>{`${WORDING_NEEDED}: ${block.text}`}</strong>
        </p>
      ) : (
        <p>
          {block.text}
          {block.onAdjustment && <Mark />}
        </p>
      );
  }
}

export function DocumentPreview({ layout, set }: { layout: DocumentLayout; set: QuestionSet }) {
  const [view, setView] = useState<View>("new");
  const answers = useMemo(() => sampleAnswers(set), [set]);
  const { title, sections } = shownLayout(layout);
  return (
    <div className="document-preview">
      <p className="document-preview__mark">Made-up answers, with two properties.</p>
      <div role="group" aria-label="View of the preview" className="document-preview__views">
        {VIEWS.map((one) => (
          <button key={one.view} type="button" className="small-button" aria-pressed={view === one.view} onClick={() => setView(one.view)}>
            {one.label}
          </button>
        ))}
      </div>
      <div className="document-preview__page">
        <h4>{title}</h4>
        {sections.map(({ heading, blocks }, index) => (
          <Fragment key={index}>
            <h5>{heading}</h5>
            {blocks.map((block, at) => (
              <BlockView key={at} block={block} answers={answers} set={set} view={view} />
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

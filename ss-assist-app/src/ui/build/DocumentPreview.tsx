import { Fragment, useMemo } from "react";
import { shownLayout, type Block, type DocumentLayout, type Row } from "../../domain/build/documents/layout";
import { SAMPLE_ROWS, sampleAnswers, sampleTable, sampleText, type SampleAnswers } from "../../domain/build/documents/sample";
import { WORDING_NEEDED } from "../../domain/build/documents/write";
import type { QuestionSet } from "../../domain/question-set/types";

// A document of a build with made-up answers. React draws it from the data that also gives the file. A test compares their texts
// (document-preview.test.tsx).

const Rows = ({ rows, answers, at }: { rows: readonly Row[]; answers: SampleAnswers; at?: number }) => (
  <table>
    <tbody>
      {rows
        .filter(({ onAdjustment }) => !onAdjustment)
        .map(({ label, value }, index) => (
          <tr key={index}>
            <th scope="row">{label}</th>
            <td>{sampleText(value, answers, at)}</td>
          </tr>
        ))}
    </tbody>
  </table>
);

function BlockView({ block, answers, set }: { block: Block; answers: SampleAnswers; set: QuestionSet }) {
  switch (block.kind) {
    case "rows":
      return <Rows rows={block.rows} answers={answers} />;
    case "each":
      return Array.from({ length: SAMPLE_ROWS }, (_, at) => (
        <Fragment key={at}>
          <h6>{`${block.heading} ${at + 1}`}</h6>
          <Rows rows={block.rows} answers={answers} at={at} />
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
      if (block.onAdjustment) return null;
      return block.needsWording ? (
        <p>
          <strong>{`${WORDING_NEEDED}: ${block.text}`}</strong>
        </p>
      ) : (
        <p>{block.text}</p>
      );
  }
}

export function DocumentPreview({ layout, set }: { layout: DocumentLayout; set: QuestionSet }) {
  const answers = useMemo(() => sampleAnswers(set), [set]);
  const { title, sections } = shownLayout(layout);
  return (
    <div className="document-preview">
      <p className="document-preview__mark">Made-up answers. The preview shows a new policy with two properties.</p>
      <div className="document-preview__page">
        <h4>{title}</h4>
        {sections.map(({ heading, blocks }, index) => (
          <Fragment key={index}>
            <h5>{heading}</h5>
            {blocks.map((block, at) => (
              <BlockView key={at} block={block} answers={answers} set={set} />
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

import { propertyOwners } from "../property-owners-spec";
import { perfectBuild } from "../property-owners-build";
import { DocumentsReview } from "../../src/ui/build/DocumentsReview";
import { useDocumentsReview } from "../../src/jobs/build/useDocumentsReview";
import type { BoardState } from "./board";
import { press } from "./steps";

// The review of the documents of a build. No artboard shows it. In the app it stands in the build, before the hand over (RulesOpen in
// rules.ts). The specification and the build are synthetic (eval/e4).

const set = perfectBuild();
for (const { formName, columns } of set.questionPages.flatMap(({ questions }) => questions)) for (const column of columns) column.key = formName === "Prop" && column.formName === "FP1";
const { sections } = propertyOwners();

function View() {
  return (
    <div style={{ boxSizing: "border-box", width: "100%", maxWidth: 720, margin: "0 auto", padding: 16 }}>
      <DocumentsReview review={useDocumentsReview({ set, sections })} />
    </div>
  );
}

const BOARD = { environment: "dev", like: "A04", at: "2026-12-31T10:00:00Z", answers: {}, view: () => <View /> } as const;

async function decide() {
  await press("Choose a question: Material disclosures");
  await press("Write the text: claims notification");
  await press("Leave out: cancellation wording");
}

async function open() {
  await press("Open the preview of Policy Schedule");
  await press("Open the parts of Policy Schedule");
}

export const DOCUMENT_BOARDS: Readonly<Record<string, BoardState>> = {
  Documents: { ...BOARD, steps: [] },
  DocumentsDecided: { ...BOARD, steps: [decide] },
  DocumentsOpen: { ...BOARD, steps: [decide, open] },
};

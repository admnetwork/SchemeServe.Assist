import "../dialog";
import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { e3ProposalPdf } from "../pdf-fixture";
import type { BoardState } from "./board";
import { EXPORT_BOARDS } from "./export";
import { press, proposal, tick, type } from "./steps";
import { SUBMISSION_BOARDS } from "./submission";

// The file viewer with a file of each kind, in light and in dark (slice 19 Task 26). No artboard has it, so the artboard of the
// drop is beside each picture. All words are made up.

const MARKDOWN = `# Made-up presentation

Larchmont Lettings Ltd asks for cover from **1 December 2026**. The broker is \`Fenwick & Lowe\`.

## Buildings

| Building | Sum insured | Built | Alarm |
| --- | --- | --- | --- |
| Made-up House | £2,650,000 | 1990 | Monitored |
| Made-up Lodge | £410,000 | 1974 | Bells only |

1. The roof is slate.
2. The walls are brick.
   - One wall is timber.

> The broker asks for an answer this week.

\`\`\`
Flats: 14
Lifts: 2
\`\`\`

---

<b>This HTML</b> shows as text, and so does ![an image](https://example.invalid/a.png).
`;

const CSV = [
  "Postcode,Flood area,Rate,Note",
  "ZZ1 1ZZ,Low,0.12,",
  '"ZZ2 2ZZ",Medium,0.25,"Two words, and a comma"',
  "ZZ3 3ZZ,High,0.61",
  'ZZ4 4ZZ,High,0.66,"First line\nSecond line"',
  ...Array.from({ length: 30 }, (_, row) => `ZZ${row + 5} 1ZZ,Low,0.${10 + row},Made-up note ${row + 1}`),
].join("\n");

const viewer = () => within(screen.getByRole("dialog"));

const drop = (name: string, content: BlobPart, mime: string) => async () => {
  fireEvent.change(proposal().getByLabelText("Submission file"), { target: { files: [new File([content], name, { type: mime })] } });
  await press(`View ${name}`);
  await screen.findByRole("dialog", { name });
};

// The canvas has a size only after the draw.
async function pageDrawn() {
  await waitFor(() => {
    const page = viewer().getByRole<HTMLCanvasElement>("img", { name: "Page 1 of 1" });
    if (page.getAttribute("aria-busy") !== "false") throw new Error("The page is not drawn.");
  });
}

async function editCsv() {
  await tick("Lookups", proposal());
  fireEvent.change(proposal().getByLabelText("Rating CSV files (optional)"), { target: { files: [new File([CSV], "flood-areas.csv", { type: "text/csv" })] } });
  await press("View", proposal());
  await screen.findByRole("dialog", { name: "flood-areas.csv" });
  await type("Row 1, column 3", "0.15", viewer());
}

async function viewManifest() {
  await press("View", proposal());
  await screen.findByRole("dialog", { name: "manifest.json" });
}

const { answers, environment, at, steps } = SUBMISSION_BOARDS.S02!;
const [openDrop] = steps;
const submission = { environment, answers, at };
const { E03, E01 } = EXPORT_BOARDS;

const VIEWS: Record<string, BoardState> = {
  ViewMarkdown: { ...submission, steps: [openDrop!, drop("made-up-presentation.md", MARKDOWN, "text/markdown")] },
  // jsdom draws no page.
  ViewPdf: { ...submission, isLargeRun: true, steps: [openDrop!, drop("made-up-proposal.pdf", e3ProposalPdf(), "application/pdf"), pageDrawn] },
  ViewCsv: { ...E01!, steps: [...E01!.steps, editCsv] },
  ViewJson: { ...E03!, steps: [...E03!.steps, viewManifest] },
};

export const VIEWER_BOARDS: Record<string, BoardState> = Object.fromEntries(
  Object.entries(VIEWS).flatMap(([id, board]) => [
    [id, { ...board, like: "S01" }],
    [`${id}Dark`, { ...board, like: "S01", theme: "dark" as const }],
  ]),
);

import "../dialog";
import { fireEvent, screen, waitFor, within } from "@testing-library/dom";
import { e3ProposalPdf } from "../pdf-fixture";
import type { BoardState } from "./board";
import { json } from "../fake-fetch";
import { EXPORT_BOARDS } from "./export";
import { SCHEME_ID } from "./scheme";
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

// A document template of SchemeServe, with an image and a style that the page view leaves out (Task 27).
const TEMPLATE = `<!DOCTYPE html>
<html>
<head><style>h1 { color: navy }</style></head>
<body>
<img src="https://example.invalid/logo.png" alt="Made-up logo">
<h1 align="center">Policy schedule</h1>
<p>Policyholder: <b>[[Client.Name]]</b><br>Period: [[Policy.StartDate]] to [[Policy.EndDate]]</p>
<h2>Cover</h2>
<table border="1" cellpadding="6" width="100%">
<tr bgcolor="#dde6f0"><th align="left">Section</th><th align="right">Sum insured</th></tr>
<tr><td>Buildings</td><td align="right">[[Buildings.SumInsured]]</td></tr>
<tr><td>Contents</td><td align="right">[[Contents.SumInsured]]</td></tr>
</table>
<h2>Conditions</h2>
<ol><li>The roof must stay in good repair.</li><li>The alarm must be on when nobody is at the site.</li></ol>
<p>Ask <a href="https://example.invalid/">Harbourline Underwriting</a> for help.</p>
</body>
</html>
`;
const TEMPLATE_PATH = "/archive/4471/documenttemplate_id_501_1.qsd";

async function listTemplates() {
  await tick("Templates", proposal());
  await press("Read", proposal());
  await press(/^2 templates/, proposal());
}

async function viewTemplate() {
  await press("View Made-up schedule", proposal());
  await screen.findByRole("dialog", { name: "Made-up schedule.qsd" });
}

async function editTemplate() {
  fireEvent.click(viewer().getByRole("tab", { name: "Source" }));
  await type("Source text", TEMPLATE.replace("Policy schedule", "Schedule of cover"), viewer());
}

const { answers, environment, at, steps } = SUBMISSION_BOARDS.S02!;
const [openDrop] = steps;
const submission = { environment, answers, at };
const { E03, E01 } = EXPORT_BOARDS;

const record = (documentTemplateId: number, name: string) => ({ documentTemplateId, name, insurerId: 0, schemeId: SCHEME_ID, type: "QSD", fileExtension: "qsd", history: 1 });
const TEMPLATES = [record(501, "Made-up schedule"), record(502, "Made-up certificate of employers liability, with a long name")];
const link = `https://schemeservelive.blob.core.windows.net${TEMPLATE_PATH}?sig=made-up`;
const templates: BoardState = {
  ...E01!,
  answers: {
    ...E01!.answers,
    "GET /documenttemplates/": () => json(200, { skip: 0, size: 100, sortBy: null, sortDirection: "ASC", totalItemCount: 2, items: TEMPLATES }),
    ...Object.fromEntries(TEMPLATES.map((one) => [`GET /documenttemplates/${one.documentTemplateId}`, () => json(200, { ...one, fileUrl: link })])),
    [`GET ${TEMPLATE_PATH}`]: () => new Response(TEMPLATE),
  },
  steps: [...E01!.steps, listTemplates],
};

const VIEWS: Record<string, BoardState> = {
  TemplateList: templates,
  ViewTemplate: { ...templates, steps: [...templates.steps, viewTemplate] },
  ViewTemplateSource: { ...templates, steps: [...templates.steps, viewTemplate, editTemplate] },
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

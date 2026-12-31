import { fireEvent, screen } from "@testing-library/dom";
import { json, type FetchHandler } from "../fake-fetch";
import type { BoardState } from "./board";
import { ACT, inLooks, never, openShops, settle, shopsAnswers } from "./shops";
import { press, proposal, tick, type } from "./steps";

// The panel "Sanitise data", and the clean copy of a submission (slice 19 Task 21). Each name, address, and number is made up.

const TEXT = [
  "Made-up presentation for a shop",
  "Proposer: Quillet Exampleton",
  "Date of birth: 14 March 1971",
  "Address: 12 Synthetic Lane, Testville, ZZ1 1ZZ",
  "Email: quillet@exampleton.invalid",
  "Broker: Quibble Broking",
  "The shop sells flowers. The roof is thatch.",
  "Mr Exampleton had one claim in 2024, for £1,200.",
].join("\n");
const ITEMS = [
  { kind: "Person", quote: "Quillet Exampleton" },
  { kind: "Company", quote: "Quibble Broking" },
  { kind: "Address", quote: "12 Synthetic Lane, Testville" },
];

const found = (items: readonly object[]) => json(200, { items, model: "synthetic", durationMs: 5, issues: [] });
// Two parts of a long text. The search of the last one fails.
const LONG = `${TEXT}\n${Array.from({ length: 700 }, (_, index) => `Line ${index + 1} of the made-up schedule: one made-up building, brick walls, slate roof.`).join("\n")}\nThe last line of the schedule.`;
const lastFails: FetchHandler = (_url, init) => ((JSON.parse(String(init.body)) as { text: string }).text.includes("The last line") ? json(503, { error: "unavailable" }) : found(ITEMS));

const answers = { [ACT]: () => found(ITEMS) };
const working = { [ACT]: never };
const fails = { [ACT]: lastFails };

const open = async () => {
  await press("Sanitise data");
  await proposal().findByRole("heading", { name: "Sanitise data" });
};
const paste = (text: string) => async () => {
  await type("Text of the document", text, proposal());
  await press("Use this text", proposal());
  await proposal().findByRole("button", { name: "Remove the document" });
};
const send = async () => {
  // The panel ignores a press in the first 600 ms after its buttons change.
  await settle(800);
  await press("Send the original text and find", proposal());
};
const list = async () => {
  await proposal().findByRole("heading", { name: "Clean copy" });
  await settle();
};
const PASTED = paste(TEXT);
const PASTED_LONG = paste(LONG);

async function decide() {
  // Each place where the check found original text stays as it is.
  for (let button = proposal().queryAllByRole("button", { name: /^Replace .+ in line \d+$/ })[0]; button; button = proposal().queryAllByRole("button", { name: /^Replace .+ in line \d+$/ })[0]) {
    fireEvent.click(button);
    await settle(50);
  }
}
const sign = () => tick(/^I read the whole copy/, proposal());
async function remove() {
  await settle(800);
  await press("Remove the document", proposal());
  await screen.findByRole("alertdialog").catch(() => undefined);
  await settle();
}

// The clean copy in the panel of the submission, with "Hide personal data".
const submissionAnswers = {
  ...shopsAnswers(),
  [ACT]: () => found(ITEMS),
  "GET /quote/schemes/40001:initialise": () => json(200, { requestId: "0b7c2f4e-1a2d-4c3b-9e8f-5a6b7c8d9e01", schemeId: 40001, questionSetId: 9, answers: [], quoteType: "First Premium", quoteStage: "Quote" }),
};
async function dropHidden() {
  await press("Hide personal data");
  await press("Add a submission");
  fireEvent.change(await proposal().findByLabelText("Submission file"), { target: { files: [new File([TEXT], "made-up-submission.md", { type: "text/markdown" })] } });
  await proposal().findByRole("button", { name: "Send the original text and find" });
}

export const PERSONAL_BOARDS: Record<string, BoardState> = {
  ...inLooks("PersonalEmpty", { answers, steps: [open] }, { narrow: true }),
  ...inLooks("PersonalText", { answers, steps: [open, PASTED] }),
  ...inLooks("PersonalSearch", { answers: working, steps: [open, PASTED, send] }),
  ...inLooks("PersonalList", { answers, steps: [open, PASTED, send, list] }, { dark: true, narrow: true }),
  ...inLooks("PersonalSigned", { answers, steps: [open, PASTED, send, list, decide, sign] }),
  ...inLooks("PersonalRemove", { answers, steps: [open, PASTED, send, list, remove] }),
  ...inLooks("PersonalFailed", { answers: fails, steps: [open, PASTED_LONG, send, list] }),
  ...inLooks("PersonalSubmission", { answers: submissionAnswers, steps: [openShops, dropHidden] }),
  ...inLooks("PersonalSubmissionList", { answers: submissionAnswers, steps: [openShops, dropHidden, send, list] }),
};

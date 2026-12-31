import { screen, waitFor, within } from "@testing-library/dom";
import type { Note, NoteItem } from "../../src/domain/notes/note";
import { callOf, done, say } from "../chat-page";
import { validSet } from "../chat-reads";
import { json } from "../fake-fetch";
import { threeNotes } from "../three-insurers";
import type { BoardState } from "./board";
import { chatOf, inLooks, NOTES_ID, openShops, settle, shopsAnswers } from "./shops";
import { press, type } from "./steps";

// The notes of a scheme (slice 19 Task 21): the marks, the editor, and the decision about notes that cannot move. Synthetic data only.

const TEXT = "The insurer refers each retail shop with stock over £50,000.\nIt asked for this in the review of 2025.";
const note = (item: NoteItem, text: string): Note => ({ item, name: item.id, text, author: "Mirela Quillfeather", savedAt: "2026-12-24T10:15Z" });
const NOTES = [note({ kind: "scheme", id: "40001" }, TEXT), ...threeNotes().filter(({ item }) => item.kind !== "scheme")];
const TWO = [note({ kind: "question", id: "ShopName" }, "The insurer needs the name for the schedule."), note({ kind: "question", id: "StoreName" }, "The old name of the question on the store.")];

const set = validSet() as object;
const fresh = () => shopsAnswers({ set, notes: NOTES });
const answers = fresh();
const none = shopsAnswers({ set, notes: [] });
const noRead = { ...answers, "GET /datalookups/": () => json(403, {}) };
// SchemeServe does not keep the last row of the write, so the read-back differs.
const differs = shopsAnswers({
  set,
  notes: NOTES,
  onWrite: (apply, lookups) => {
    const sent = apply();
    lookups[0]?.rows.pop();
    return sent;
  },
});
const refuses = shopsAnswers({ set, notes: NOTES, onWrite: () => json(400, { message: "Made-up refusal" }) });
// Another person saved the note after this person opened it.
function changing() {
  const [mine, theirs] = [fresh(), shopsAnswers({ set, notes: [note(NOTES[0]!.item, "The insurer changed the limit to £75,000."), ...NOTES.slice(1)] })];
  let reads = 0;
  const path = `GET /datalookups/${NOTES_ID}`;
  return { ...mine, [path]: (url: string, init: RequestInit) => ((reads += 1) === 1 ? mine : theirs)[path]!(url, init) };
}
const decides = {
  ...shopsAnswers({ set, notes: TWO }),
  "POST /apps/assist/api/chat": chatOf([done(callOf("c1", "propose_scheme_change"))], [say("The proposal is open. You must decide about the notes first."), done()]),
};

const editor = () => within(screen.getByRole("region", { name: /^Note on / }));
const open = async () => {
  await press("Use real data");
  await openShops();
  await screen.findByRole("button", { name: /^(Add a note to|Open the note on) the scheme$/ });
};
const openFailed = async () => {
  await press("Use real data");
  await openShops();
  await screen.findByRole("button", { name: "Try again, load the notes" });
};
const openEditor = async () => {
  await press(/^(Add a note to|Open the note on) the scheme$/);
  await screen.findByRole("region", { name: /^Note on / });
};
const write = async () => {
  await type("Text of the note on the scheme", `${TEXT}\nAsk the insurer again in 2027.`, editor());
  await settle();
};
const close = async () => {
  await press("Close the note");
  await screen.findByRole("alertdialog");
};
const save = (end: RegExp) => async () => {
  await press(/^Confirm 1 change on/, editor());
  await editor().findByText(end);
  await settle();
};
const gone = async () => {
  for (const part of document.querySelectorAll<HTMLDetailsElement>(".scheme-notes__gone")) part.open = true;
};
const decide = async () => {
  await press("Use real data");
  await openShops();
  await type("Message to Assist", "ShopName - Shop => Store");
  await press("Send");
  await screen.findByRole("group", { name: "Notes that need your decision" });
  await waitFor(() => {
    if (screen.queryByRole("button", { name: "Stop" })) throw new Error("The reply is not complete.");
  });
};

export const NOTES_BOARDS: Record<string, BoardState> = {
  ...inLooks("NotesList", { answers, steps: [open, gone] }, { dark: true }),
  ...inLooks("NotesNotRead", { answers: noRead, steps: [openFailed] }),
  ...inLooks("NoteNew", { answers: none, steps: [open, openEditor] }),
  ...inLooks("NoteEdited", { answers, steps: [open, openEditor, write] }, { dark: true, narrow: true }),
  ...inLooks("NoteLeave", { answers, steps: [open, openEditor, write, close] }, { dark: true }),
  ...inLooks("NoteSaved", { answers: fresh(), steps: [open, openEditor, write, save(/^SchemeServe saved the note/)] }, { dark: true }),
  ...inLooks("NoteRefused", { answers: refuses, steps: [open, openEditor, write, save(/^SchemeServe refused the save/)] }, { dark: true }),
  ...inLooks("NoteConflict", { answers: changing(), steps: [open, openEditor, write, save(/^The note changed after you opened it/)] }, { dark: true }),
  ...inLooks("NoteDiffers", { answers: differs, steps: [open, openEditor, write, save(/^SchemeServe does not have the same notes/)] }, { dark: true }),
  ...inLooks("NotesDecide", { answers: decides, steps: [decide] }, { dark: true }),
};

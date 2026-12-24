import type { DataChoice } from "../chat/chat-settings";

// The one place with the rule of slice 13 Task 44: with "Hide personal data", the submission panel and the chat map a
// submission from a clean copy only, and no page image goes to a model. To give the page its old button back as an exception,
// change this function.
export const needsCleanCopy = (data: DataChoice | undefined): boolean => data === "hide";

// The names of the choices in ChatSettings.tsx.
const REAL = '"Use real data"';
const HIDE = '"Hide personal data"';

// Each text says why something is off, and how to go on.
export const CLEAN_TEXT = {
  makeCopy: "Make a clean copy, then map it",
  mapAgain: "Map the clean copy again",
  use: "Map this clean copy with the model",
  lead: `You chose ${HIDE}, so the model maps a clean copy, and not the original text. Make the copy here, review it, and sign it off. Nothing goes to the mapping before that. To map the text as it is, change the choice to ${REAL} below the message box.`,
  after: "Then code puts the real values back in the answers. An answer that code cannot put back is an open decision for you.",
  dropNote: `With ${HIDE}, you first make a clean copy of the text, and the model maps that copy only. No page image goes to a model.`,
  pages: (pages: string) =>
    `Code could not read ${pages} as text. With ${HIDE}, no page image goes to a model, so the mapping has nothing from there. To go on, answer these questions by hand, or change the choice to ${REAL} and drop the file again.`,
  noText: `Code can read no page of this PDF as text, so there is no text for a clean copy. With ${HIDE}, no page image goes to a model. To go on, paste the text, answer the required questions by hand, or change the choice to ${REAL} and map the submission.`,
  // The person changed the choice.
  stopped: `You changed the use of personal data, so Assist stopped the work on this submission. The clean copy, its list, and the answers are gone. To go on, press the button below, or answer the required questions by hand.`,
  blocked: `This review came from the original text. With ${HIDE}, it sends nothing more to a model: no second try of a failed part, and no new proposal of Clef. Your decisions stay. To go on with the model, change the choice to ${REAL}, or remove the submission and make a clean copy.`,
  kept: `The choice is no longer ${HIDE}. This review came from a clean copy, and it stays because it has your decisions. Its data goes when you remove the submission.`,
  asks: "This change removes the clean copy and its review in the submission panel, with your decisions. You cannot get them back.",
  open: (count: number, left: number) =>
    `The model read a clean copy. Assist put the real values back, but it could not do so for ${count} ${count === 1 ? "answer" : "answers"}. ${count === 1 ? "It is a decision" : "Each one is a decision"} for you, with the original text beside it. ${left} of ${count} ${left === 1 ? "is" : "are"} open.`,
  allBack: "The model read a clean copy. Assist put the real values back in the answers. The quotes come from the original text.",
  madeUp: "These answers can hold a made-up value of the clean copy, so Confirm is off. Correct each one, or say that it is right.",
  isRight: "This value is right",
} as const;

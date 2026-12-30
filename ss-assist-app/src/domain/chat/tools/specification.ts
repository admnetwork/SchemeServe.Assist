import { sourceText } from "../source-text";
import { readArgs, type ChatTool } from "../tool";
import { needsScheme, onOpenScheme } from "./common";
import { shownResult, viewBlocked } from "./views";

// The tool that opens the product specification (slice 13 Task 32). It opens the panel of the button "Product specification".
// It starts no read and no download, and it gives the model no text of the document.

const NOTE =
  'The page shows the panel "Product specification". You cannot press a button of it, and you do not get the document. The person presses "Read the scheme" there, and then "Download Markdown" or "Download DOCX". The document has the facts of the scheme, the notes of the authors, and the gaps. For a document that goes to an insurer, the person chooses "One insurer" there, and you cannot make that choice. The person can also press "Send the facts and write the summary" there. That is a call of its own, and you do not see its text.';

export const openSpecification: ChatTool<Record<string, never>> = {
  name: "open_specification",
  class: "view",
  source: "scheme",
  description:
    "Open the product specification of the open scheme for the person: one document of its facts and of the notes of its authors, to read and to download as Markdown or Word. Use it when the person wants a document of the whole scheme. It gives you no text of the document. To answer a question about the scheme, use the read tools.",
  help: "Opens the product specification. You read the scheme there, then download the document.",
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: (state) => needsScheme(state) || viewBlocked(state),
  run: onOpenScheme("The view did not open.", async (_args, { environment, scheme }, { views }) =>
    shownResult(await views.openPanel("specification"), () => ({
      state: "done",
      text: sourceText({ source: "the page of Assist", environment, scheme, note: NOTE, data: {} }),
      line: "Opened the product specification",
    })),
  ),
};

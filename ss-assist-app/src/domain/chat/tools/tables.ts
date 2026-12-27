import { sourceText } from "../source-text";
import { readArgs, type ChatTool } from "../tool";
import { needsScheme, onOpenScheme } from "./common";
import { shownResult, viewBlocked } from "./views";

// The tool that opens the export tables (slice 13 Task 46). It opens the panel of the button "Export tables".
// It starts no read and no download, it picks no sheet and no insurer, and it gives the model no text of the file.

const NOTE =
  'The page shows the panel "Export tables". You cannot press a button of it, and you do not get the file. The person presses "Read the scheme" there, picks the sheets, chooses "All insurers" or "One insurer", and then presses "Download Excel file". You cannot make these choices. The file has the sheets About, Questions, Triggers, Rules, Rule parts, Endorsements, and Notes. The sheet About has the counts and the gaps.';

export const openExportTables: ChatTool<Record<string, never>> = {
  name: "open_export_tables",
  class: "view",
  source: "scheme",
  description:
    "Open the export tables of the open scheme for the person: one Excel file with a sheet for the questions, the triggers, the rules, the parts of the rules, the endorsements, and the notes. Use it when the person wants to filter or sort the scheme in Excel, or asks for a spreadsheet of it. It gives you no text of the file. For a document to read, use open_specification. To answer a question about the scheme, use the read tools.",
  help: "Opens the export tables. You read the scheme there, pick the sheets, then download the Excel file.",
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: (state) => needsScheme(state) || viewBlocked(state),
  run: onOpenScheme("The view did not open.", async (_args, { environment, scheme }, { views }) =>
    shownResult(await views.openPanel("tables"), () => ({
      state: "done",
      text: sourceText({ source: "the page of Assist", environment, scheme, note: NOTE, data: {} }),
      line: "Opened the export tables",
    })),
  ),
};

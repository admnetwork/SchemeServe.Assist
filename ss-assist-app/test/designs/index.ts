import type { BoardState } from "./board";
import { BUILD_BOARDS } from "./build";
import { CASE_BOARDS } from "./cases";
import { DOCUMENT_BOARDS } from "./documents";
import { EDIT_BOARDS } from "./edit";
import { EXPORT_BOARDS } from "./export";
import { FIND_BOARDS } from "./find";
import { FRAME_BOARDS } from "./frame";
import { IMPORT_BOARDS } from "./import";
import { RATING_BOARDS } from "./rating";
import { RULES_BOARDS } from "./rules";
import { SPEC_RULES_BOARDS } from "./spec-rules";
import { SUBMISSION_BOARDS } from "./submission";
import { VIEWER_BOARDS } from "./viewer";

// Each board with a V1 state, by the id of its artboard. To add a board, add its state to the file of its group.
// Synthetic data only. The names are those of the artboards.
export const BOARDS: Readonly<Record<string, BoardState>> = { ...FRAME_BOARDS, ...FIND_BOARDS, ...EXPORT_BOARDS, ...IMPORT_BOARDS, ...SUBMISSION_BOARDS, ...BUILD_BOARDS, ...RULES_BOARDS, ...CASE_BOARDS, ...EDIT_BOARDS, ...SPEC_RULES_BOARDS, ...DOCUMENT_BOARDS, ...RATING_BOARDS, ...VIEWER_BOARDS };

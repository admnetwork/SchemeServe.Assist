import type { BoardState } from "./board";
import { DOCUMENT_BOARDS } from "./documents";
import { EXPORT_BOARDS } from "./export";
import { FIND_BOARDS } from "./find";
import { FRAME_BOARDS } from "./frame";
import { IMPORT_BOARDS } from "./import";
import { RULES_BOARDS } from "./rules";
import { RATING_BOARDS } from "./rating";
import { SUBMISSION_BOARDS } from "./submission";

// Each board with a V1 state, by the id of its artboard. To add a board, add its state to the file of its group.
// Synthetic data only. The names are those of the artboards.
export const BOARDS: Readonly<Record<string, BoardState>> = { ...FRAME_BOARDS, ...FIND_BOARDS, ...EXPORT_BOARDS, ...IMPORT_BOARDS, ...RULES_BOARDS, ...SUBMISSION_BOARDS, ...DOCUMENT_BOARDS, ...RATING_BOARDS };

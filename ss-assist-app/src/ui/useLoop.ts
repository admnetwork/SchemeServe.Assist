// The hook is in src/jobs/useLoop.ts, because a job file imports nothing from src/ui. The views take it and its parts from here.
export { ACT_ROUTE } from "../domain/act-stream";
export { fieldNames, loopIssue, type FromChat, type LoopStage, type OpenSchemeRef } from "../jobs/loop";
export type { OtherProposal, SessionProposal } from "../jobs/scheme/session-proposal";
export { useLoop, type Loop, type LoopView, type Message } from "../jobs/useLoop";

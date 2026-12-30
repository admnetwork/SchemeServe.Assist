// The initial prompt of Whisper (slice 13 Task 24). It is a list of words for the spelling, not an instruction.
// Whisper keeps only the last 223 tokens of a prompt: half of its 448 text positions, less one. Source, read on 2026-12-24:
// https://github.com/SYSTRAN/faster-whisper/blob/master/faster_whisper/transcribe.py (get_prompt).
// So the names of the scheme come last. The limits of the request keep the whole prompt under 223 tokens, so the terms stay too.

const TERMS = "Insurance terms: underwriter, proposer, endorsement, excess, indemnity, sum insured, bordereau, inception, mid-term adjustment, reinstatement, declinature, subsidence.";

export function transcribePrompt(names: readonly string[]): string {
  return names.length === 0 ? TERMS : `${TERMS} Names: ${names.join(", ")}.`;
}

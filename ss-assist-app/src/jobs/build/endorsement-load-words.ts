import type { Coverage } from "../../domain/build/coverage";
import type { RowMark } from "../../domain/build/endorsements/load";
import { plural } from "../text";
import { WRITE_PAUSE_MS } from "../write-pause";

// The words of an endorsement load (slice 11 Tasks 3 and 4).

export const ENDORSEMENT_LOAD_TEXT = {
  lead: "Drop an endorsement file. Assist reads the file, the endorsement library, and the insurers of this scheme, then shows each section of the file.",
  noWrite: "This view writes nothing.",
  dropTitle: "Drop an endorsement file here",
  dropSmall: "A Markdown file in the format of Export endorsements. The file stays in this page only.",
  choose: "Choose a file",
  reading: (name: string) => `Assist is reading ${name}, the endorsement library, and the insurers of the scheme.`,
  tooLarge: "The file is larger than 5 MB. Assist did not read it.",
  fileUnreadable: "Assist could not read the file.",
  libraryUnreadable: "Assist could not read the endorsement library of the scheme.",
  libraryIncomplete: "Assist could not read the whole endorsement library of the scheme. SchemeServe gave fewer endorsements than it counted.",
  insurersUnreadable: "Assist could not read the insurers of the scheme.",
  insurersIncomplete: "Assist could not read the insurers of the scheme. SchemeServe sent the list in parts that do not agree.",
  unexpected: "Assist stopped because of an unexpected error. Assist read nothing.",
  noStorage: "Kept in this page only.",
  marks: {
    new: "New",
    exists: "Exists on the scheme",
    "left-out": "Left out",
    duplicate: "Duplicate in the file",
    "unknown-insurer": "Unknown insurer",
    unreadable: "Unreadable section",
    invalid: "Edit not valid",
  } satisfies Record<RowMark, string>,
  edited: "Edited",
  coverage: (coverage: Coverage) =>
    `${plural(coverage.total, "section", "sections")}: ${coverage.counts.built} to create, ${coverage.counts["not-built"]} not built, ${coverage.counts.failed} failed.`,
  blocked: (failed: number) => `${plural(failed, "row failed", "rows failed")}. Fix each failed row or leave it out. Until then, the load cannot go on.`,
  ready: (count: number) => `${plural(count, "endorsement is", "endorsements are")} ready to create.`,
  nothing: "The file has no endorsement to create.",
  noInsurer: "Choose an insurer",
  confirm: (count: number, environment: string) => `Confirm: create ${plural(count, "endorsement", "endorsements")} on ${environment}`,
  writes: (environment: string) =>
    `Confirm reads the endorsement library again, then creates each endorsement on ${environment} in this order. Each create waits ${plural(WRITE_PAUSE_MS / 1000, "second", "seconds")} after the one before. A failure stops the load. Assist never sends a create again by itself. Then Assist reads the library back.`,
  confirmOff: "Confirm is off until no row fails and at least one endorsement is ready to create.",
  running: (done: number | undefined, total: number | undefined) =>
    done === undefined || total === undefined ? "Assist is starting the load." : `Assist created ${done} of ${total} endorsements.`,
  created: (identifier: string, id: number) => `${identifier}: created, id ${id}.`,
  foundAfter: (identifier: string, id: number) => `${identifier}: found on the scheme after a create with no answer, id ${id}.`,
  failed: (identifier: string | undefined, reason: string) => (identifier ? `${identifier}: ${reason}` : reason),
  notSent: "Not sent",
  again: "To load the rest, load the file again. Each endorsement that this run created then shows as exists.",
  same: "Same",
  different: "Different",
  notFound: (identifier: string, id: number) => `The read-back has no endorsement ${identifier} with id ${id}.`,
} as const;

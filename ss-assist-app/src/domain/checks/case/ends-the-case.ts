import type { TargetStatus } from "../../case/statuses";
import { passed } from "../types";
import { shows, type StatusCheck } from "./types";

const ENDS: ReadonlySet<TargetStatus> = new Set<TargetStatus>(["Cancelled", "Lapsed", "NTU", "Declined"]);

export const endsTheCase: StatusCheck = {
  id: "ends-the-case",
  title: "A status that ends the case",
  source: "Assumption. Nic decided on 2026-11-26 to warn on these.",
  run: (input) => (ENDS.has(input.target) ? shows(input, "This status ends the case. Assist cannot undo it.") : passed()),
};

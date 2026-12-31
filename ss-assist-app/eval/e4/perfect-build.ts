import type { SectionReason } from "./score-key";

// The correct build of specification.txt. The tests of src/ use it too, so it is in test/.
export { perfectBuild, rule, show } from "../../test/property-owners-build";

// A right build has no reason to give.
export const PERFECT_REASONS: SectionReason[] = [
  { title: "5.1 Proposer and Broker Details", state: "built" },
  { title: "5.3 Property Schedule", state: "built" },
];

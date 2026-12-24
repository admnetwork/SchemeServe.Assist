import { buildNameIndex, formNames } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { ALL_CHECKS, checksForVersion, runChecks } from "./run-checks";
import type { Check, CheckResult, CheckVersion } from "./types";

// The checks of a question set as SchemeServe gave it. The open of a scheme and the chat tool read_checks use it.
export type OpenSetChecks = {
  results: CheckResult[];
  // The note about the checks that do not apply to this version, or null.
  note: string | null;
  // False when Core gave no risk groups. See riskGroupsReadOf.
  riskGroupsRead: boolean;
};

// Core gives the risk groups only when user.IsMasterUser and the user's MasterAccountId is the scheme's.
// Every other user gets an empty list. SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:144-153.
// IsMasterUser is false for a user in a sub-account, also a sub-account of the owner.
// SchemeServe.BaseApi/Models/LoggedInUser.cs:322. The session cannot tell these users apart.
// Core refuses a save with no risk group named Main (SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350).
// So an empty list never means "no risk groups". A set from before that check is also shown as "not read".
// An empty list is therefore always "not read", whatever the account.
function riskGroupsReadOf(set: QuestionSet): boolean {
  return set.riskGroups.length > 0;
}

// For the published version Assist did not read the saved set, so savedNames is null.
// formNames needs the last saved set as its input. See formNames in question-set/names.ts.
export function openSetChecks(set: QuestionSet, version: CheckVersion, checks: readonly Check[] = ALL_CHECKS): OpenSetChecks {
  const riskGroupsRead = riskGroupsReadOf(set);
  // Build the name index once. Each check reads the same index.
  const input = { set, nameIndex: buildNameIndex(set), version, savedNames: version === "saved" ? formNames(set) : null, riskGroupsRead };
  // The published version leaves out the checks that need the saved names. The note says so.
  const chosen = checksForVersion(version, checks);
  return { results: runChecks(input, chosen.checks), note: chosen.note, riskGroupsRead };
}

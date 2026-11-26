import { RISK_GROUPS_HIDDEN, SAVE_FAILS } from "../plain-words";
import { failed, notEvaluated, passed, type Check } from "../types";

// Core refuses a save when no risk group has the name "Main".
export const mainRiskGroup: Check = {
  id: "main-risk-group",
  level: "fail",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350",
  title: "The scheme has a risk group named Main",
  run: ({ set, riskGroupsRead }) =>
    !riskGroupsRead
      ? notEvaluated(RISK_GROUPS_HIDDEN)
      : set.riskGroups.some((g) => g.name === "Main")
        ? passed()
        : failed([{ target: "riskGroups", message: `No risk group has the name "Main". ${SAVE_FAILS}` }]),
};

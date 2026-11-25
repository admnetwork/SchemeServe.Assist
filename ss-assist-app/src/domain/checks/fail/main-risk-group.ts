import { failed, notEvaluated, passed, type Check } from "../types";

// Core refuses a save when no risk group has the name "Main".
export const mainRiskGroup: Check = {
  id: "main-risk-group",
  level: "fail",
  source: "SchemeServe.QuestionSetsApi/BLL/QuestionSetsService.cs:346-350",
  title: "A risk group named Main exists",
  run: ({ set, riskGroupsRead }) =>
    !riskGroupsRead
      ? notEvaluated("The risk groups were not read.")
      : set.riskGroups.some((g) => g.name === "Main")
        ? passed()
        : failed([{ target: "riskGroups", message: 'No risk group has the name "Main".' }]),
};

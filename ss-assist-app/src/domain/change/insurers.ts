// The insurers of a scheme and the risk group records, for the main risk group insurer. Plan: slice 2, Task 15.
// Source: ../SchemeServe.Core at 247c7db46.

// One insurer of the scheme: its id and its name. Field names of SchemeServe.InsurersApi/Models/InsurerListItem.cs:8
// and Insurer.cs:39. Assist keeps no other field.
export type SchemeInsurer = { insurerId: number; name: string };

// One risk group record. Field names of SchemeServe.RiskGroupsApi/Models/RiskGroup.cs:14-19 and :61.
// defaultInsurer is 0 when the group has no insurer. Publish writes it from the set (QSA/DAL/QuestionSetsData.cs:484-485).
export type RiskGroupRecord = { riskGroupId: number; schemeId: number; name: string; defaultInsurer: number };

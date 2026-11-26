// The case statuses and types as Core writes and reads them. Source: ../SchemeServe.Core at 247c7db46.
// QA is SchemeServe.QuoteApi. CA is SchemeServe.CasesApi.
// A label is the text with spaces, such as "On Cover". The enum converter reads it, and a record's status holds it.

// The 10 statuses that POST /quote/{id}:setstatus accepts, in Core's order. Any other value throws in Core
// (QA/BLL/CaseRecordCreationService.cs:2458-2471). The enum is QA/Models/CaseRecordCreation/CaseResponse.cs:53-66.
export const TARGET_STATUSES = [
  "Quotation", // QA/BLL/CaseRecordCreationService.cs:2460, CaseResponse.cs:56
  "Cancelled", // QA/BLL/CaseRecordCreationService.cs:2461, CaseResponse.cs:57
  "Declined", // QA/BLL/CaseRecordCreationService.cs:2462, CaseResponse.cs:58
  "Draft", // QA/BLL/CaseRecordCreationService.cs:2463, CaseResponse.cs:59
  "Lapsed", // QA/BLL/CaseRecordCreationService.cs:2464, CaseResponse.cs:60
  "More Info", // QA/BLL/CaseRecordCreationService.cs:2465, display name at CaseResponse.cs:61
  "NTU", // QA/BLL/CaseRecordCreationService.cs:2466, CaseResponse.cs:62
  "On Cover", // QA/BLL/CaseRecordCreationService.cs:2467, display name at CaseResponse.cs:63
  "Pending", // QA/BLL/CaseRecordCreationService.cs:2468, CaseResponse.cs:64
  "User Saved", // QA/BLL/CaseRecordCreationService.cs:2469, display name at CaseResponse.cs:65
] as const;

export type TargetStatus = (typeof TARGET_STATUSES)[number];

// Statuses that the read enum has and the write enum does not. Assist shows them and cannot set them.
export const READ_ONLY_STATUSES = [
  "Error", // CA/Models/CaseRecordsSearch.cs:26
  "Imminent", // CA/Models/CaseRecordsSearch.cs:27
] as const;

export type ReadOnlyStatus = (typeof READ_ONLY_STATUSES)[number];

// The case record types. Both APIs have the same enum (CA/Models/CaseRecordsSearch.cs:11-18, CaseResponse.cs:68-75).
export const CASE_TYPES = [
  "First Premium", // CA/Models/CaseRecordsSearch.cs:14-15, CaseResponse.cs:71-72
  "Adjustment", // CA/Models/CaseRecordsSearch.cs:16, CaseResponse.cs:73
  "Renewal", // CA/Models/CaseRecordsSearch.cs:17, CaseResponse.cs:74
] as const;

export type CaseType = (typeof CASE_TYPES)[number];

// The date types of the case record search, in Core's order (CA/Models/CasesSearch.cs:9-16). CaseRecordsSearch
// uses this enum for DateType (CA/Models/CaseRecordsSearch.cs:51). With no DateType, Core uses CreatedDate, the
// default of the enum (CA/Models/CasesSearch.cs:11).
export const CASE_DATE_TYPES = ["CreatedDate", "ModifiedLastDate", "InceptionDate", "RenewalDate"] as const;

export type CaseDateType = (typeof CASE_DATE_TYPES)[number];

const targetStatuses: ReadonlySet<string> = new Set(TARGET_STATUSES);
const readOnlyStatuses: ReadonlySet<string> = new Set(READ_ONLY_STATUSES);
const caseTypes: ReadonlySet<string> = new Set(CASE_TYPES);

export function isTargetStatus(text: string): text is TargetStatus {
  return targetStatuses.has(text);
}

export function isReadOnlyStatus(text: string): text is ReadOnlyStatus {
  return readOnlyStatuses.has(text);
}

export function isCaseType(text: string): text is CaseType {
  return caseTypes.has(text);
}

// The text of a status in the picker. The admin screens show Pending as "Pending / Invited", so the picker shows
// "Pending (Invited)". The request body still sends "Pending". Nic decided this on 2026-11-26.
export function statusPickerLabel(status: TargetStatus): string {
  return status === "Pending" ? "Pending (Invited)" : status;
}

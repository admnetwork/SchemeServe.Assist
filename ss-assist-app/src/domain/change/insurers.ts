// The insurers of a scheme and the risk group records, for the main risk group insurer. Plan: slice 2, Task 15.
// Source: ../SchemeServe.Core at 247c7db46.

// One insurer of the scheme: its id and its name. Field names of SchemeServe.InsurersApi/Models/InsurerListItem.cs:8
// and Insurer.cs:39. Assist keeps no other field.
export type SchemeInsurer = { insurerId: number; name: string };

// One risk group record. Field names of SchemeServe.RiskGroupsApi/Models/RiskGroup.cs:14-19 and :61.
// defaultInsurer is 0 when the group has no insurer. Publish writes it from the set (QSA/DAL/QuestionSetsData.cs:484-485).
export type RiskGroupRecord = { riskGroupId: number; schemeId: number; name: string; defaultInsurer: number };

// The insurer list of an open, as the domain sees it. "loaded" holds every insurer of the scheme. "incomplete" and
// "failed" hold none, so no change can set an insurer. The UI type InsurersRead has the same shape.
export type InsurerList = { status: "loaded"; list: readonly SchemeInsurer[] } | { status: "incomplete" } | { status: "failed" };

// The result of a match of an insurer name. "empty": the name has no text. "not-read": the list is not loaded.
// "not-found": no insurer has the name. "repeated": more than one insurer has the name, because Core does not make
// insurer names unique (SchemeServe.InsurersApi/Models/Insurer.cs:38-39 has no unique rule).
export type InsurerMatch = { ok: true; insurer: SchemeInsurer } | { ok: false; reason: "empty" | "not-read" | "not-found" | "repeated" };

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

// Find the insurer with the name in the loaded list: the whole name, with the white space at each end and the case
// ignored. The model gives a name, never an id. Code gives the id from the list.
export function resolveInsurer(name: string, insurers: InsurerList | undefined): InsurerMatch {
  const key = nameKey(name);
  if (key === "") return { ok: false, reason: "empty" };
  if (insurers === undefined || insurers.status !== "loaded") return { ok: false, reason: "not-read" };
  const found = insurers.list.filter((insurer) => nameKey(insurer.name) === key);
  if (found.length > 1) return { ok: false, reason: "repeated" };
  const [insurer] = found;
  return insurer === undefined ? { ok: false, reason: "not-found" } : { ok: true, insurer };
}

// The insurer with the id in the loaded list, or undefined. 0 is no insurer (QSA/Models/QuestionSets/RiskGroup.cs:20).
export function insurerById(id: number, insurers: InsurerList | undefined): SchemeInsurer | undefined {
  if (id === 0 || insurers === undefined || insurers.status !== "loaded") return undefined;
  return insurers.list.find((insurer) => insurer.insurerId === id);
}

// The account insurer that an add names, from the loaded account list, or undefined when the name does not resolve.
// Plan: slice 2, Task 25. The id comes from the list, never from the model.
export function addedInsurer(name: string, accountInsurers: InsurerList | undefined): SchemeInsurer | undefined {
  const match = resolveInsurer(name, accountInsurers);
  return match.ok ? match.insurer : undefined;
}

// The scheme's insurer list with the added insurer at the end. A list that is not loaded, or that holds the id already,
// stays the same. E1 uses it to check a set that follows an add in the same request.
export function withAddedInsurer(insurers: InsurerList, insurer: SchemeInsurer): InsurerList {
  if (insurers.status !== "loaded" || insurers.list.some((item) => item.insurerId === insurer.insurerId)) return insurers;
  return { status: "loaded", list: [...insurers.list, insurer] };
}

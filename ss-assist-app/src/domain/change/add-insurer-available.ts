// The switch for the add of an insurer to a scheme. The proposal of the page (jobs/scheme/scheme-edit-proposal.ts) and each text of the chat
// (can-build.ts) follow it. Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 25. Core cannot add an insurer to an existing scheme:
// PATCH /schemes/{id} always calls SchemeSettingsService.Update, which throws NotImplementedException
// (SchemesApi/BLL/SchemesService.cs:107, SchemesApi/BLL/SchemeSettingsService.cs:53-56). Nic saw the 500 on dev on
// 2026-11-26. See docs/core-issues/r12-scheme-patch-not-implemented.md. When R12 ships, part B removes this switch.
export const ADD_INSURER_AVAILABLE: boolean = false;

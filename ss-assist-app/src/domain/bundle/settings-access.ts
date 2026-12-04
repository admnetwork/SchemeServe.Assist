import { isSchemeSetting } from "./scheme-record";
import type { Manifest, SchemeSetting } from "./types";

// The role check at load, slice 10 Task 3. Spec: docs/specs/doing/slice-10-copy-gaps.md, "Role check at load".
// Core gives each new scheme setting the access group AdmSuperUsers (SchemesApi/Models/Schemes/SchemeSetting.cs:14), so
// a session outside that group cannot read the settings back. A new-scheme import of a bundle with settings then needs
// AdmSuperUsers. The load result says so before the mapping review, and the person chooses to create the scheme without
// its settings, or stops. The role claim decides the message only. The Worker access check does not change.
// An existing-scheme import and a later batch run no scheme step, so they write no setting and get no message.
// The block at import:settings-access (import-plan.ts) stays as the last guard.

// The reason code of a setting that the person left out with "Create the scheme without its settings".
export const WITHOUT_SETTINGS_CODE = "import:without-settings";

export const SETTINGS_ACCESS_TEXT = {
  load: (count: number) =>
    `This bundle holds ${count === 1 ? "1 scheme setting" : `${count} scheme settings`}. You are not signed in as an AdmSuperUser. SchemeServe gives each new scheme setting to AdmSuperUsers only, so you cannot read the settings back after the create.`,
  choose: "Create the scheme without its settings",
  stop: "Or stop here, and ask an AdmSuperUser to run the import.",
  chosen: (count: number) =>
    `The import creates the scheme without its ${count === 1 ? "setting" : `${count} settings`}. The proposal and the result list each setting as left out.`,
  leftOut: "You chose to create the scheme without its settings, because you are not an AdmSuperUser. SchemeServe gives each new setting to AdmSuperUsers only.",
} as const;

export type LeftOutSetting = { key: string; code: typeof WITHOUT_SETTINGS_CODE; reason: string };

// The settings that the scheme create can send: each passes isSchemeSetting, and the first value of a key wins.
export function keptSchemeSettings(settings: readonly SchemeSetting[]): SchemeSetting[] {
  const kept: SchemeSetting[] = [];
  for (const setting of settings) {
    if (isSchemeSetting(setting) && !kept.some(({ key }) => key === setting.key)) kept.push({ key: setting.key, value: setting.value });
  }
  return kept;
}

export type SettingsAtLoad = {
  manifest: Manifest;
  // True for an AdmSuperUsers session, from the role claim.
  settingsReadable: boolean;
  // True when the person imports into an existing scheme (slice 10 Part A). No scheme step runs.
  existing?: boolean;
  // True when the import map holds the scheme that an earlier run created. No scheme step runs.
  later?: boolean;
};

// The number of scheme settings that need the person's choice at load. 0 means no message.
export function settingsChoiceNeeded({ manifest, settingsReadable, existing = false, later = false }: SettingsAtLoad): number {
  if (settingsReadable || existing || later) return 0;
  return keptSchemeSettings(manifest.scheme.settings ?? []).length;
}

// Each setting by its key, with the reason code and the fixed reason. The value stays out.
export function leaveOutSettings(settings: readonly SchemeSetting[]): LeftOutSetting[] {
  return settings.map(({ key }) => ({ key, code: WITHOUT_SETTINGS_CODE, reason: SETTINGS_ACCESS_TEXT.leftOut }));
}

export function leftOutSettingNote(item: LeftOutSetting): string {
  return `Setting ${item.key} left out (${item.code}): ${item.reason}`;
}

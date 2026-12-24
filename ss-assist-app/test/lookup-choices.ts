import type { BuildChoices } from "../src/domain/build/choices";

// The person holds each long list as a lookup. The default is Text (Nic, 2026-12-24), so a test of a lookup chooses it.
export const ON_LOOKUPS: BuildChoices = { groups: { "long-list": "lookup" }, questions: {} };

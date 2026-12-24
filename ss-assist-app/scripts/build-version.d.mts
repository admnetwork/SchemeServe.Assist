// Types for build-version.mjs, so that vite.config.ts can import it.
export function buildVersion(git?: (args: string[]) => string): string;

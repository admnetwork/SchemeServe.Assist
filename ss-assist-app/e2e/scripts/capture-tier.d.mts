// Types for capture-tier.mjs, so that capture-tier.test.ts can import it.
import type { CaptureResult } from "../helpers/captureFilter";

export type CaptureEnvironment = "dev" | "labs" | "beta";

export type CaptureDeps = {
  args: string[];
  env: Record<string, string | undefined>;
  gitCommonDir: () => string;
  workTreeRoots: () => string[];
  isIgnored: (workTree: string, path: string) => boolean;
  syntheticDir: string;
  now: () => Date;
  capture: (input: { environment: CaptureEnvironment; port: number }) => Promise<CaptureResult>;
  log: (text: string) => void;
  error: (text: string) => void;
};

export function parseCaptureArgs(args: string[]): { entryId: string; environment: CaptureEnvironment };
export function mainCapture(deps: CaptureDeps): Promise<number>;

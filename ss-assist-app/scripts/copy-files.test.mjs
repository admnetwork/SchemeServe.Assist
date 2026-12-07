import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The file selection step of copy-to-workers.sh, in a temporary git repository. It needs git and rsync.
// It never touches the Workers repo.

// The CircleCI image of the Workers repo has no rsync. The copy tool is never used there, so skip.
function hasRsync() {
  try {
    execFileSync("rsync", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const copyFiles = join(scriptDir, "copy-files.sh");

// The two Workers of Assist (slice 14, Phase 0). The copy must hold both configs and both entries.
const WORKER_FILES = ["wrangler.toml", "wrangler.api.toml", "src/worker/ui.ts", "src/worker/index.ts"];

const TRACKED = [
  "package.json",
  ...WORKER_FILES,
  "scripts/copy-to-workers.sh",
  "eval/worker.ts",
  "eval/wrangler.toml",
  "eval/e1/cases.json",
  "e2e/worker.ts",
  "e2e/wrangler.toml",
  "e2e/corpus/presentation/submission.pdf",
  "src/eval/kept.ts",
  "pnpm-lock.yaml",
  "dist/index.html",
  "notes.local.md",
];

let root;
let pkg;
let dest;

function write(base, path, text = "x") {
  const file = join(base, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function git(...args) {
  execFileSync("git", ["-C", root, ...args], { stdio: "pipe" });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "copy-files-"));
  pkg = join(root, "ss-assist-app");
  dest = join(root, "target", "workers", "ss-assist-app");
  mkdirSync(pkg, { recursive: true });
  git("init", "-q");
  for (const path of TRACKED) {
    write(pkg, path);
  }
  write(pkg, "untracked.ts");
  // Force-add files that .gitignore would leave out, to prove the excludes are a second guard.
  git("add", "-f", "--", ...TRACKED.map((path) => join("ss-assist-app", path)));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function run() {
  execFileSync("bash", [copyFiles, pkg, dest], { stdio: "pipe" });
}

// Run the script and return its exit status and stderr, without a throw.
function runStatus() {
  try {
    execFileSync("bash", [copyFiles, pkg, dest], { stdio: "pipe" });
    return { status: 0, stderr: "" };
  } catch (error) {
    return { status: error.status, stderr: String(error.stderr) };
  }
}

describe.skipIf(!hasRsync())("copy-files.sh", () => {
  it("copies the tracked files and leaves out eval/ and e2e/", () => {
    run();
    expect(existsSync(join(dest, "package.json"))).toBe(true);
    expect(existsSync(join(dest, "src/worker/index.ts"))).toBe(true);
    expect(existsSync(join(dest, "scripts/copy-to-workers.sh"))).toBe(true);
    expect(existsSync(join(dest, "eval"))).toBe(false);
    expect(existsSync(join(dest, "e2e"))).toBe(false);
    // Only the top-level eval/ is left out.
    expect(existsSync(join(dest, "src/eval/kept.ts"))).toBe(true);
  });

  it("leaves out untracked files and the other excludes", () => {
    run();
    for (const path of ["untracked.ts", "pnpm-lock.yaml", "dist", "notes.local.md"]) {
      expect(existsSync(join(dest, path))).toBe(false);
    }
  });

  it("removes an old eval/, an old e2e/, and an old pnpm-lock.yaml from the destination, and deletes stale files", () => {
    write(dest, "eval/old.ts");
    write(dest, "e2e/old.ts");
    write(dest, "pnpm-lock.yaml");
    write(dest, "src/stale.ts");
    run();
    expect(existsSync(join(dest, "eval"))).toBe(false);
    expect(existsSync(join(dest, "e2e"))).toBe(false);
    expect(existsSync(join(dest, "pnpm-lock.yaml"))).toBe(false);
    expect(existsSync(join(dest, "src/stale.ts"))).toBe(false);
    expect(existsSync(join(dest, "src/worker/index.ts"))).toBe(true);
  });

  it("copies both Wrangler configs and both Worker entries", () => {
    run();
    for (const path of WORKER_FILES) {
      expect(existsSync(join(dest, path)), path).toBe(true);
    }
  });

  for (const missing of WORKER_FILES) {
    it(`refuses a package without ${missing}, and leaves the destination unchanged`, () => {
      write(dest, "kept.txt");
      git("rm", "-q", "--cached", "--", join("ss-assist-app", missing));
      const { status, stderr } = runStatus();
      expect(status).not.toBe(0);
      expect(stderr).toContain(missing);
      expect(existsSync(join(dest, "kept.txt"))).toBe(true);
      expect(existsSync(join(dest, "package.json"))).toBe(false);
    });
  }

  it("is the copy step of copy-to-workers.sh", () => {
    const script = readFileSync(join(scriptDir, "copy-to-workers.sh"), "utf8");
    expect(script).toMatch(/bash "\$script_dir\/copy-files\.sh" "\$package_dir" "\$dest"/);
    expect(script).not.toMatch(/rsync/);
  });
});

describe("copy-to-workers.sh", () => {
  it("bundles both Wrangler configs in the copy with build:dev", () => {
    const script = readFileSync(join(scriptDir, "copy-to-workers.sh"), "utf8");
    expect(script).toMatch(/\(cd "\$dest" && npm run build:dev\)/);
  });
});

describe("package.json build:dev", () => {
  const pkgJson = JSON.parse(readFileSync(join(scriptDir, "..", "package.json"), "utf8"));
  const buildDev = pkgJson.scripts["build:dev"];

  it("dry-runs the UI Worker config", () => {
    expect(buildDev).toMatch(/wrangler deploy --env dev --dry-run --outdir \.wrangler\/ci-dev(?![-\w])/);
  });

  it("dry-runs the API Worker config", () => {
    expect(buildDev).toMatch(/wrangler deploy -c wrangler\.api\.toml --env dev --dry-run --outdir \.wrangler\/ci-dev-api/);
  });

  it("never deploys: each wrangler deploy has --dry-run", () => {
    const deploys = buildDev.split("&&").filter((part) => part.includes("wrangler deploy"));
    expect(deploys).toHaveLength(2);
    for (const part of deploys) expect(part).toContain("--dry-run");
  });
});

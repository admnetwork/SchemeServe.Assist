import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// The file selection step of copy-to-workers.sh, in a temporary git repository. It needs git and rsync.
// It never touches the Workers repo.

// A machine without rsync cannot make a copy, so skip.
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
  "scripts/dev.mjs",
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

const PACKAGE = readFileSync(join(scriptDir, "../ss-assist-app/package.json"), "utf8");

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
  write(pkg, "package.json", PACKAGE);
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
    expect(existsSync(join(dest, "scripts/dev.mjs"))).toBe(true);
    expect(existsSync(join(dest, "eval"))).toBe(false);
    expect(existsSync(join(dest, "e2e"))).toBe(false);
    // Only the top-level eval/ is left out.
    expect(existsSync(join(dest, "src/eval/kept.ts"))).toBe(true);
  });

  it("removes only the scripts that start a tool of this repo from package.json", () => {
    run();
    const { scripts, ...rest } = JSON.parse(PACKAGE);
    const copy = JSON.parse(readFileSync(join(dest, "package.json"), "utf8"));
    expect(Object.keys(scripts).filter((name) => !(name in copy.scripts)).sort()).toEqual(["copy:workers", "gate", "test:changed"]);
    expect(copy).toEqual({ ...rest, scripts: Object.fromEntries(Object.entries(scripts).filter(([name]) => name in copy.scripts)) });
    // The original does not change.
    expect(readFileSync(join(pkg, "package.json"), "utf8")).toBe(PACKAGE);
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

describe("gate.sh --passed", () => {
  let repo;
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd: repo, encoding: "utf8" }).trim();
  const passed = () => spawnSync("bash", [join(repo, "tools/gate.sh"), "--passed"], { encoding: "utf8" });
  const commit = (path, text) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
    git("add", "-A");
    git("commit", "-qm", "change");
  };
  // The key of the pass is in the record that the gate writes. The test takes it from the same commands.
  const record = () => {
    const key = execFileSync("bash", ["-c", "{ git rev-parse HEAD:./; git ls-tree -r HEAD :/tools/copy-files.sh :/tools/copy-files.test.mjs :/tools/copy-to-workers.sh :/tools/gate.sh :/tools/gate.test.mjs :/tools/test-changed.mjs :/tools/test-changed.test.mjs :/docs/rewrite-brief.md :/docs/acturis-conventions.md :/docs/schemeserve-rules.md :/docs/schemeserve-rules :/design/handoff; } | git hash-object --stdin"], { cwd: join(repo, "ss-assist-app"), encoding: "utf8" }).trim();
    writeFileSync(join(repo, ".git/assist-gate-passed"), `${key} ${git("rev-parse", "HEAD")} 2026-12-24 19:00\n`);
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), "gate-"));
    execFileSync("git", ["init", "-q"], { cwd: repo });
    commit("docs/acturis-conventions.md", "one");
    commit("ss-assist-app/package.json", "{}");
    commit("tools/gate.sh", readFileSync(join(scriptDir, "gate.sh"), "utf8"));
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it("exits 1 when no pass is recorded, so the copy runs the tests", () => {
    expect(passed().status).toBe(1);
  });

  it("exits 0 for the content that passed", () => {
    record();
    expect(passed().status).toBe(0);
  });

  // No test reads these files.
  it.each(["docs/specs/idea/x.md", "docs/guide.md", ".agent/skills/x/SKILL.md", "CLAUDE.md", "tools/favro_sync.py", "tools/test-review/a.mjs", "design/DIFFERENCES.md"])("exits 0 after a commit that changes only %s", (path) => {
    record();
    commit(path, "two");
    expect(passed().status).toBe(0);
  });

  it.each(["ss-assist-app/src/a.ts", "tools/copy-files.sh", "tools/test-changed.mjs", "docs/acturis-conventions.md", "docs/schemeserve-rules/a.md", "design/handoff/a.html"])("exits 1 after a change of %s", (path) => {
    record();
    commit(path, "two");
    expect(passed().status).toBe(1);
  });

  it("does not exit 0 with an uncommitted file", () => {
    record();
    writeFileSync(join(repo, "ss-assist-app/new.ts"), "x");
    expect(passed().status).not.toBe(0);
  });

  it("does not exit 0 with an uncommitted change of a tool", () => {
    record();
    writeFileSync(join(repo, "tools/test-changed.mjs"), "x");
    expect(passed().status).toBe(2);
  });
});

describe("package.json build:dev", () => {
  const pkgJson = JSON.parse(readFileSync(join(scriptDir, "../ss-assist-app/package.json"), "utf8"));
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

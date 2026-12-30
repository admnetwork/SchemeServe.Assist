// opencode bridge for the harness's bash guards.
//
// In Claude Code, `.claude/settings.json` fires `.agent/hooks/block-rm.sh` and
// `.agent/hooks/block-cli.sh` on every Bash call via the PreToolUse hook. opencode
// has no hook mechanism, so this plugin runs the same scripts the same way: the
// command string wrapped in the hook JSON both scripts read (`jq` on
// `.tool_input.command`), with `CLAUDE_PROJECT_DIR` set the way block-cli.sh
// expects. A script that answers `permissionDecision: "deny"` aborts the tool call
// by throwing — the documented plugin way to block a tool — carrying the script's
// own reason. Anything else (allow, no output, jq or the script missing) falls
// through to opencode's normal permission flow, so a degraded environment weakens
// to the opencode.json static deny patterns rather than breaking.
//
// Not ported: the graphify Glob|Grep nudge. opencode plugins cannot inject context
// before a tool runs; query-graphify's skill description carries that discovery.
//
// block-heavy.py also runs here, with python3. OpenCode does not say that a call comes from a sub-agent, so this plugin
// treats each call as one of the main session. The stage "warn" has no effect here, but the stages "log" and "block" do.

export const HarnessGuardsPlugin = async ({ directory, $ }) => {
  const GUARDS = ["block-rm.sh", "block-cli.sh", "block-heavy.py"]

  // Runs one guard script; returns its deny reason, or null to allow.
  const run = async (script, command, cwd) => {
    const payload = JSON.stringify({ cwd, tool_input: { command } })
    const shell = script.endsWith(".py") ? "python3" : "bash"
    let out = ""
    try {
      out = await $`printf %s ${payload} | CLAUDE_PROJECT_DIR=${directory} ${shell} ${directory}/.agent/hooks/${script}`
        .quiet().nothrow().text()
    } catch {
      return null
    }
    try {
      const decision = JSON.parse(out)?.hookSpecificOutput
      if (decision?.permissionDecision === "deny") {
        return decision.permissionDecisionReason || "blocked by harness guard"
      }
    } catch {
      // Not a decision JSON — treat as allow.
    }
    return null
  }

  return {
    "tool.execute.before": async (input, output) => {
      if (input.tool !== "bash") return
      const command = output.args?.command
      if (typeof command !== "string" || command === "") return
      for (const script of GUARDS) {
        const reason = await run(script, command, output.args?.workdir || directory)
        if (reason !== null) {
          throw new Error(`${reason} (${script})`)
        }
      }
    },
  }
}

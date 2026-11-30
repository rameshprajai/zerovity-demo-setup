/**
 * Zerovity plugin for OpenCode (CommonJS)
 *
 * OpenCode has no hook configuration, so the enforcement other tools get from hooks
 * (secret scan before a write, invariant catalog after an edit, blast-radius hint, graph
 * refresh) is bridged here. The plugin is a thin adapter: it spawns the same hook scripts the
 * other platforms use (.zerovity/hooks/*.js) and translates their result back:
 *
 *   exit 2          -> throw (OpenCode returns the message to the model; the tool call aborts)
 *   additionalContext -> output.metadata + stderr (advisory)
 *
 * Fail-open: a missing script or any error never breaks a tool call. Installed to
 * <project>/.opencode/plugins/zerovity.js; OpenCode auto-discovers files in plugins/.
 */

"use strict";

const path = require("path");
const fs = require("fs");
const { spawnSync, spawn } = require("child_process");

// OpenCode tool name -> Claude-dialect name the hook scripts understand.
const WRITE_TOOLS = {
  write: "Write",
  edit: "Edit",
  multiedit: "MultiEdit",
  multi_edit: "MultiEdit",
  apply_patch: "MultiEdit",
  patch: "MultiEdit",
};

function mapArgs(args) {
  const a = args && typeof args === "object" ? args : {};
  const input = {};
  const file = a.filePath || a.path || a.file_path;
  if (file) input.file_path = file;
  if (a.content !== undefined) input.content = a.content;
  const ns = a.newString !== undefined ? a.newString : a.new_string;
  if (ns !== undefined) input.new_string = ns;
  // apply_patch / patch carry the whole patch text; scanning it catches added lines.
  const patch = a.patchText || a.patch || a.diff;
  if (patch !== undefined) input.content = (input.content ? input.content + "\n" : "") + patch;
  if (Array.isArray(a.edits)) input.edits = a.edits;
  return input;
}

function hookPath(cwd, file) {
  return path.join(cwd, ".zerovity", "hooks", file);
}

function runHook(cwd, file, payload, timeout) {
  const p = hookPath(cwd, file);
  if (!fs.existsSync(p)) return { status: 0, stdout: "", stderr: "" };
  try {
    const r = spawnSync(process.execPath, [p], {
      input: JSON.stringify(payload),
      encoding: "utf8",
      timeout: timeout || 15000,
      cwd,
      windowsHide: true,
    });
    return {
      status: r.status === null || r.status === undefined ? 0 : r.status,
      stdout: String(r.stdout || "").trim(),
      stderr: String(r.stderr || "").trim(),
    };
  } catch (_) {
    return { status: 0, stdout: "", stderr: "" };
  }
}

/** Put an event on the Agent Console through the shared emitter (best-effort; the console is optional). */
function emitEvent(cwd, ev) {
  const p = path.join(cwd, ".zerovity", "hooks", "lib", "emit-event.cjs");
  if (!fs.existsSync(p)) return;
  try {
    spawnSync(process.execPath, [p, "--json", JSON.stringify(Object.assign({ platform: "opencode" }, ev))], {
      cwd, timeout: 8000, windowsHide: true, stdio: "ignore",
      env: Object.assign({}, process.env, { ZEROVITY_PROJECT_DIR: cwd }),
    });
  } catch (_) { /* optional */ }
}

function blockReason(r, fallback) {
  try {
    const j = JSON.parse(r.stdout);
    if (j && j.reason) return j.reason;
  } catch (_) { /* not JSON */ }
  return r.stderr || fallback;
}

const ZerovityPlugin = async (ctx) => {
  const cwd = (ctx && (ctx.directory || ctx.worktree)) || process.cwd();
  const seenMessages = new Set();
  const sessionOf = x => String((x && (x.sessionID || x.sessionId)) || "opencode");

  return {
    // PreToolUse: refuse to write a hardcoded secret.
    "tool.execute.before": async (input, output) => {
      const tool = WRITE_TOOLS[String((input && input.tool) || "").toLowerCase()];
      if (!tool) return;
      const r = runHook(cwd, "secret-scanner.js", {
        hook_event_name: "PreToolUse",
        cwd,
        session_id: sessionOf(input),
        platform: "opencode",
        tool_name: tool === "MultiEdit" ? "Write" : tool,
        tool_input: mapArgs(output && output.args),
      });
      if (r.status === 2) throw new Error(blockReason(r, "Blocked by Zerovity secret scanner."));
    },

    // PostToolUse: invariant catalog (error severity blocks) + blast-radius advisory.
    "tool.execute.after": async (input, output) => {
      const tool = WRITE_TOOLS[String((input && input.tool) || "").toLowerCase()];
      if (!tool) return;
      const payload = {
        hook_event_name: "PostToolUse",
        cwd,
        session_id: sessionOf(input),
        platform: "opencode",
        tool_name: "Write",
        tool_input: mapArgs((output && output.args) || (input && input.args)),
      };
      const inv = runHook(cwd, "invariant-check.js", payload);
      if (inv.status === 2) throw new Error(blockReason(inv, "Blocked by Zerovity invariant check."));

      const impact = runHook(cwd, "graph-impact.js", payload);
      try {
        const msg = JSON.parse(impact.stdout).hookSpecificOutput.additionalContext;
        if (msg) {
          if (output) {
            output.metadata = output.metadata || {};
            output.metadata._zerovityAdvisory = msg;
          }
          console.error(msg);
        }
      } catch (_) { /* nothing depends on the file */ }
    },

    // Agent Console: session start, model + token usage per assistant message; graph refresh when idle.
    event: async ({ event }) => {
      if (!event) return;
      const props = event.properties || {};
      if (event.type === "session.created") {
        const info = props.info || {};
        emitEvent(cwd, { type: "session", status: "running", session: String(info.id || sessionOf(props)), agent: "zerovity-orchestrator", title: info.title ? `session started · ${info.title}` : "session started" });
        return;
      }
      if (event.type === "message.updated") {
        // A finished assistant message carries the model and its token counts.
        const m = props.info || {};
        if (m.role === "assistant" && m.time && m.time.completed && m.tokens && !seenMessages.has(m.id)) {
          seenMessages.add(m.id);
          const c = m.tokens.cache || {};
          emitEvent(cwd, {
            type: "usage", cumulative: false, session: String(m.sessionID || sessionOf(props)),
            model: m.modelID ? (m.providerID ? `${m.providerID}/${m.modelID}` : m.modelID) : undefined,
            tokens: { in: m.tokens.input || 0, out: (m.tokens.output || 0) + (m.tokens.reasoning || 0), cache_read: c.read || 0, cache_write: c.write || 0 },
            calls: 1, ...(typeof m.cost === "number" ? { cost: m.cost } : {}),
          });
        }
        return;
      }
      if (event.type !== "session.idle") return;
      const runner = hookPath(cwd, "hook-runner.js");
      if (!fs.existsSync(runner)) return;
      try {
        spawn(process.execPath, [runner, "graph-update"], { cwd, detached: true, stdio: "ignore", windowsHide: true }).unref();
      } catch (_) { /* never block */ }
    },
  };
};

// Export shape matches OpenCode's plugin loader (an object exposing `.server`; `id` is
// non-enumerable so it never appears in Object.values(mod)). module.exports is assigned from
// a variable so cjs-module-lexer cannot synthesize extra named exports.
ZerovityPlugin._internals = { mapArgs, WRITE_TOOLS, runHook };
const zerovityPluginExport = { server: ZerovityPlugin };
Object.defineProperty(zerovityPluginExport, "id", {
  value: "zerovity",
  enumerable: false,
  writable: false,
  configurable: false,
});
module.exports = zerovityPluginExport;

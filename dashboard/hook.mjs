#!/usr/bin/env node
// Claude Code hook → one sanitized JSON line in events.jsonl. Never blocks, never fails, never writes stdout.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { DATA_DIR, EVENTS_FILE, ALLOW_FILE, loadConfig, rootFor, norm } from './config.mjs';
import { redact, truncate, maskHidden } from './redact.mjs';
import { childMark } from './public/roles.js';

const TEST_RE = /\b(test|tests|jest|vitest|mocha|pytest|phpunit|rspec|go test|cargo test|playwright|cypress)\b/i;
const GRADLE_TEST_RE = /\btest[A-Z]\w*|\w(Unit|Android)Test\b/; // Bengkelin is Android: testDebugUnitTest, connectedDebugAndroidTest
const BUILD_RE = /\b(build|tsc|compile|webpack|vite build|next build|cargo build|gradle|mvn|make)\b/i;
const LINT_RE = /\b(lint|eslint|prettier|ruff|flake8|typecheck)\b/i;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function verifyWorktree(cwd, cfg) {
  const roots = cfg.roots.filter((r) => r.gitCommonDir);
  if (!roots.length) return null;
  try {
    const out = execFileSync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return roots.find((r) => norm(r.gitCommonDir) === norm(out)) || null;
  } catch { return null; }
}

// every free text that is kept: secrets masked, hidden paths (.env, *.pem, secrets/ ...) masked, cut to length
const clean = (s, n, cfg) => truncate(maskHidden(redact(s), cfg.hiddenPatterns), n);
// the same command, told apart in metadata mode where `cmd` keeps only 2 words (`npx vitest a` vs `npx vitest b`); the
// "same test failing" pattern (state.mjs patternsOf) keys on it. Not reversible, nothing of the command is readable
const cmdHash = (cmd) => createHash('sha1').update(cmd.trim().replace(/\s+/g, ' ')).digest('hex').slice(0, 8);

function summarizeTool(name, input, cfg) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  if (name === 'Bash' || name === 'PowerShell') {
    const cmd = String(input.command || '');
    out.kind = TEST_RE.test(cmd) || GRADLE_TEST_RE.test(cmd) ? 'test' : BUILD_RE.test(cmd) ? 'build' : LINT_RE.test(cmd) ? 'lint' : 'command';
    out.cmd = cfg.privacyMode === 'commands' ? clean(cmd.replace(/\s+/g, ' '), 300, cfg) : clean(cmd.trim().split(/\s+/).slice(0, 2).join(' '), 40, cfg);
    out.ch = cmdHash(cmd);
    if (input.run_in_background) out.bg = true;
  } else if (EDIT_TOOLS.has(name)) {
    out.file = input.file_path || input.notebook_path;
    out.kind = 'edit';
  } else if (['Read', 'Glob', 'Grep', 'LS'].includes(name)) {
    out.file = input.file_path || input.path;
    out.kind = 'read';
  } else if (name === 'WebFetch') {
    try { const u = new URL(input.url); out.cmd = u.hostname; if (cfg.storeResults) out.path = clean(u.hostname + u.pathname, 120, cfg); } catch {}
  } else if (name === 'WebSearch') {
    if (cfg.storeResults && input.query) out.q = clean(String(input.query), 120, cfg);
  } else if (name === 'Task' || name === 'Agent') {
    out.cmd = input.subagent_type || 'agent';
    // the CEO's own words to its sub-agent (owner, 2026-10-19: "percakapan antar agen juga harus asli"); desc pairs it
    // with that sub-agent (its meta.json description). Only with storeText, like every other text
    if (cfg.storeText) { out.desc = clean(String(input.description || ''), 120, cfg) || undefined; out.brief = clean(String(input.prompt || input.description || ''), 400, cfg) || undefined; }
  }
  return out;
}

// A redacted summary of what a tool returned, for the 3D glass (owner, 2026-10-18: "simpan ringkasan isi hasil tool
// (misal teks ulasan Google Play) ... dengan redaksi data sensitif"): the first lines of a page, a search, an MCP tool or
// a sub-agent's answer, the last lines of a command's output. Never a file's contents (Read / Edit / Write / Grep ...):
// so not the output of a command that prints files (cat, type, Get-Content, git diff/show, grep ...) or touches a hidden
// path, not an MCP tool that reads files or notes (Obsidian, filesystem, drive, docs), and a sub-agent's answer - its
// words - only with storeText, like every other text
const RESULT_TOOLS = /^(WebFetch|WebSearch|Bash|PowerShell|Task|Agent|mcp__.+)$/;
// a command that starts with it (not after a single |: `npm test | tail -5` filters the test's own output)
const PRINTS_FILES = /(^|;|&&|\|\||\(|\$\()\s*(cat|type|more|less|head|tail|gc|get-content|select-string|sls|sed|awk|strings|xxd|od|nl|bat|grep|egrep|rg|findstr|diff|git\s+(show|diff|blame|log\s+-p|grep))\b/i;
const READS_FILES = /^mcp__.*(obsidian|qmd|filesystem|files?(?![a-z])|_file|read|note|drive|docs?(?![a-z]))/i;
const textOf = (r) => r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(textOf).join('\n')
  : typeof r === 'object' ? [r.result, r.output, r.stdout, r.stderr, r.text, r.content, r.results, r.title].map(textOf).filter(Boolean).join('\n') : String(r);
function summarizeResult(name, input, r, cfg) {
  if (!RESULT_TOOLS.test(name || '') || READS_FILES.test(name)) return null;
  const shell = /^(Bash|PowerShell)$/.test(name), cmd = String(input?.command || '');
  if (shell && (PRINTS_FILES.test(cmd) || maskHidden(cmd, cfg.hiddenPatterns) !== cmd)) return null;
  if (/^(Task|Agent)$/.test(name) && !cfg.storeText) return null;
  const lines = textOf(r).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  return clean((shell ? lines.slice(-4) : lines.slice(0, 8)).join('\n'), 700, cfg);
}

// What the agent said just before this tool call, for the glass's Agent update (owner, 2026-10-18, SAMS's "The pattern
// rejects "+" before the @ ... Checking the rule before changing it."): hooks carry no mid-turn text, but the transcript
// has it - the assistant's text blocks sit right before each tool_use, already written when PreToolUse fires. Reads the
// file's tail only; a sub-agent's from its own transcript (<sid>/subagents/agent-<id>.jsonl). Only with storeText.
function narration(h) {
  const tp = h.transcript_path, own = /[\\/]subagents[\\/]agent-[^\\/]+\.jsonl$/i.test(tp || '');
  const file = h.agent_transcript_path || (h.agent_id && tp && !own ? path.join(tp.replace(/\.jsonl$/i, ''), 'subagents', `agent-${h.agent_id}.jsonl`) : tp);
  let tail;
  try {
    const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, n = Math.min(size, 256 * 1024), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, size - n); fs.closeSync(fd); tail = b.toString('utf8');
  } catch { return null; }
  const blocks = []; // { role, type, text, id } in file order (the tail's first line may be cut: skipped)
  for (const l of tail.split('\n')) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    const c = e.message?.content;
    for (const x of Array.isArray(c) ? c : [{ type: 'text', text: c }]) blocks.push({ role: e.type, type: x?.type, text: x?.text, id: x?.id });
  }
  let i = blocks.findLastIndex((x) => x.type === 'tool_use' && x.id === h.tool_use_id);
  if (i < 0) i = blocks.length; // not written yet: the text at the end
  const said = [];
  for (let j = i - 1; j >= 0; j--) { // back to the previous tool call or user turn; thinking is skipped, never kept
    const x = blocks[j];
    if (x.role === 'assistant' && x.type === 'text' && x.text) said.unshift(x.text);
    else if (!(x.role === 'assistant' && x.type === 'thinking')) break;
  }
  return said.join(' ').replace(/\s+/g, ' ').trim() || null;
}

function build(h, cfg) {
  const ev = {
    ts: Date.now(),
    ev: h.hook_event_name,
    sid: h.session_id,
    cwd: h.cwd,
    tp: h.transcript_path,
    pm: h.permission_mode,
  };
  if (h.agent_id) { ev.aid = h.agent_id; ev.atype = h.agent_type; }
  if (h.session_title) ev.title = clean(h.session_title, 80, cfg);
  switch (h.hook_event_name) {
    case 'SessionStart': ev.src = h.source; ev.model = h.model; break;
    case 'SessionEnd': ev.reason = h.reason; break;
    case 'UserPromptSubmit': {
      if (cfg.storeText && h.prompt) ev.text = clean(h.prompt, 500, cfg);
      const mark = childMark(h.prompt); // a CEO's sub-session: only its role + parent id, never the prompt
      if (mark) Object.assign(ev, mark);
      break;
    }
    case 'PreToolUse': case 'PostToolUse': case 'PostToolUseFailure': case 'PermissionRequest': case 'PermissionDenied':
      ev.tool = h.tool_name; ev.tuid = h.tool_use_id;
      Object.assign(ev, summarizeTool(h.tool_name, h.tool_input, cfg));
      if (h.duration_ms != null) ev.dur = h.duration_ms;
      if (h.hook_event_name === 'PreToolUse' && cfg.storeText) { const said = narration(h); if (said) ev.text = clean(said, 400, cfg); }
      if (h.hook_event_name === 'PostToolUseFailure') { ev.err = clean(h.error, 200, cfg); ev.interrupt = !!h.is_interrupt; }
      if (h.hook_event_name === 'PermissionDenied') ev.err = clean(h.reason, 200, cfg);
      if (h.hook_event_name === 'PostToolUse' && h.tool_response?.interrupted) ev.interrupt = true;
      if (h.hook_event_name === 'PostToolUse' && cfg.storeResults) { const res = summarizeResult(h.tool_name, h.tool_input, h.tool_response, cfg); if (res) ev.res = res; }
      break;
    case 'Notification':
      ev.ntype = h.notification_type;
      if (cfg.privacyMode === 'commands' || cfg.storeText) ev.msg = clean(h.message, 200, cfg);
      break;
    case 'Stop': case 'SubagentStop':
      ev.bg = Array.isArray(h.background_tasks) ? h.background_tasks.length : 0;
      if (cfg.storeText && h.last_assistant_message) ev.text = clean(h.last_assistant_message, 800, cfg);
      break;
    case 'StopFailure': ev.err = clean(h.error, 80, cfg); break;
    case 'SubagentStart': break;
    case 'TaskCreated': case 'TaskCompleted': ev.task = clean(h.task_subject, 120, cfg); ev.taskId = h.task_id; break;
    case 'CwdChanged': break;
  }
  return ev;
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  const h = JSON.parse(raw);
  if (!h.session_id || !h.hook_event_name) return;
  const cfg = loadConfig();

  let allowed = false;
  try { allowed = fs.readFileSync(ALLOW_FILE, 'utf8').split('\n').includes(h.session_id); } catch {}
  if (!allowed) {
    const root = rootFor(h.cwd, cfg) || (h.hook_event_name === 'SessionStart' ? verifyWorktree(h.cwd, cfg) : null);
    if (!root) return; // not Bengkelin → not recorded at all
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(ALLOW_FILE, h.session_id + '\n');
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(EVENTS_FILE, JSON.stringify(build(h, cfg)) + '\n');
}

main().catch(() => {}).finally(() => process.exit(0));

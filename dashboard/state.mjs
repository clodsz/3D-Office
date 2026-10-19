// Pure event → session state. No I/O, so it can be tested and replayed after restart.
import { STATUS } from './public/status.js';

export function newSession(id) {
  return {
    id, cwd: null, startCwd: null, transcript: null, title: null, model: null, permissionMode: null,
    startedAt: null, lastEventAt: 0, endedAt: null, endReason: null,
    turn: 'starting', turnStartedAt: null, pending: null, errorMsg: null, bgCount: 0,
    prompt: null, lastText: null, lastTool: null, role: null, parent: null,
    tools: new Map(), files: new Map(), subagents: new Map(), tasks: new Map(), events: [],
    stats: { days: {}, turn: null }, // the report's counters, kept per event (s.events only keeps the last MAX_EVENTS)
  };
}

export const MAX_EVENTS = 2000;
const resolvePending = (s) => { s.pending = null; };
// a permission request is about one call: the same tool, command (its hash), file and agent. Real PermissionRequest
// events carry no tool_use_id, and matching on the tool name alone let another agent's Bash end a pending `rm -rf`
export const sameCall = (p, a) => p.tool === a.tool && (!p.ch || p.ch === a.ch) && (!p.file || p.file === a.file) && (p.aid || null) === (a.aid || null);

export function reduce(s, e) {
  count(s.stats, e);
  s.events.push(e);
  if (s.events.length > MAX_EVENTS) s.events.splice(0, s.events.length - MAX_EVENTS);
  s.lastEventAt = Math.max(s.lastEventAt, e.ts);
  if (e.cwd) { s.cwd = e.cwd; s.startCwd ??= e.cwd; }
  if (e.tp) s.transcript = e.tp;
  if (e.pm) s.permissionMode = e.pm;
  if (e.title) s.title = e.title;
  s.startedAt ??= e.ts;

  switch (e.ev) {
    case 'SessionStart':
      if (e.src === 'startup' && e.cwd) s.startCwd = e.cwd; // a fresh start says where the session began (a replayed demo moves it)
      if (e.model) s.model = typeof e.model === 'string' ? e.model : e.model?.id ?? null;
      if (e.src === 'resume' || e.src === 'fork') { s.endedAt = null; s.endReason = null; }
      if (!s.turnStartedAt) s.turn = 'starting';
      break;
    case 'UserPromptSubmit':
      s.turn = 'running'; s.turnStartedAt = e.ts; s.errorMsg = null; resolvePending(s);
      if (e.text) s.prompt = e.text;
      if (e.role && !s.role) { s.role = e.role; s.parent = e.parent; } // a CEO's sub-session: its first prompt names both
      break;
    case 'PreToolUse': {
      if (!e.aid) s.turn = 'running';
      const a = upsertTool(s, e); a.status = 'running'; a.startedAt = e.ts;
      if (e.tool === 'AskUserQuestion') s.pending = { type: 'input', since: e.ts, tool: e.tool, tuid: e.tuid };
      s.lastTool = a;
      break;
    }
    case 'PermissionRequest':
      s.pending = { type: 'permission', since: e.ts, tool: e.tool, cmd: e.cmd, ch: e.ch, file: e.file, aid: e.aid };
      for (const a of s.tools.values()) if (sameCall(s.pending, a) && a.status === 'running' && !a.endedAt) a.status = 'pending';
      break;
    case 'PostToolUse': case 'PostToolUseFailure': case 'PermissionDenied': {
      const a = upsertTool(s, e);
      a.endedAt = e.ts; a.dur = e.dur ?? (a.startedAt ? e.ts - a.startedAt : null);
      a.status = e.ev === 'PermissionDenied' ? 'denied' : e.interrupt ? 'cancelled' : e.ev === 'PostToolUseFailure' ? 'failed' : 'succeeded';
      if (e.err) a.err = e.err;
      if (e.res) a.res = e.res; // hook: the redacted summary of what the tool returned (storeResults)
      if (e.ev === 'PostToolUse' && e.file && a.kind === 'edit') {
        s.files.set(e.file, { path: e.file, change: e.tool === 'Write' ? 'written' : 'modified', at: e.ts, source: 'claude', tool: e.tool });
      }
      // a permission prompt known only from a Notification names no tool: the next call that finishes answers it
      if (s.pending && (s.pending.type === 'permission' ? !s.pending.tool || sameCall(s.pending, a) : s.pending.tuid === e.tuid)) resolvePending(s);
      s.lastTool = a;
      break;
    }
    case 'Notification':
      if (e.ntype === 'permission_prompt' && !s.pending) s.pending = { type: 'permission', since: e.ts, msg: e.msg };
      else if (['elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'].includes(e.ntype)) s.pending = { type: 'input', since: e.ts, msg: e.msg, ntype: e.ntype };
      else if (['elicitation_complete', 'elicitation_response'].includes(e.ntype) && s.pending?.type === 'input') resolvePending(s);
      // idle_prompt is Claude's "waiting after a finished turn" nudge: not escalated (Turn Complete already covers it)
      break;
    case 'Stop':
      if (e.aid) break;
      s.turn = e.bg > 0 ? 'background' : 'complete'; s.bgCount = e.bg || 0; resolvePending(s);
      if (e.text) s.lastText = e.text;
      for (const a of s.tools.values()) if (a.status === 'running' || a.status === 'pending') { if (!(a.bg && e.bg > 0)) a.status = 'unknown'; }
      break;
    case 'StopFailure':
      s.turn = 'error'; s.errorMsg = e.err || null; resolvePending(s);
      break;
    case 'SubagentStart':
      s.subagents.set(e.aid, { id: e.aid, type: e.atype, status: 'running', startedAt: e.ts });
      break;
    case 'SubagentStop': {
      const sa = s.subagents.get(e.aid) || { id: e.aid, type: e.atype, startedAt: null };
      s.subagents.set(e.aid, { ...sa, status: 'done', endedAt: e.ts, reply: e.text || sa.reply || null }); // reply: its last answer (storeText)
      break;
    }
    // aid: the sub-agent that made / finished it (whiteboard + kanban robots); at = created, doneAt = finished
    case 'TaskCreated': s.tasks.set(e.taskId, { id: e.taskId, subject: e.task, status: 'open', at: e.ts, aid: e.aid || null }); break;
    case 'TaskCompleted': { const k = s.tasks.get(e.taskId) || { id: e.taskId, subject: e.task, at: e.ts, aid: e.aid || null }; s.tasks.set(e.taskId, { ...k, status: 'done', doneAt: e.ts, aid: k.aid || e.aid || null }); break; }
    case 'SessionEnd':
      s.endedAt = e.ts; s.endReason = e.reason || null; resolvePending(s);
      for (const sa of s.subagents.values()) if (sa.status === 'running') sa.status = 'unknown';
      break;
  }
  return s;
}

function upsertTool(s, e) {
  const key = e.tuid || `${e.tool}@${e.ts}`;
  let a = s.tools.get(key);
  if (!a) {
    a = { id: key, tool: e.tool, cmd: e.cmd, ch: e.ch, kind: e.kind, file: e.file, bg: e.bg, aid: e.aid, path: e.path, q: e.q, status: 'unknown', startedAt: null, endedAt: null };
    s.tools.set(key, a);
    if (s.tools.size > 500) s.tools.delete(s.tools.keys().next().value);
  }
  if (e.path) a.path = e.path; if (e.q) a.q = e.q; // any of its events may carry them (hook storeResults)
  if (e.text) a.text = e.text; // what the agent said before calling it (hook narration, storeText)
  if (e.brief) { a.brief = e.brief; a.desc = e.desc || null; } // a Task: the CEO's brief to its sub-agent (storeText)
  return a;
}

// Explicit events beat time inference (§10). `activityAt` may include transcript mtime.
export function deriveStatus(s, now, cfg, { sourceOk = true, activityAt = s.lastEventAt } = {}) {
  if (s.endedAt) return 'ended';
  if (!sourceOk) return 'unknown';
  if (s.pending) return s.pending.type;
  if (s.turn === 'error') return 'error';
  const age = now - activityAt;
  if (age > cfg.staleMinutes * 60e3) return 'stale';
  if (s.turn === 'running') return age > cfg.stalledMinutes * 60e3 ? 'stalled' : 'running';
  if (s.turn === 'background') return 'background';
  if (s.turn === 'starting') return age > cfg.idleMinutes * 60e3 ? 'idle' : 'starting';
  return age > cfg.idleMinutes * 60e3 ? 'idle' : 'complete';
}

export const isEstimated = (status) => !!STATUS[status]?.estimated;

// A sub-agent's real exchange with its CEO (hook storeText; owner, 2026-10-19: "percakapan antar agen juga harus asli"):
// the brief of the Task that started it - same description, else the latest of its type before it - and its last answer
export function talkOf(tools, a) { // briefId: the Task's tool id, so the same words sent twice are two briefs
  const asks = [...tools].filter((t) => t.brief && !t.aid);
  const k = asks.findLast((t) => t.desc && t.desc === a.desc) || asks.filter((t) => t.cmd === a.type && (t.startedAt || 0) <= (a.startedAt || Infinity)).at(-1);
  return { brief: k?.brief || null, briefId: k?.id || null, briefAt: k?.startedAt || null, reply: a.reply || null };
}

// Problem patterns a status alone doesn't show (owner, 2026-10-19: "deteksi pola masalah"): the same test failing run
// after run (until it passes), one agent editing the same file over and over in this turn (until the next prompt), a
// permission left waiting. `key` stays the same while it is the same problem, so "Tandai dilihat" holds until it changes
export function patternsOf(s, now, cfg) {
  if (s.endedAt) return [];
  const out = [], runs = new Map(), edits = new Map(), turn = s.turnStartedAt || 0;
  for (const a of s.tools.values()) { // insertion order = the order they started
    // `ch`: the whole command's hash - in metadata mode `cmd` is 2 words, and `npx vitest a` / `npx vitest b` are two tests
    if (a.kind === 'test' && a.cmd && (a.status === 'failed' || a.status === 'succeeded')) { const k = a.ch || a.cmd; runs.set(k, [...(runs.get(k) || []), a]); }
    if (a.kind === 'edit' && a.file && a.status === 'succeeded' && (a.startedAt || 0) >= turn) {
      const k = `${a.aid || ''}|${a.file}`; edits.set(k, [...(edits.get(k) || []), a]);
    }
  }
  for (const rs of runs.values()) {
    const i = rs.findLastIndex((a) => a.status === 'succeeded'), fails = rs.slice(i + 1);
    if (fails.length >= cfg.testFailRepeat) out.push({ type: 'test', key: `test|${fails[0].id}`, cmd: fails.at(-1).cmd, n: fails.length, aid: fails.at(-1).aid || null, since: fails[0].startedAt, at: fails.at(-1).endedAt });
  }
  for (const es of edits.values()) {
    if (es.length >= cfg.editRepeat) out.push({ type: 'edit', key: `edit|${es[0].id}`, file: es[0].file, n: es.length, aid: es[0].aid || null, since: es[0].startedAt, at: es.at(-1).endedAt });
  }
  if (s.pending?.type === 'permission' && now - s.pending.since > cfg.waitMinutes * 60e3) out.push({ type: 'wait', key: `wait|${s.pending.since}`, since: s.pending.since });
  return out;
}

// A session's sub-agents: the hook's (SubagentStart/Stop: id, status) merged with the transcript folder's (`files`:
// <sid>/subagents/agent-<id>.meta.json → type + description, the .jsonl's mtime). Real Bengkelin sessions send only
// SubagentStop, with an empty agent_type, so without the files a sub-agent appears only once it has finished, nameless.
// A sub-agent known only from its file is running while the file still changes (within `runMs`) and the session lives.
export function mergeSubagents(hook, files, { ended = false, now = Date.now(), runMs = 10 * 60e3 } = {}) {
  const out = new Map();
  for (const a of hook.values()) out.set(a.id, { id: a.id, type: a.type || null, desc: null, status: a.status, startedAt: a.startedAt, endedAt: a.endedAt || null, reply: a.reply || null });
  for (const f of files?.values() || []) {
    const a = out.get(f.id);
    if (a) { a.type ||= f.type; a.desc = f.desc; a.startedAt ||= f.startedAt; continue; }
    const live = !ended && now - f.mtime < runMs;
    out.set(f.id, { id: f.id, type: f.type, desc: f.desc, status: live ? 'running' : 'done', startedAt: f.startedAt, endedAt: live ? null : f.mtime });
  }
  return [...out.values()];
}

const CATEGORY = {
  SessionStart: 'lifecycle', SessionEnd: 'lifecycle', Stop: 'lifecycle', SubagentStart: 'lifecycle', SubagentStop: 'lifecycle',
  UserPromptSubmit: 'message', PermissionRequest: 'permission', PermissionDenied: 'permission', StopFailure: 'error',
  TaskCreated: 'lifecycle', TaskCompleted: 'lifecycle', CwdChanged: 'lifecycle',
};

export function toTimelineItem(e) {
  let type = CATEGORY[e.ev] || 'tool';
  if (e.ev === 'Notification') type = e.ntype === 'permission_prompt' ? 'permission' : /elicitation|needs_input/.test(e.ntype || '') ? 'input' : 'message';
  if (['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].includes(e.ev)) {
    type = e.kind === 'test' || e.kind === 'build' || e.kind === 'lint' ? 'test' : e.kind === 'edit' ? 'file' : e.cmd && (e.tool === 'Bash' || e.tool === 'PowerShell') ? 'command' : 'tool';
    if (e.tool === 'AskUserQuestion') type = 'input';
    if (e.ev === 'PostToolUseFailure' && !e.interrupt) type = type === 'test' ? 'test' : 'error';
  }
  const severity = e.ev === 'StopFailure' || e.ev === 'PostToolUseFailure' ? 'error'
    : e.ev === 'PermissionRequest' || e.ntype === 'permission_prompt' ? 'warn' : 'info';
  return { ts: e.ts, ev: e.ev, type, severity, source: 'hook', summary: summarize(e), agent: e.atype || null };
}

function summarize(e) {
  const t = [e.tool, e.cmd || e.file].filter(Boolean).join(' · ');
  switch (e.ev) {
    case 'SessionStart': return `Sesi dimulai (${e.src || 'startup'})`;
    case 'SessionEnd': return `Sesi telah berakhir${e.reason ? ` — ${e.reason}` : ''}`;
    case 'UserPromptSubmit': return e.text ? `Prompt: ${e.text}` : 'Prompt dikirim (isi disembunyikan)';
    case 'PreToolUse': return `Mulai ${t}`;
    case 'PostToolUse': return `${e.interrupt ? 'Dibatalkan' : 'Selesai'} ${t}${e.dur != null ? ` (${fmtMs(e.dur)})` : ''}`;
    case 'PostToolUseFailure': return `${e.interrupt ? 'Dibatalkan' : 'Gagal'} ${t}${e.err ? ` — ${e.err}` : ''}`;
    case 'PermissionRequest': return `Minta izin: ${t || 'tool'}`;
    case 'PermissionDenied': return `Izin ditolak: ${t || 'tool'}`;
    case 'Notification': return `Notifikasi: ${e.ntype || 'tanpa tipe'}${e.msg ? ` — ${e.msg}` : ''}`;
    case 'Stop': return `Turn selesai${e.bg ? ` (${e.bg} tugas latar masih jalan)` : ''}`;
    case 'StopFailure': return `Turn gagal: ${e.err || 'tanpa detail'}`;
    case 'SubagentStart': return `Subagent mulai: ${e.atype || e.aid || '–'}`;
    case 'SubagentStop': return `Subagent selesai: ${e.atype || e.aid || '–'}`;
    case 'TaskCreated': return `Task dibuat: ${e.task || e.taskId || '–'}`;
    case 'TaskCompleted': return `Task selesai: ${e.task || e.taskId || '–'}`;
    default: return e.ev;
  }
}

export const fmtMs = (ms) => (ms < 1000 ? `${ms}ms` : ms < 60e3 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 60e3)}m`);

// Reports (owner, 2026-10-17: the Reports page only listed past sessions): what a session did from `since` on - Claude's
// working time (the main agent's prompt → its Stop), prompts, tool calls by name (an MCP server's tools as one), failed
// tools, permission asks / denials, and the same per local day.
export const toolGroup = (n) => (/^mcp__/.test(n || '') ? `MCP ${n.split('__')[1]}` : n || '?');
const dayOf = (ts) => new Date(ts).setHours(0, 0, 0, 0);
const newDay = () => ({ prompts: 0, tools: 0, failed: 0, asks: 0, denied: 0, workMs: 0, byTool: {} });
// working time split at local midnights, so a turn from 23:50 to 00:30 gives each day its own part
function addWork(days, a, b) {
  while (a < b) { const end = Math.min(b, dayOf(a) + 864e5); (days[dayOf(a)] ||= newDay()).workMs += end - a; a = end; }
}
// one event into the report's per-day counters (reduce calls it; s.events is capped, these are not)
function count(st, e) {
  const d = () => (st.days[dayOf(e.ts)] ||= newDay());
  switch (e.ev) {
    case 'UserPromptSubmit': if (!e.aid) { d().prompts++; st.turn ??= e.ts; } break;
    case 'PreToolUse': { const x = d(), g = toolGroup(e.tool); x.tools++; x.byTool[g] = (x.byTool[g] || 0) + 1; break; }
    case 'PostToolUseFailure': d().failed++; break;
    case 'PermissionRequest': d().asks++; break;
    case 'PermissionDenied': d().denied++; break;
    case 'Stop': case 'StopFailure': case 'SessionEnd': if (!e.aid && st.turn != null) { addWork(st.days, st.turn, e.ts); st.turn = null; } break;
  }
}
export function sessionStats(s, since = 0, now = Date.now()) {
  const out = { prompts: 0, tools: 0, failed: 0, asks: 0, denied: 0, workMs: 0, byTool: {}, days: {} };
  const days = { ...s.stats.days };
  if (s.stats.turn != null && !s.endedAt) { // a turn still running, up to now
    for (const k of Object.keys(days)) days[k] = { ...days[k] };
    addWork(days, s.stats.turn, Math.min(now, Math.max(s.stats.turn, s.lastEventAt)));
  }
  for (const [k, x] of Object.entries(days)) {
    if (+k < dayOf(since)) continue; // whole days: the report's `since` is a day start
    for (const f of ['prompts', 'tools', 'failed', 'asks', 'denied', 'workMs']) out[f] += x[f];
    for (const [g, n] of Object.entries(x.byTool)) out.byTool[g] = (out.byTool[g] || 0) + n;
    out.days[k] = { prompts: x.prompts, tools: x.tools, failed: x.failed, workMs: x.workMs };
  }
  return out;
}

// An event that lands out of order (async hooks) means a replay, sorted. Past MAX_EVENTS the oldest events are gone, so
// what only they set (start, role, parent, model, title ...) and what they built (files, tasks, sub-agents, tools) comes
// over from the old state; the counters already hold every event, so they only gain this one
export function replay(s, e) {
  const fresh = newSession(s.id);
  for (const x of [...s.events, e].sort((a, b) => a.ts - b.ts)) reduce(fresh, x);
  fresh.stats = s.stats; count(fresh.stats, e);
  if (s.events.length >= MAX_EVENTS) {
    fresh.startedAt = s.startedAt ?? fresh.startedAt; fresh.startCwd = s.startCwd ?? fresh.startCwd;
    for (const k of ['model', 'role', 'parent', 'title', 'transcript', 'permissionMode']) fresh[k] ??= s[k];
    for (const k of ['files', 'tasks', 'subagents']) for (const [id, v] of s[k]) if (!fresh[k].has(id)) fresh[k].set(id, v);
    fresh.tools = new Map([...[...s.tools].filter(([id]) => !fresh.tools.has(id)), ...fresh.tools].slice(-500));
  }
  return fresh;
}

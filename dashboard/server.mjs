#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EVENTS_FILE, DATA_DIR, loadConfig, saveConfig, rootFor, isInside, norm, DEFAULTS } from './config.mjs';
import { newSession, reduce, replay, sameCall, deriveStatus, toTimelineItem, isEstimated, mergeSubagents, sessionStats, talkOf, patternsOf } from './state.mjs';
import { usageOf, usageTotal, noUsage, addUsage } from './usage.mjs';
import { ROLES, roleScore } from './public/roles.js';
import { redact, isHiddenPath, maskHidden } from './redact.mjs';
import { STATUS } from './public/status.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const THREE = path.join(HERE, 'node_modules', 'three');
let cfg = loadConfig();
const PORT = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7)) || Number(process.env.PORT) || cfg.port;

const sessions = new Map();
const health = { startedAt: Date.now(), fileState: 'waiting', lastEventAt: null, lastReadAt: null, parseErrors: 0, lastParseError: null, eventsRead: 0, pendingBytes: 0, readError: null, git: null, hooks: null };
let offset = 0;
let partial = '';
let dirty = true;

// ---------- retention (only touches the dashboard's own file) ----------
// Hooks keep appending while this runs: only whole lines are judged, whatever came after them (new events, a line a
// hook is still writing) is read again right before the write and kept as it is, and the reader then starts over -
// the file's bytes moved, so its offset means nothing any more.
// shortcut: a hook that appends in the few ms between that last read and the write is lost; daily files would remove it
function applyRetention() {
  if (cfg.retentionDays < 0 || !fs.existsSync(EVENTS_FILE)) return;
  const text = fs.readFileSync(EVENTS_FILE, 'utf8'), whole = text.slice(0, text.lastIndexOf('\n') + 1);
  const lines = whole.split('\n').filter(Boolean);
  let keep;
  if (cfg.retentionDays === 0) {
    const ended = new Set(lines.map(safeParse).filter((e) => e?.ev === 'SessionEnd').map((e) => e.sid));
    keep = lines.filter((l) => !ended.has(safeParse(l)?.sid));
  } else {
    const cutoff = Date.now() - cfg.retentionDays * 864e5;
    keep = lines.filter((l) => (safeParse(l)?.ts ?? 0) >= cutoff);
  }
  if (keep.length === lines.length) return;
  const rest = fs.readFileSync(EVENTS_FILE).subarray(Buffer.byteLength(whole));
  fs.writeFileSync(EVENTS_FILE, Buffer.concat([Buffer.from(keep.length ? keep.join('\n') + '\n' : ''), rest]));
  offset = 0; partial = ''; sessions.clear(); health.eventsRead = 0; dirty = true;
}
const safeParse = (l) => { try { return JSON.parse(l); } catch { return null; } };

// ---------- event ingestion ----------
function ingest(e) {
  if (!e?.sid || !e.ev || typeof e.ts !== 'number') return;
  let s = sessions.get(e.sid);
  if (!s) { s = newSession(e.sid); sessions.set(e.sid, s); }
  if (s.discovered) delete s.discovered;
  const last = s.events.at(-1);
  if (!last || e.ts >= last.ts) reduce(s, e);
  else sessions.set(e.sid, replay(s, e)); // async hooks can land slightly out of order
  health.lastEventAt = Math.max(health.lastEventAt || 0, e.ts);
  health.eventsRead++;
  dirty = true;
}

function readNew() {
  let st;
  try { st = fs.statSync(EVENTS_FILE); }
  catch (err) {
    if (err.code === 'ENOENT') { health.fileState = 'waiting'; health.readError = null; return; }
    health.fileState = 'disconnected'; health.readError = err.code; dirty = true; return;
  }
  if (st.size < offset) { offset = 0; partial = ''; sessions.clear(); health.eventsRead = 0; } // truncated (clear history)
  health.pendingBytes = st.size - offset;
  if (st.size === offset) { health.fileState = 'ok'; health.lastReadAt = Date.now(); return; }
  try {
    const fd = fs.openSync(EVENTS_FILE, 'r');
    const len = Math.min(st.size - offset, 8 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, offset);
    fs.closeSync(fd);
    offset += len;
    const text = partial + buf.toString('utf8');
    const lines = text.split('\n');
    partial = lines.pop();
    for (const l of lines) {
      if (!l.trim()) continue;
      const e = safeParse(l);
      if (e) ingest(e); else { health.parseErrors++; health.lastParseError = Date.now(); }
    }
    health.fileState = 'ok'; health.readError = null; health.lastReadAt = Date.now();
    health.pendingBytes = st.size - offset;
  } catch (err) {
    health.fileState = 'disconnected'; health.readError = err.code || String(err); dirty = true;
  }
}

// ---------- transcript mtime (metadata only, contents never read) ----------
const mtimes = new Map();
function refreshTranscripts() {
  for (const s of sessions.values()) {
    if (s.endedAt || !s.transcript) continue;
    fs.stat(s.transcript, (err, st) => { if (!err) { if (mtimes.get(s.id) !== st.mtimeMs) dirty = true; mtimes.set(s.id, st.mtimeMs); } });
    scanSubagents(s);
  }
}

// Sub-agents from the transcript folder (<sid>/subagents/): each one's meta.json (agentType + the description the main
// agent gave it, redacted) and its .jsonl's mtime - never the transcripts' contents. See mergeSubagents (state.mjs).
const subFiles = new Map(); // sessionId → Map(agentId → { id, type, desc, startedAt, mtime })
function scanSubagents(s) {
  if (!s.transcript) return;
  const dir = path.join(s.transcript.replace(/\.jsonl$/i, ''), 'subagents');
  const known = subFiles.get(s.id) || new Map();
  subFiles.set(s.id, known);
  let names; try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    const id = /^agent-(.+)\.jsonl$/.exec(n)?.[1]; if (!id) continue;
    let st; try { st = fs.statSync(path.join(dir, n)); } catch { continue; }
    let f = known.get(id);
    if (!f || (!f.type && !f.desc)) { // meta.json can land just after the .jsonl: read again until it's there
      let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(dir, `agent-${id}.meta.json`), 'utf8')); } catch {}
      f = { id, type: meta.agentType || null, desc: meta.description ? redact(String(meta.description)).slice(0, 120) : null, startedAt: st.birthtimeMs || st.mtimeMs, mtime: 0 };
      known.set(id, f); dirty = true;
    }
    if (f.mtime !== st.mtimeMs) { f.mtime = st.mtimeMs; dirty = true; }
  }
}
// the desktop app's name for a session (<sid>/custom-title.json: "Obsidian", "PRD Bengkelin sesuai" ...), read like the
// sub-agents' meta.json; the header card and the session lists show it instead of "folder · id"
const deskTitles = new Map(); // sessionId → { at, title }
function deskTitle(s) {
  if (!s.transcript) return null;
  const c = deskTitles.get(s.id);
  if (c && Date.now() - c.at < 15e3) return c.title;
  let title = null;
  try { title = JSON.parse(fs.readFileSync(path.join(s.transcript.replace(/\.jsonl$/i, ''), 'custom-title.json'), 'utf8')).customTitle || null; } catch {}
  title = title ? redact(String(title)).slice(0, 80) : null;
  deskTitles.set(s.id, { at: Date.now(), title });
  return title;
}
const subsOf = (s) => {
  if (!subFiles.has(s.id)) scanSubagents(s); // ended sessions aren't polled: read once
  return mergeSubagents(s.subagents, subFiles.get(s.id), { ended: !!s.endedAt, runMs: cfg.stalledMinutes * 60e3 });
};
// token use (usage.mjs; Settings readUsage): the session's own transcript, then each sub-agent's (their messages live in
// <sid>/subagents/agent-<id>.jsonl, not in the session's file). null = off or no transcript
function usageFiles(s) {
  if (!cfg.readUsage || !s.transcript) return null;
  const dir = path.join(s.transcript.replace(/\.jsonl$/i, ''), 'subagents');
  return { main: usageOf(s.transcript), subs: subsOf(s).map((a) => ({ a, f: usageOf(path.join(dir, `agent-${a.id}.jsonl`)) })) };
}
const usageView = (t, model) => ({ in: t.in, out: t.out, cw: t.cw, cr: t.cr, cost: t.cost, unpriced: t.unpriced, model: model || null });
// a sub-agent's exchange with its CEO (state.mjs talkOf), redacted again on the way out
const talkView = (s, a) => { const k = talkOf(s.tools.values(), a); return { brief: k.brief ? redact(k.brief) : null, briefId: k.briefId, briefAt: k.briefAt, reply: k.reply ? redact(k.reply) : null }; };

// Sessions already running before hooks existed: find them by Claude's per-project transcript dir.
const encodeDir = (p) => path.resolve(p).replace(/[^A-Za-z0-9]/g, '-').toLowerCase();
function discover() {
  const base = path.join(os.homedir(), '.claude', 'projects');
  let dirs;
  try { dirs = fs.readdirSync(base); } catch { return; }
  const cutoff = Date.now() - cfg.staleMinutes * 60e3;
  for (const d of dirs) {
    const root = cfg.roots.find((r) => d.toLowerCase().startsWith(encodeDir(r.path)));
    if (!root) continue;
    let files;
    try { files = fs.readdirSync(path.join(base, d)).filter((f) => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of files) {
      const sid = f.slice(0, -6);
      if (sessions.has(sid)) continue;
      const fp = path.join(base, d, f);
      let st; try { st = fs.statSync(fp); } catch { continue; }
      if (st.mtimeMs < cutoff) continue;
      const s = newSession(sid);
      Object.assign(s, { discovered: true, transcript: fp, cwd: root.path, startCwd: root.path, startedAt: st.birthtimeMs || st.mtimeMs, lastEventAt: st.mtimeMs });
      sessions.set(sid, s); mtimes.set(sid, st.mtimeMs); dirty = true;
    }
  }
}

// ---------- git (read-only: --no-optional-locks never refreshes the index) ----------
const gitCache = new Map();
const git = (cwd, args) => new Promise((res) => execFile('git', ['--no-optional-locks', '-C', cwd, ...args], { timeout: 4000, maxBuffer: 4 << 20 }, (err, out) => res(err ? null : out.toString())));

async function gitInfo(cwd, withFiles = false) {
  if (!cwd) return null;
  const c = gitCache.get(cwd);
  if (c && Date.now() - c.at < 15e3 && (!withFiles || c.files)) return c;
  if (!fs.existsSync(cwd)) { const v = { at: Date.now(), missing: true }; gitCache.set(cwd, v); return v; }
  const [branch, top, gdir, cdir] = await Promise.all([
    git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']), git(cwd, ['rev-parse', '--show-toplevel']),
    git(cwd, ['rev-parse', '--path-format=absolute', '--git-dir']), git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']),
  ]);
  health.git = branch == null && top == null ? (health.git === 'ok' ? 'ok' : 'unavailable') : 'ok';
  const v = { at: Date.now(), isRepo: top != null, branch: branch?.trim() || null, toplevel: top?.trim() || null,
    worktree: gdir && cdir && top && norm(gdir.trim()) !== norm(cdir.trim()) ? path.basename(top.trim()) : null }; // top: null inside .git/worktrees/x
  if (withFiles && v.isRepo) {
    const [status, numstat] = await Promise.all([git(cwd, ['status', '--porcelain=v1', '-uall']), git(cwd, ['diff', 'HEAD', '--numstat'])]);
    const nums = new Map((numstat || '').split('\n').filter(Boolean).map((l) => { const [a, d, ...p] = l.split('\t'); return [p.join('\t'), { add: +a || 0, del: +d || 0 }]; }));
    v.files = (status || '').split('\n').filter(Boolean).map((l) => {
      const x = l.slice(0, 2); let p = l.slice(3); let from = null;
      if (p.includes(' -> ')) [from, p] = p.split(' -> ');
      const change = x.includes('R') ? 'renamed' : x.includes('D') ? 'deleted' : x.includes('A') || x === '??' ? 'added' : 'modified';
      return { path: path.join(v.toplevel, p), from, change, ...(nums.get(p) || {}), source: 'git' };
    });
  } else if (c?.files) v.files = c.files;
  gitCache.set(cwd, v);
  return v;
}

// ---------- hooks installed? (health only) ----------
function checkHooks() {
  const candidates = [path.join(os.homedir(), '.claude', 'settings.json'), ...cfg.roots.flatMap((r) => [path.join(r.path, '.claude', 'settings.json'), path.join(r.path, '.claude', 'settings.local.json')])];
  const found = candidates.filter((f) => { try { return fs.readFileSync(f, 'utf8').includes('hook.mjs'); } catch { return false; } });
  health.hooks = found.length ? 'installed' : 'missing';
  health.hookFiles = found.map(displayPathRaw);
}

// ---------- privacy-aware views ----------
function displayPathRaw(p) { return cfg.showFullPaths ? p : p.replace(os.homedir(), '~'); }
function displayPath(p) {
  if (!p) return null;
  if (isHiddenPath(p, cfg.hiddenPatterns)) return '[disembunyikan]';
  if (cfg.showFullPaths) return p;
  const root = rootFor(p, cfg);
  if (root) {
    const rel = path.relative(root.path, p).replaceAll('\\', '/');
    return rel ? `${root.label}/${rel}` : root.label;
  }
  return '…/' + path.basename(p);
}

function areaOf(s, gi) {
  const root = rootFor(s.startCwd || s.cwd, cfg) || cfg.roots.find((r) => gi?.toplevel && isInside(gi.toplevel, r.path));
  const base = root?.label || (gi?.worktree ? `worktree:${gi.worktree}` : 'Bengkelin');
  const rel = root && s.startCwd ? path.relative(root.path, s.startCwd).replaceAll('\\', '/').split('/')[0] : '';
  return rel && !rel.startsWith('..') ? `${base}/${isVault(path.join(root.path, rel)) ? 'Vault' : rel}` : base;
}
// an Obsidian vault folder (it has .obsidian) is shown as "Vault" (owner, 2026-10-19: "3d office vault ganti aja namanya jadi vault")
const vaultDirs = new Map(); // ponytail: cached until restart; a folder that becomes a vault later shows its own name till then
function isVault(dir) {
  if (!vaultDirs.has(dir)) vaultDirs.set(dir, fs.existsSync(path.join(dir, '.obsidian')));
  return vaultDirs.get(dir);
}

function view(s) {
  const gi = gitCache.get(s.cwd) || null;
  const activityAt = Math.max(s.lastEventAt, mtimes.get(s.id) || 0);
  const sourceOk = health.fileState !== 'disconnected';
  const status = s.discovered ? 'detected' : deriveStatus(s, Date.now(), cfg, { sourceOk, activityAt });
  const tool = s.lastTool;
  const subs = subsOf(s), uf = usageFiles(s);
  return {
    id: s.id, shortId: s.id.slice(0, 8), role: s.role, parentId: s.parent,
    title: s.title || deskTitle(s) || `${s.startCwd ? path.basename(s.startCwd) + ' · ' : ''}${s.id.slice(0, 6)}`,
    area: areaOf(s, gi), branch: gi?.branch ?? null, worktree: gi?.worktree ?? null, gitMissing: gi?.missing || (gi && !gi.isRepo) || false,
    cwd: displayPath(s.cwd), status, statusSource: s.discovered ? 'unavailable' : isEstimated(status) ? 'derived' : 'explicit',
    discovered: !!s.discovered, attention: STATUS[status].attention,
    startedAt: s.startedAt, lastActivityAt: activityAt, endedAt: s.endedAt, endReason: s.endReason,
    model: s.model || uf?.main.model || null, permissionMode: s.permissionMode, turnStartedAt: s.turn === 'running' ? s.turnStartedAt : null,
    tasks: { total: s.tasks.size, done: [...s.tasks.values()].filter((t) => t.status === 'done').length },
    pending: s.pending && { type: s.pending.type, since: s.pending.since, tool: s.pending.tool || null, cmd: s.pending.cmd ? redact(s.pending.cmd) : null, file: displayPath(s.pending.file), msg: s.pending.msg ? redact(s.pending.msg) : null },
    activity: currentActivity(s, status),
    lastTool: tool && { tool: tool.tool, cmd: tool.cmd ? redact(tool.cmd) : null, file: displayPath(tool.file), kind: tool.kind, status: tool.status, at: tool.endedAt || tool.startedAt },
    errorMsg: s.errorMsg, bgCount: s.bgCount,
    filesChanged: s.files.size, gitChanged: gi?.files?.length ?? null,
    subagents: { total: subs.length, running: subs.filter((x) => x.status === 'running').length },
    patterns: patternsOf(s, Date.now(), cfg).map((p) => ({ ...p, cmd: p.cmd ? redact(p.cmd) : undefined, file: p.file ? displayPath(p.file) : undefined,
      agent: p.aid ? s.subagents.get(p.aid)?.type || null : null })),
    usage: uf && usageView(usageTotal([uf.main, ...uf.subs.map((x) => x.f)]), uf.main.model),
  };
}

function currentActivity(s, status) {
  if (status === 'ended') return 'Sesi telah berakhir'; // not "Sesi berakhir": that is the explorer branch ("Ended sessions")
  if (s.pending?.type === 'permission') return `Menunggu izin${s.pending.tool ? ` untuk ${s.pending.tool}` : ''}`;
  if (s.pending?.type === 'input') return 'Menunggu jawaban pengguna';
  if (s.discovered) return 'Terdeteksi dari transcript — menunggu event hook';
  const running = [...s.tools.values()].filter((a) => a.status === 'running' && !a.aid);
  if (running.length && s.turn === 'running') { const a = running.at(-1); return `${a.tool}${a.cmd ? ` · ${redact(a.cmd)}` : a.file ? ` · ${displayPath(a.file)}` : ''}`; }
  if (s.turn === 'running') return 'Claude sedang menyusun respons';
  if (s.turn === 'background') return `${s.bgCount} tugas latar berjalan`;
  if (s.turn === 'error') return `Error: ${s.errorMsg || 'tanpa detail'}`;
  if (s.turn === 'complete') return 'Turn selesai — menunggu prompt berikutnya';
  return 'Menunggu prompt pertama';
}

function snapshot() {
  const list = [...sessions.values()].map(view).sort((a, b) => STATUS[a.status].priority - STATUS[b.status].priority || b.lastActivityAt - a.lastActivityAt);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const all = [...sessions.values()];
  return {
    now: Date.now(),
    sessions: list,
    counts: {
      active: list.filter((s) => s.status !== 'ended').length,
      attention: list.filter((s) => s.attention).length,
      turnsToday: all.reduce((n, s) => n + s.events.filter((e) => e.ev === 'Stop' && !e.aid && e.ts >= today).length, 0),
      endedToday: all.filter((s) => s.endedAt >= today).length,
    },
    health: { ...health, roots: cfg.roots.map((r) => ({ label: r.label, path: displayPathRaw(r.path), worktreeVerify: !!r.gitCommonDir })) },
    config: publicConfig(),
  };
}

const publicConfig = () => ({ ...cfg, roots: cfg.roots.map((r) => ({ ...r, path: r.path })) });

async function detail(id) {
  const s = sessions.get(id);
  if (!s) return null;
  const gi = await gitInfo(s.cwd, true);
  const v = view(s);
  const claudeFiles = [...s.files.values()].map((f) => ({ path: displayPath(f.path), change: f.change, at: f.at, source: 'claude', tool: f.tool }));
  const claudeSet = new Set([...s.files.keys()].map(norm));
  const gitFiles = (gi?.files || []).map((f) => ({ path: displayPath(f.path), from: f.from ? displayPath(path.join(gi.toplevel, f.from)) : null, change: f.change, add: f.add, del: f.del, source: 'git', byClaude: claudeSet.has(norm(f.path)) }));
  return {
    ...v,
    prompt: s.prompt, lastText: s.lastText,
    timeline: s.events.map(timelineView),
    tools: toolsView(s, 300),
    files: { claude: claudeFiles, git: gitFiles, gitState: gi?.missing ? 'missing-dir' : gi?.isRepo ? 'ok' : gi ? 'not-a-repo' : 'unavailable' },
    subagentList: subsOf(s).map((a) => ({ ...a, ...talkView(s, a) })),
    // a CEO's role sub-sessions: their brief (their prompt) and their answer, for the Conversation tab (storeText)
    kids: [...sessions.values()].filter((x) => x.parent === s.id).map((x) => ({ id: x.id, role: x.role, title: view(x).title,
      prompt: x.prompt ? redact(x.prompt) : null, lastText: x.lastText ? redact(x.lastText) : null, startedAt: x.startedAt, lastActivityAt: x.lastEventAt })),
    tasks: [...s.tasks.values()],
    // the same use per agent: the main agent (aid null), then each sub-agent with any
    usageBy: (() => { const uf = usageFiles(s); return uf && [{ aid: null, ...usageView(usageTotal([uf.main]), uf.main.model) },
      ...uf.subs.map(({ a, f }) => ({ aid: a.id, type: a.type, desc: a.desc, ...usageView(usageTotal([f]), f.model) })).filter((x) => x.in + x.out + x.cw + x.cr)]; })(),
    vault: sessionVault(s),
    canOpen: !!s.cwd && fs.existsSync(s.cwd),
  };
}

// summaries embed the file path: route it through the same privacy rules as every other path (hidden patterns, ~)
const timelineView = (e) => toTimelineItem(e.file ? { ...e, file: displayPath(e.file) } : e);
// the drawer's "Raw" view: every value redacted on its own (running redact over the JSON text broke it - `auth: ok`
// ate a quote), paths shown like everywhere else, the transcript path left out
const rawEvent = (e) => JSON.parse(JSON.stringify({ ...e, file: displayPath(e.file) || undefined, cwd: displayPath(e.cwd) || undefined, tp: undefined }),
  (k, v) => (typeof v === 'string' ? maskHidden(redact(v), cfg.hiddenPatterns) : v));
const toolsView = (s, n) => [...s.tools.values()].reverse().slice(0, n).map((a) => ({ id: a.id, tool: a.tool, cmd: a.cmd ? redact(a.cmd) : null, file: displayPath(a.file), kind: a.kind, status: a.status, startedAt: a.startedAt, endedAt: a.endedAt, dur: a.dur, err: a.err, agent: a.aid ? s.subagents.get(a.aid)?.type || a.aid : null, aid: a.aid || null,
  res: a.res ? redact(a.res) : null, path: a.path ? redact(a.path) : null, q: a.q ? redact(a.q) : null, // res: what the tool returned (hook storeResults)
  text: a.text ? redact(a.text) : null })); // text: what the agent said before it (hook narration, storeText)

// One request for the dock (Terminal/Output/Event Log/Problems) and card extras instead of a detail call per session.
// ---------- what the office furniture shows (3D: whiteboard, kanban, vault, security gate) ----------
// the project's context an agent can pull from the vault: instructions, agent definitions, docs (names only - the
// dashboard never shows their text), plus which of them this session's agents actually read
const ctxCache = new Map();
// Obsidian (owner, 2026-10-18: "vault itu bisa terkoneksi dengan obsidian juga"): the vaults Obsidian knows (its
// obsidian.json) that belong to this root - inside it, or named after it ("Second Brain Bengkelin" for Bengkelin) - and
// their newest notes, by name only like the rest of the vault, each with an obsidian:// link that opens it in the app
const obsReg = { at: 0, vaults: [] };
function obsRegistry() { // every vault Obsidian knows, re-read each minute
  if (Date.now() - obsReg.at > 60e3) {
    obsReg.at = Date.now(); obsReg.vaults = [];
    for (const d of [process.env.APPDATA, path.join(os.homedir(), 'Library', 'Application Support'), process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config')].filter(Boolean)) {
      try { obsReg.vaults = Object.values(JSON.parse(fs.readFileSync(path.join(d, 'obsidian', 'obsidian.json'), 'utf8')).vaults || {}).map((v) => v.path).filter((p) => p && fs.existsSync(p)); break; } catch {}
    }
  }
  return obsReg.vaults;
}
function obsidianVaults(root) {
  const name = (root.label || path.basename(root.path)).toLowerCase();
  return obsRegistry().filter((v) => isInside(v, root.path) || path.basename(v).toLowerCase().includes(name));
}
// what a note is, by its folder (owner, 2026-10-18: the vault cards "ga mencerminkan isinya"): Second Brain Bengkelin keeps
// dev/decisions, features, constraints (keputusan), dev/sessions, bugs (log) and kb/wiki, raw, output (pengetahuan)
const OBS_CATS = [['keputusan', /(?:^|\/)(decisions?|keputusan|constraints?|batasan|features?|fitur|adr)(?:\/|$)/i],
  ['log', /(?:^|\/)(sessions?|sesi|bugs?|logs?|journal|daily|harian)(?:\/|$)/i], ['pengetahuan', /(?:^|\/)(wiki|raw|output|docs?|references?)(?:\/|$)/i]];
// [category, the folder that says so]: 'Bengkelin/dev/decisions' -> ['keputusan', 'decisions']
const obsCat = (rel) => { for (const [c, re] of OBS_CATS) { const m = rel.match(re); if (m) return [c, m[1].toLowerCase()]; } return ['pengetahuan', 'lainnya']; };
function obsidianNotes(vault) { // every note, newest first (mtime), dot folders (.obsidian, .trash) skipped
  const out = []; let seen = 0;
  const walk = (dir, depth) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of ents) {
      if (d.name.startsWith('.') || ++seen > 4000) continue; // ponytail: 4000 entries per vault; raise if a vault outgrows it
      const f = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth > 0) walk(f, depth - 1); }
      else if (/\.md$/i.test(d.name)) { try { const [cat, group] = obsCat(path.relative(vault, dir).replace(/\\/g, '/')); out.push({ f, t: fs.statSync(f).mtimeMs, cat, group }); } catch {} }
    }
  };
  walk(vault, 5);
  return out.sort((a, b) => b.t - a.t);
}
const obsVaultOf = (f, root) => obsidianVaults(root).find((v) => isInside(f, v));
const obsUri = (f) => `obsidian://open?path=${encodeURIComponent(f)}`;
// the session drawer of a session working in an Obsidian vault (its folder is one, or it wrote / read notes of one) - owner,
// 2026-10-18: "Vault notes" showed "npx vitest" and nothing of the vault. What the vault holds by category and folder, the
// notes this session wrote or read, the newest notes; names only, like the rest of the vault
function sessionVault(s) {
  const hidden = (f) => isHiddenPath(f, cfg.hiddenPatterns);
  const reads = [...s.tools.values()].filter((t) => t.file && (t.kind === 'read' || /^(Read|Grep|Glob)$/.test(t.tool)));
  const v = obsRegistry().find((p) => s.cwd && isInside(s.cwd, p)) || obsRegistry().find((p) => [...s.files.keys(), ...reads.map((t) => t.file)].some((f) => isInside(f, p)));
  if (!v || hidden(v)) return null;
  const rel = (f) => path.relative(v, f).replace(/\\/g, '/');
  const notes = obsidianNotes(v).filter((n) => !hidden(n.f)), cats = {}, groups = {};
  for (const n of notes) { cats[n.cat] = (cats[n.cat] || 0) + 1; const g = (groups[n.cat] ||= {}); g[n.group] = (g[n.group] || 0) + 1; }
  const touched = new Map(); // edits win over reads of the same note
  for (const t of reads) if (isInside(t.file, v) && /\.md$/i.test(t.file) && !hidden(t.file)) touched.set(norm(t.file), { f: t.file, change: 'read', at: t.startedAt });
  for (const f of s.files.values()) if (isInside(f.path, v) && /\.md$/i.test(f.path) && !hidden(f.path)) touched.set(norm(f.path), { f: f.path, change: f.change, at: f.at });
  const note = (f, x) => { const [cat, group] = obsCat(rel(path.dirname(f))); return { path: rel(f), cat, group, uri: obsUri(f), ...x }; };
  return { vault: path.basename(v), total: notes.length, cats, groups,
    touched: [...touched.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).map((x) => note(x.f, { change: x.change, at: x.at })),
    newest: notes.slice(0, 8).map((n) => note(n.f, { at: n.t })) };
}
const obsExtra = (f, v) => (v ? { kind: 'obsidian', vault: path.basename(v), uri: `obsidian://open?path=${encodeURIComponent(f)}` } : {});
function contextFiles(s) {
  const root = rootFor(s.startCwd || s.cwd, cfg); if (!root) return [];
  let list = ctxCache.get(root.path);
  if (!list || Date.now() - list.at > 60e3) {
    const out = [], add = (f, kind) => { try { if (out.length < 40) out.push({ file: f, kind, at: fs.statSync(f).mtimeMs }); } catch {} };
    const md = (dir, kind, depth = 1) => { try { for (const d of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, d.name);
      if (d.isFile() && /\.md$/i.test(d.name)) add(f, kind); else if (d.isDirectory() && depth > 1 && !d.name.startsWith('.')) md(f, kind, depth - 1); } } catch {} };
    for (const n of ['CLAUDE.md', 'AGENTS.md', 'README.md']) add(path.join(root.path, n), 'instruksi');
    md(path.join(root.path, '.claude', 'agents'), 'agen');
    md(path.join(root.path, 'docs'), 'dokumen', 2);
    // each Obsidian vault: its true size per category, and the newest notes of each (names only)
    const stats = [];
    for (const v of obsidianVaults(root)) {
      const notes = obsidianNotes(v).filter((n) => !isHiddenPath(n.f, cfg.hiddenPatterns)), cats = {}, groups = {};
      for (const n of notes) {
        const g = (groups[n.cat] ||= {}); g[n.group] = (g[n.group] || 0) + 1;
        if ((cats[n.cat] = (cats[n.cat] || 0) + 1) <= 8) out.push({ file: n.f, vault: v, cat: n.cat, group: n.group, at: n.t });
      }
      stats.push({ vault: path.basename(v), total: notes.length, cats, groups });
    }
    list = { at: Date.now(), files: out, stats }; ctxCache.set(root.path, list);
  }
  // the reads grouped by file once (this ran per listed file × per read, and displayPath per pair: ~1 s for a busy
  // session, on every feed call, blocking the stream)
  const byFile = new Map();
  for (const t of s.tools.values()) if (t.file && (t.kind === 'read' || /^(Read|Grep|Glob)$/.test(t.tool))) {
    const k = norm(t.file); if (!byFile.has(k)) byFile.set(k, { file: t.file, reads: [] });
    byFile.get(k).reads.push({ aid: t.aid || null, at: t.startedAt });
  }
  const seen = (f) => byFile.get(norm(f))?.reads || [];
  const files = list.files.map((x) => ({ path: displayPath(x.file), kind: x.kind, cat: x.cat, group: x.group, at: x.at, reads: seen(x.file), ...obsExtra(x.file, x.vault) }));
  // docs read that aren't in the list (another folder's notes, a spec, an older Obsidian note): out of the vault too
  const listed = new Set(list.files.map((x) => norm(x.file))), shown = new Set(files.map((x) => x.path));
  for (const [k, { file: f, reads }] of byFile) {
    if (!/\.(md|mdx|txt)$/i.test(f) || listed.has(k)) continue;
    const dp = displayPath(f); if (shown.has(dp)) continue; shown.add(dp);
    const v = isHiddenPath(f, cfg.hiddenPatterns) ? null : obsVaultOf(f, root);
    const [cat, group] = v ? obsCat(path.relative(v, path.dirname(f)).replace(/\\/g, '/')) : [];
    files.push({ path: dp, kind: kindOf(f), cat, group, reads, ...obsExtra(f, v) });
  }
  return { files: files.slice(0, 100), stats: list.stats };
}
const kindOf = (f) => /(^|[\\/])(CLAUDE|AGENTS)\.md$/i.test(f) ? 'instruksi' : /[\\/]\.claude[\\/]agents[\\/]/i.test(f) ? 'agen' : /[\\/]memory[\\/]|MEMORY\.md$/i.test(f) ? 'memori' : 'dokumen';
// the security gate: every permission this session asked for, and what came of it
function permissions(s) {
  const asks = s.events.filter((e) => e.ev === 'PermissionRequest' || e.ev === 'PermissionDenied' || (e.ev === 'Notification' && e.ntype === 'permission_prompt'));
  const out = [];
  for (const e of asks) {
    if (e.ev === 'Notification' && out.length) continue; // the prompt for a request already listed (pending below)
    // real requests carry no tool_use_id: the call they asked about is the latest one like it started before them
    if (e.ev === 'PermissionDenied') { const o = out.findLast((x) => (x.tuid ? x.tuid === e.tuid : x.tool && sameCall({ ...x, file: null }, e))); if (o) { o.result = 'denied'; continue; } }
    const tool = (e.tuid && s.tools.get(e.tuid)) || (e.tool && [...s.tools.values()].findLast((a) => sameCall(e, a) && (a.startedAt || 0) <= e.ts));
    out.push({ ts: e.ts, tuid: e.tuid || null, tool: e.tool || null, ch: e.ch, cmd: e.cmd ? redact(e.cmd) : null, file: displayPath(e.file), aid: e.aid || null,
      result: e.ev === 'PermissionDenied' ? 'denied' : tool && ['succeeded', 'failed', 'running'].includes(tool.status) ? 'allowed' : tool?.status === 'denied' ? 'denied' : 'asked' });
  }
  if (s.pending?.type === 'permission' && out.length) out.at(-1).result = 'pending';
  return out.slice(-14).reverse();
}

async function feed(ids) {
  const list = (ids.length ? ids.map((id) => sessions.get(id)) : [...sessions.values()].filter((s) => !s.endedAt)).filter(Boolean).slice(0, 50);
  return Promise.all(list.map(async (s) => {
    const gi = await gitInfo(s.cwd, true);
    const files = gi?.files || [], cx = contextFiles(s);
    return {
      ...view(s), lastText: s.lastText, prompt: s.prompt ? redact(s.prompt) : null, // prompt: a role sub-session's brief (storeText)
      timeline: s.events.slice(-200).map(timelineView),
      tools: toolsView(s, 100),
      // the glass's plan: the tasks made in this turn (a new prompt, a new plan - an earlier turn's tasks mixed into it,
      // 2026-10-18 live demo), else the latest ones
      todos: ((now) => (now.length ? now : [...s.tasks.values()]))([...s.tasks.values()].filter((t) => s.turnStartedAt && t.at >= s.turnStartedAt))
        .slice(-6).map((t) => ({ subject: t.subject, status: t.status })),
      // the main agent's sub-agents (3D office: each gets the robot of its role)
      subagents: subsOf(s).map((a) => ({ id: a.id, type: a.type, desc: a.desc, status: a.status, startedAt: a.startedAt, endedAt: a.endedAt, ...talkView(s, a) })),
      tasks: [...s.tasks.values()].slice(-40).map((t) => ({ id: t.id, subject: t.subject, status: t.status, at: t.at, doneAt: t.doneAt || null, aid: t.aid || null })),
      permissions: permissions(s), context: cx.files, vaults: cx.stats, permissionMode: s.permissionMode,
      git: gi?.isRepo ? { files: files.length, add: files.reduce((n, f) => n + (f.add || 0), 0), del: files.reduce((n, f) => n + (f.del || 0), 0) } : null,
    };
  }));
}

// ---------- reports (Reports page; Agents page: each role's recent jobs) ----------
// The last `days` local days of every session with hook data: totals, per day, per role (a sub-agent counts for the role
// its description matches best; the main agent is the CEO), the most used tools and the most edited files.
function report(days) {
  const now = Date.now(), d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const since = d0.getTime() - (days - 1) * 864e5;
  const rows = [], dayMap = {}, byTool = {}, fileCount = new Map(), subTags = Object.keys(ROLES).filter((t) => t !== 'Gold_Team');
  const roles = Object.fromEntries(Object.entries(ROLES).map(([tag, r]) => [tag, { tag, name: r.name, role: r.role, accent: r.accent, count: 0, workMs: 0, jobs: [], use: noUsage() }]));
  const bestRole = (a) => { let best = null, sc = 0; for (const tag of subTags) { const x = roleScore(tag, { title: a.desc, agentType: a.type }); if (x > sc) { sc = x; best = tag; } } return best; };
  const use = noUsage(), useDay = {}; // token use (readUsage): all, per day; per role in roles[tag].use
  let other = 0;
  for (const s of sessions.values()) {
    if (s.discovered || Math.max(s.endedAt || 0, s.lastEventAt, mtimes.get(s.id) || 0) < since) continue;
    const st = sessionStats(s, since, now), v = view(s), uf = usageFiles(s);
    // a role sub-session's own transcript counts for its role, a main agent's for the CEO, a sub-agent's like its tasks
    if (uf) for (const { f, tag } of [{ f: uf.main, tag: ROLES[s.role] ? s.role : 'Gold_Team' }, ...uf.subs.map(({ a, f }) => ({ f, tag: bestRole(a) }))]) {
      for (const [k, x] of Object.entries(f.days)) if (+k >= since) { addUsage(use, x); addUsage((useDay[k] ||= noUsage()), x); if (tag) addUsage(roles[tag].use, x); }
    }
    const subs = subsOf(s).filter((a) => (a.endedAt || a.startedAt || now) >= since);
    for (const a of subs) {
      const best = bestRole(a);
      if (!best) { other++; continue; }
      const r = roles[best]; r.count++;
      if (a.startedAt && a.endedAt) r.workMs += Math.max(0, a.endedAt - a.startedAt);
      if (a.desc) r.jobs.push({ desc: a.desc, at: a.endedAt || a.startedAt || 0, sid: s.id });
    }
    // a role sub-session (a CEO's Cyan, Red ...) counts for its own role, the main agent of any other session for Gold
    if (st.prompts) { const r = roles[ROLES[s.role] ? s.role : 'Gold_Team']; r.count++; r.workMs += st.workMs; }
    for (const f of s.files.values()) if (f.at >= since && !isHiddenPath(f.path, cfg.hiddenPatterns)) fileCount.set(f.path, (fileCount.get(f.path) || 0) + 1);
    for (const [k, d] of Object.entries(st.days)) { const t = (dayMap[k] ||= { prompts: 0, tools: 0, failed: 0, workMs: 0, sessions: 0 }); for (const x of ['prompts', 'tools', 'failed', 'workMs']) t[x] += d[x]; t.sessions++; }
    for (const [k, n] of Object.entries(st.byTool)) byTool[k] = (byTool[k] || 0) + n;
    rows.push({ id: s.id, title: v.title, area: v.area, status: v.status, startedAt: s.startedAt, endedAt: s.endedAt, lastActivityAt: v.lastActivityAt,
      workMs: st.workMs, prompts: st.prompts, tools: st.tools, failed: st.failed, asks: st.asks, denied: st.denied, subs: subs.length,
      files: [...s.files.values()].filter((f) => f.at >= since).length });
  }
  for (const r of Object.values(roles)) r.jobs = r.jobs.sort((a, b) => b.at - a.at).slice(0, 4);
  const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
  return {
    days, since, retentionDays: cfg.retentionDays,
    totals: { sessions: rows.length, workMs: sum('workMs'), prompts: sum('prompts'), tools: sum('tools'), failed: sum('failed'), asks: sum('asks'),
      denied: sum('denied'), subs: sum('subs'), files: fileCount.size, use: cfg.readUsage ? use : null },
    perDay: Array.from({ length: days }, (_, i) => { const k = since + i * 864e5; return { day: k, ...(dayMap[k] || { prompts: 0, tools: 0, failed: 0, workMs: 0, sessions: 0 }), use: useDay[k] || null }; }),
    roles: Object.values(roles), otherSubs: other,
    topTools: Object.entries(byTool).sort((a, b) => b[1] - a[1]).slice(0, 8),
    topFiles: [...fileCount].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([f, n]) => [displayPath(f), n]),
    sessions: rows.sort((a, b) => (b.endedAt || b.lastActivityAt) - (a.endedAt || a.lastActivityAt)),
  };
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const clients = new Set();

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function serveFile(req, res, base, rel) {
  const fp = path.resolve(base, '.' + path.posix.normalize('/' + rel));
  if (!fp.startsWith(base)) return send(res, 403, { error: 'forbidden' });
  fs.stat(fp, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'not found' });
    // revalidated every time, so a fresh Blender export shows up immediately; unchanged files answer 304
    const lm = new Date(Math.floor(st.mtimeMs / 1000) * 1000).toUTCString();
    if (req.headers['if-modified-since'] === lm) { res.writeHead(304, { 'Last-Modified': lm, 'Cache-Control': 'no-cache' }); return res.end(); }
    // streamed: office.glb is ~600 MB of full-quality assets
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Content-Length': st.size, 'Last-Modified': lm, 'Cache-Control': 'no-cache' });
    fs.createReadStream(fp).on('error', () => res.destroy()).pipe(res); // gone since the stat (a Blender re-export): drop this reply, not the server
  });
}

const readBody = (req) => new Promise((res, rej) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e5) req.destroy(); }); req.on('end', () => { try { res(JSON.parse(b || '{}')); } catch (e) { rej(e); } }); });

function openTarget(s, target) {
  const cwd = s.cwd;
  const opts = { cwd, detached: true, stdio: 'ignore' };
  if (process.platform === 'win32') {
    if (target === 'folder') return spawn('explorer.exe', [cwd], opts).unref();
    const wt = spawn('wt.exe', ['-d', cwd], opts);
    wt.on('error', () => spawn('cmd.exe', ['/c', 'start', '', 'cmd.exe', '/k'], opts).unref());
    return wt.unref();
  }
  if (process.platform === 'darwin') return spawn('open', target === 'folder' ? [cwd] : ['-a', 'Terminal', cwd], opts).unref();
  return spawn(target === 'folder' ? 'xdg-open' : 'x-terminal-emulator', target === 'folder' ? [cwd] : [], opts).unref();
}

function updateConfig(body) {
  const next = { ...cfg };
  const num = (k, min, max) => { if (body[k] != null) { const v = Number(body[k]); if (Number.isFinite(v) && v >= min && v <= max) next[k] = v; } };
  num('idleMinutes', 1, 1440); num('stalledMinutes', 1, 1440); num('staleMinutes', 1, 10080); num('retentionDays', -1, 365);
  num('testFailRepeat', 2, 50); num('editRepeat', 2, 200); num('waitMinutes', 1, 1440);
  if (['metadata', 'commands'].includes(body.privacyMode)) next.privacyMode = body.privacyMode;
  if (typeof body.storeText === 'boolean') next.storeText = body.storeText;
  if (typeof body.storeResults === 'boolean') next.storeResults = body.storeResults;
  if (typeof body.readUsage === 'boolean') next.readUsage = body.readUsage;
  if (typeof body.showFullPaths === 'boolean') next.showFullPaths = body.showFullPaths;
  if (Array.isArray(body.hiddenPatterns)) next.hiddenPatterns = body.hiddenPatterns.filter((p) => typeof p === 'string' && p.trim()).map((p) => p.trim()).slice(0, 100);
  if (Array.isArray(body.mutedAreas)) next.mutedAreas = body.mutedAreas.filter((p) => typeof p === 'string').slice(0, 100);
  if (body.notify && typeof body.notify === 'object') next.notify = Object.fromEntries(Object.keys(DEFAULTS.notify).map((k) => [k, body.notify[k] ?? cfg.notify[k]]).map(([k, v]) => [k, !!v]));
  if (body.view3d && typeof body.view3d === 'object') next.view3d = { enabled: !!(body.view3d.enabled ?? cfg.view3d.enabled), quality: ['high', 'low'].includes(body.view3d.quality) ? body.view3d.quality : cfg.view3d.quality, animations: !!(body.view3d.animations ?? cfg.view3d.animations),
    robotFinish: ['gloss', 'metal'].includes(body.view3d.robotFinish) ? body.view3d.robotFinish : cfg.view3d.robotFinish,
    floorFinish: ['gloss', 'metal'].includes(body.view3d.floorFinish) ? body.view3d.floorFinish : cfg.view3d.floorFinish };
  if (Array.isArray(body.roots)) next.roots = body.roots.filter((r) => r && typeof r.path === 'string' && fs.existsSync(r.path)).map((r) => ({ path: path.resolve(r.path), label: String(r.label || path.basename(r.path)).slice(0, 40), ...(r.gitCommonDir ? { gitCommonDir: String(r.gitCommonDir) } : {}) }));
  cfg = next; saveConfig(cfg); dirty = true;
}

const server = http.createServer(async (req, res) => {
  // loopback only + DNS-rebinding guard
  const host = (req.headers.host || '').toLowerCase();
  if (!new RegExp(`^(127\\.0\\.0\\.1|localhost|\\[::1\\]):${server.address()?.port}$`).test(host)) return send(res, 421, { error: 'bad host' });
  const url = new URL(req.url, `http://${host}`);
  const p = url.pathname;
  try {
    if (req.method === 'POST') {
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(origin)) return send(res, 403, { error: 'bad origin' });
      if (!String(req.headers['content-type']).startsWith('application/json')) return send(res, 415, { error: 'json only' });
      const body = await readBody(req);
      if (p === '/api/open') {
        const s = sessions.get(body.id);
        if (!s?.cwd || !fs.existsSync(s.cwd)) return send(res, 404, { error: 'Folder sesi tidak tersedia' });
        if (!['folder', 'terminal'].includes(body.target)) return send(res, 400, { error: 'target' });
        openTarget(s, body.target); return send(res, 200, { ok: true });
      }
      if (p === '/api/config') { updateConfig(body); return send(res, 200, publicConfig()); }
      if (p === '/api/clear-history') {
        if (fs.existsSync(EVENTS_FILE)) fs.writeFileSync(EVENTS_FILE, '');
        sessions.clear(); offset = 0; partial = ''; health.eventsRead = 0; dirty = true; return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'not found' });
    }
    if (p === '/api/state') return send(res, 200, snapshot());
    if (p === '/api/feed') return send(res, 200, await feed((url.searchParams.get('ids') || '').split(',').filter(Boolean)));
    if (p === '/api/report') return send(res, 200, report(Math.min(90, Math.max(1, Number(url.searchParams.get('days')) || 7))));
    if (p === '/api/stream') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
      clients.add(res); req.on('close', () => clients.delete(res));
      return;
    }
    let m;
    if ((m = p.match(/^\/api\/session\/([\w-]+)$/))) { const d = await detail(m[1]); return d ? send(res, 200, d) : send(res, 404, { error: 'not found' }); }
    if ((m = p.match(/^\/api\/session\/([\w-]+)\/raw$/))) { const s = sessions.get(m[1]); return s ? send(res, 200, s.events.map(rawEvent)) : send(res, 404, {}); }
    if (p.startsWith('/vendor/three/')) return serveFile(req, res, THREE, p.slice('/vendor/three/'.length));
    return serveFile(req, res, PUBLIC, p === '/' ? 'index.html' : p);
  } catch (err) {
    send(res, 500, { error: 'internal' });
  }
});

function broadcast() {
  if (!clients.size) return;
  const msg = `data: ${JSON.stringify(snapshot())}\n\n`;
  for (const c of clients) c.write(msg);
}

// `node server.mjs` / npm start runs it; test.mjs imports the module (in a child process with its own data dir) and calls
// start(0) for a free port. A failed git call is only a missing branch name, never a crash (Node exits on an unhandled one)
export function start(port = PORT) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  applyRetention();
  readNew();
  discover();
  checkHooks();
  const git1 = (s) => gitInfo(s.cwd).catch(() => {});
  setInterval(readNew, 400);
  setInterval(() => { refreshTranscripts(); discover(); checkHooks(); }, 5000);
  setInterval(() => { for (const s of sessions.values()) if (!s.endedAt) git1(s); }, 15000);
  setInterval(() => { if (dirty) { dirty = false; broadcast(); } }, 300);
  setInterval(broadcast, 5000); // time-based statuses (idle/stalled) move without new events
  setInterval(applyRetention, 3600e3);
  for (const s of sessions.values()) git1(s);
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => {
    console.log(`Bengkelin Monitor → http://127.0.0.1:${server.address().port}`);
    if (!cfg.roots.length) console.log('Belum ada root Bengkelin. Jalankan: node setup.mjs <path-root-bengkelin>');
    ok(server);
  }));
}
export { sessions, readNew, applyRetention, ingest, permissions, report };
if (process.argv[1] && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url))) start(); // norm: c: vs C:, \ vs /

#!/usr/bin/env node
// Usage:
//   node setup.mjs <bengkelin-root> [--label Bengkelin] [--settings user|project|local]
//   node setup.mjs --uninstall [--settings user|project|local] [<bengkelin-root>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig, saveConfig, norm } from './config.mjs';

const HOOK = path.join(path.dirname(fileURLToPath(import.meta.url)), 'hook.mjs');
const EVENTS = {
  SessionStart: false, SessionEnd: false, UserPromptSubmit: false, PermissionRequest: false, PermissionDenied: false,
  Notification: false, Stop: false, StopFailure: false, SubagentStart: false, SubagentStop: false,
  TaskCreated: false, TaskCompleted: false,
  // high-frequency tool events run in the background so Claude is never slowed (NFR-05)
  PreToolUse: true, PostToolUse: true, PostToolUseFailure: true,
};

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const uninstall = argv.includes('--uninstall') && argv.splice(argv.indexOf('--uninstall'), 1);
const scope = flag('--settings') || 'user';
const label = flag('--label');
const root = argv[0] && path.resolve(argv[0]);

const settingsFile = scope === 'user' ? path.join(os.homedir(), '.claude', 'settings.json')
  : path.join(root || process.cwd(), '.claude', scope === 'local' ? 'settings.local.json' : 'settings.json');

const isOurs = (h) => (h.command || '').includes('hook.mjs') || (h.args || []).some((a) => String(a).includes('hook.mjs'));

let settings = {};
if (fs.existsSync(settingsFile)) {
  settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  fs.copyFileSync(settingsFile, settingsFile + '.bak-bengkelin-monitor');
}
settings.hooks ||= {};
for (const ev of Object.keys(EVENTS)) {
  const groups = (settings.hooks[ev] || []).map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) })).filter((g) => g.hooks.length);
  if (!uninstall) groups.push({ hooks: [{ type: 'command', command: 'node', args: [HOOK], ...(EVENTS[ev] ? { async: true } : { timeout: 5 }) }] });
  if (groups.length) settings.hooks[ev] = groups; else delete settings.hooks[ev];
}
if (!Object.keys(settings.hooks).length) delete settings.hooks;
fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2) + '\n');
console.log(`${uninstall ? 'Hooks dilepas dari' : 'Hooks dipasang di'} ${settingsFile}`);

if (!uninstall && root) {
  if (!fs.existsSync(root)) { console.error(`Root tidak ditemukan: ${root}`); process.exit(1); }
  let gitCommonDir = null;
  try { gitCommonDir = execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
  const cfg = loadConfig();
  cfg.roots = cfg.roots.filter((r) => norm(r.path) !== norm(root));
  cfg.roots.push({ path: root, label: label || path.basename(root), ...(gitCommonDir ? { gitCommonDir } : {}) });
  saveConfig(cfg);
  console.log(`Root Bengkelin: ${root}${gitCommonDir ? ` (worktree diverifikasi lewat ${gitCommonDir})` : ' (bukan repo git — worktree tidak bisa diverifikasi)'}`);
}
console.log('Sesi Claude Code baru akan terpantau. Sesi yang sudah jalan perlu /hooks reload atau restart agar hook aktif.');

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argDir = process.argv.find((a) => a.startsWith('--data-dir='))?.slice('--data-dir='.length);
export const DATA_DIR = argDir || process.env.BENGKELIN_MONITOR_DIR || path.join(os.homedir(), '.bengkelin-monitor');
export const EVENTS_FILE = path.join(DATA_DIR, 'events.jsonl');
export const ALLOW_FILE = path.join(DATA_DIR, 'allowed-sessions.txt');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

export const DEFAULTS = {
  // { path, label, gitCommonDir? } — gitCommonDir lets worktrees outside `path` be verified.
  roots: [],
  privacyMode: 'metadata', // 'metadata' | 'commands' (redacted command lines + notification text)
  storeText: false, // prompt + last assistant message (redacted) — off by default per PRD
  readUsage: false, // token use + API-price estimate from the transcripts' usage numbers only, never their text (usage.mjs)
  storeResults: true, // redacted summaries of what web / MCP / command / sub-agent tools returned, for the 3D glass (owner, 2026-10-18); never file contents
  idleMinutes: 5,
  stalledMinutes: 10,
  staleMinutes: 60,
  // problem patterns (state.mjs patternsOf): same test failing N runs in a row, same file edited N times by one agent
  // in a turn, a permission waiting more than N minutes
  testFailRepeat: 3,
  editRepeat: 6,
  waitMinutes: 10,
  retentionDays: 7, // 0 = only active sessions, -1 = manual
  hiddenPatterns: ['.env', '.env.*', '*.pem', '*.key', 'id_rsa*', '**/secrets/**', '*.p12', '*.pfx'],
  showFullPaths: false,
  notify: { permission: true, input: true, error: true, stale: true, stalled: true, turnComplete: false, ended: false, disconnected: true },
  mutedAreas: [],
  view3d: { enabled: true, quality: 'high', animations: true, robotFinish: 'gloss', floorFinish: 'gloss' },
  port: 4737,
};

export function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8').replace(/^﻿/, ''));
    return { ...DEFAULTS, ...raw, notify: { ...DEFAULTS.notify, ...raw.notify }, view3d: { ...DEFAULTS.view3d, ...raw.view3d } };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveConfig(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

export const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase().replaceAll('\\', '/');

export function isInside(child, parent) {
  const c = norm(child), p = norm(parent);
  return c === p || c.startsWith(p + '/');
}

export function rootFor(cwd, cfg) {
  return cfg.roots.find((r) => cwd && isInside(cwd, r.path)) || null;
}

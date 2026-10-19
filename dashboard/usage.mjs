// Token use and its API-price estimate, from Claude Code transcripts (owner, 2026-10-19: "Token dan biaya per sesi/role").
// Hooks don't report it, so this reads each transcript line that carries an API message's `usage` and keeps only its
// numbers - model, token counts, the day -; the text around them is never kept or sent. Only when Settings →
// "Baca angka pemakaian" (readUsage) is on.
import fs from 'node:fs';

// $ per million tokens, Anthropic API list prices (2026-10): [input, output, cache read]; cache writes cost 1.25× input
// (5 min) or 2× input (1 h). A model missing here counts its tokens, not a price
export const PRICES = {
  'claude-fable-5-1': [10, 50, 0.25], 'claude-mythos-5-1': [10, 50, 0.25], 'claude-fable-5': [10, 50, 1], 'claude-mythos-5': [10, 50, 1],
  'claude-opus-5-5': [4, 20, 0.2], 'claude-opus-5': [5, 25, 0.5], 'claude-opus-4-8': [5, 25, 0.5], 'claude-opus-4-7': [5, 25, 0.5], 'claude-opus-4-6': [5, 25, 0.5],
  'claude-sonnet-5-5': [2, 10, 0.2], 'claude-sonnet-5': [2, 10, 0.2], 'claude-sonnet-4-6': [3, 15, 0.3],
  'claude-haiku-5-5': [0.1, 0.5, 0.01], 'claude-haiku-4-5': [1, 5, 0.1],
};
const HAIKU_LONG = [0.5, 2.5, 0.05]; // Haiku 5.5 when the prompt is over 100K tokens
const FAST = { 'claude-opus-5-5': 2, 'claude-opus-5': 2 }; // fast mode (/fast) price multiplier; other models: no price

const modelId = (m) => String(m || '').replace(/\[.*\]$/, '').replace(/-\d{8}$/, ''); // claude-haiku-4-5-20251001, claude-opus-5-5[1m]
export function costOf(model, u) {
  const id = modelId(model), cw = u.cache_creation_input_tokens || 0, cr = u.cache_read_input_tokens || 0, inp = u.input_tokens || 0;
  let p = PRICES[id];
  if (!p) return null;
  if (id === 'claude-haiku-5-5' && inp + cw + cr > 100e3) p = HAIKU_LONG;
  const k = u.speed === 'fast' ? FAST[id] : 1;
  if (!k) return null;
  const w1h = u.cache_creation?.ephemeral_1h_input_tokens || 0;
  return (k * (inp * p[0] + (u.output_tokens || 0) * p[1] + cr * p[2] + (cw - w1h) * p[0] * 1.25 + w1h * p[0] * 2)) / 1e6;
}

export const noUsage = () => ({ in: 0, out: 0, cw: 0, cr: 0, cost: 0, unpriced: 0 });
export const addUsage = (t, x, sign = 1) => { for (const k of ['in', 'out', 'cw', 'cr', 'cost', 'unpriced']) t[k] += sign * x[k]; return t; };
const dayOf = (ts) => new Date(ts).setHours(0, 0, 0, 0);

// one transcript, read on from where it stopped last time (a message split over several lines - one per content block -
// counts once, its last usage wins)
const files = new Map(); // path → { offset, rest, at, msgs: Map(id → { day, t }), days: { day → totals }, model }
export function usageOf(file, now = Date.now()) {
  let f = files.get(file);
  if (!f) files.set(file, (f = { offset: 0, rest: '', at: -Infinity, msgs: new Map(), days: {}, model: null }));
  if (now - f.at < 2000) return f; // checked a moment ago
  f.at = now;
  let size; try { size = fs.statSync(file).size; } catch { return f; }
  if (size < f.offset) Object.assign(f, { offset: 0, rest: '', msgs: new Map(), days: {}, model: null }); // rewritten
  if (size === f.offset) return f;
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return f; } // gone or locked since the stat: try again next time
  try {
    const buf = Buffer.alloc(Math.min(size - f.offset, 8 << 20));
    while (f.offset < size) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - f.offset), f.offset);
      if (!n) break;
      f.offset += n;
      const lines = (f.rest + buf.toString('utf8', 0, n)).split('\n');
      f.rest = lines.pop();
      for (const l of lines) if (l.includes('"usage"')) take(f, l);
    }
  } finally { fs.closeSync(fd); }
  return f;
}
function take(f, line) {
  let j; try { j = JSON.parse(line); } catch { return; }
  const m = j.message, u = m?.usage;
  if (!u || !m.id || m.model === '<synthetic>') return;
  const cost = costOf(m.model, u), day = dayOf(Date.parse(j.timestamp) || Date.now());
  const t = { in: u.input_tokens || 0, out: u.output_tokens || 0, cw: u.cache_creation_input_tokens || 0, cr: u.cache_read_input_tokens || 0, cost: cost || 0, unpriced: cost == null ? 1 : 0 };
  const old = f.msgs.get(m.id);
  if (old) addUsage(f.days[old.day], old.t, -1);
  f.msgs.set(m.id, { day, t });
  addUsage((f.days[day] ||= noUsage()), t);
  f.model = modelId(m.model) || f.model;
}

// the totals of some transcripts, from `since` (a local day start) on; `model` = the last one seen
export function usageTotal(list, since = 0) {
  const t = noUsage();
  for (const f of list) for (const [d, x] of Object.entries(f.days)) if (+d >= since) addUsage(t, x);
  return t;
}

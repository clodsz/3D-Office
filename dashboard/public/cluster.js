// SAMS "work on the glass", one cluster per agent, laid out and animated by the agent's role (owner, 2026-10-17:
// "tampilan monitornya harus persis seperti ini … setiap monitor memiliki animasi sendiri dan tampilan yang berbeda
// tergantung role"). Reverse-engineered from samsai.co - see 3D Office Vault/dev/features/monitor-holo-per-role.md:
//   - thick glass cards painted on 768 px canvases (palette, Urbanist type, icon tiles, eyebrows, badges, module rows),
//     typed in glyph by glyph through a rank texture (62.5 chars/s after 240 ms) with a caret,
//   - cards arrive as rotating 12x8 tiles, the glass side walls assemble after them, one diagonal glint, a light
//     running round an active card, three thinking dots, a sweep on waiting pills,
//   - SAMS layout: HUD pills on top, the agent-update card in front, module cards stacked on the right, reports behind,
//     small pills below, "Earlier" pills in a row; the front card moves by the role's family choreography.
// Every card shows real session data (/api/feed); where a role has nothing yet the card says so instead of inventing.
import * as THREE from 'three';
import { STATUS } from './status.js';
import { t, tr, locale } from './i18n.js';

// metres per cluster unit (SAMS 0.362·1.05 = 0.42, then 0.52: both "kekecilan", owner 2026-10-18). Desks are 1.9 m
// apart: the one full glass (~2.55 units, see layout) is 1.5 m, every other agent's status pills 1.3 m
const U = 0.6;
export const GLASS_BACK = 0.22128 / 0.36238 * U;       // beyond the desk's middle (samsai Ml(e): scale .36238e, back .22128e)
export const SAMS_SCALE = U / (0.36238 * 1.05);        // our glass / SAMS's, for its desk camera rig (office3d)
export const WORK_Y = 0.08 * U;                        // the agent update's centre over the glass origin (layout, at rest)
const CW = 768;                      // canvas width of a card (pills: 1536 for sharp text on a thin strip)
const FONT = 'Urbanist, "Segoe UI", system-ui, sans-serif', MONO = 'ui-monospace, "Cascadia Code", Consolas, monospace';
const fnt = (w, s, mono) => `${w} ${s}px ${mono ? MONO : FONT}`;
const K = { title: '#1b2027', ink: '#262c35', body: '#3a424d', muted: '#6a7280', faint: '#9aa1ab', hair: 'rgba(27,32,39,.12)',
  tile: '#ebeef2', tileStroke: '#2a313b', well: 'rgba(27,32,39,.045)', live: '#1f9d68', liveText: '#137248',
  liveBg: 'rgba(31,157,104,.12)', amber: '#a86400', amberBg: 'rgba(214,140,20,.15)', red: '#c23f2c', redBg: 'rgba(200,65,45,.11)',
  add: '#1d8a56', del: '#c23f2c', addBg: 'rgba(31,143,90,.10)', delBg: 'rgba(200,65,45,.085)', idleBg: 'rgba(27,32,39,.065)' };
const T = { bg: '#161a20', head: '#1f242b', text: '#eef1f4', prompt: '#6fdca0', out: '#b9c1cb', fail: '#ff9d8b', muted: '#8c95a1',
  tile: '#2a3039', liveBg: 'rgba(111,220,160,.15)', liveText: '#8de6b6', failBg: 'rgba(255,157,139,.16)', failText: '#ffb3a5',
  idleBg: 'rgba(255,255,255,.08)', idleText: '#c4cbd4' };
const MOD = { head: 72, bar: 22, row: 56, foot: 46, end: 18 };   // SAMS module card metrics (px)

// lucide icons (MIT), the set SAMS draws in its tiles
const L = (...d) => d;
const ICON = {
  terminal: L('m4 17 6-6-6-6', 'M12 19h8'), edit: L('M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'),
  search: L('M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16', 'm21 21-4.3-4.3'), read: L('M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M16 13H8', 'M16 17H8', 'M10 9H8'),
  globe: L('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20', 'M2 12h20', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z'),
  verify: L('M22 11.08V12a10 10 0 1 1-5.93-9.14', 'm9 11 3 3L22 4'),
  handoff: L('M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'),
  report: L('M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z'),
  alert: L('m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'),
  plan: L('m3 17 2 2 4-4', 'm3 7 2 2 4-4', 'M13 6h8', 'M13 12h8', 'M13 18h8'),
  history: L('M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 7v5l4 2'),
  files: L('M20 7h-3a2 2 0 0 1-2-2V2', 'M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z', 'M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8'),
  steps: L('M22 12h-4l-3 9L9 3l-3 9H2'), hash: L('M4 9h16', 'M4 15h16', 'M10 3 8 21', 'M16 3l-2 18'),
  check: L('M20 6 9 17l-5-5'), plus: L('M5 12h14', 'M12 5v14'), minus: L('M5 12h14'), open: L('M7 7h10v10', 'M7 17 17 7'),
  clock: L('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20', 'M12 6v6l4 2'), branch: L('M6 3v12', 'M18 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6', 'M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6', 'M18 9a9 9 0 0 1-9 9'),
  message: L('M7.9 20A9 9 0 1 0 4 16.1L2 22Z'), card: L('M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2', 'M2 10h20', 'M6 15h4'),
  layers: L('m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z', 'm22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65', 'm22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65'),
  flask: L('M10 2v7.53a2 2 0 0 1-.21.9L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.07-10.13A2 2 0 0 1 14 9.53V2', 'M8.5 2h7', 'M7 16h10'),
  bug: L('m8 2 1.88 1.88', 'M14.12 3.88 16 2', 'M9 7.13v-1a3 3 0 1 1 6 0v1', 'M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6', 'M12 20v-9', 'M6 13H2', 'M22 13h-4'),
  code: L('m16 18 6-6-6-6', 'm8 6-6 6 6 6'), chart: L('M3 3v18h18', 'M18 17V9', 'M13 17V5', 'M8 17v-3'),
  shield: L('M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z'),
  database: L('M12 2c5 0 9 1.34 9 3s-4 3-9 3-9-1.34-9-3 4-3 9-3', 'M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5', 'M3 12c0 1.66 4 3 9 3s9-1.34 9-3'),
  headset: L('M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3'),
  package: L('m7.5 4.27 9 5.15', 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z', 'm3.3 7 8.7 5 8.7-5', 'M12 22V12'),
  crown: L('M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z', 'M5 21h14'),
  // the page's browser chrome and review cards
  lock: L('M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2', 'M7 11V7a5 5 0 0 1 10 0v4'), back: L('m15 18-6-6 6-6'), fwd: L('m9 18 6-6-6-6'),
  reload: L('M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'), user: L('M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2', 'M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8'),
  star: L('M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z'),
};
const PATHS = {};
function icon(x, name, px, py, size, color, lw = 2) {
  const d = ICON[name]; if (!d) return;
  x.save(); x.translate(px, py); x.scale(size / 24, size / 24);
  Object.assign(x, { strokeStyle: color, lineWidth: lw, lineCap: 'round', lineJoin: 'round' });
  for (const p of d) x.stroke(PATHS[p] ||= new Path2D(p));
  x.restore();
}
const STAR_ON = '#e8a317';
function stars(x, px, py, size, n) { // five rating stars, n of them filled
  for (let i = 0; i < 5; i++) {
    x.save(); x.translate(px + i * size * 1.12, py); x.scale(size / 24, size / 24);
    x.fillStyle = n != null && i < Math.round(n) ? STAR_ON : 'rgba(27,32,39,.14)'; x.fill(PATHS[ICON.star[0]] ||= new Path2D(ICON.star[0])); x.restore();
  }
  return px + 5 * size * 1.12;
}

// ---------- roles (owner's team; robot = role): roles.js ----------
import { ROLES, roleOf, roleScore, pairRoles } from './roles.js';
export { roleOf, roleScore, pairRoles };

// ---------- painters ----------
const fit = (x, s, w) => { s = String(s ?? ''); if (x.measureText(s).width <= w) return s; while (s && x.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; };
function lines(x, s, w, n) {
  const out = []; let line = '';
  for (const word of String(s ?? '').split(/\s+/).filter(Boolean)) {
    const t = line ? line + ' ' + word : word;
    if (x.measureText(t).width <= w) { line = t; continue; }
    if (line) out.push(line);
    line = word;
    if (out.length === n) break;
  }
  if (out.length < n && line) out.push(line);
  const all = out.join(' ').length < String(s ?? '').trim().length;
  return out.slice(0, n).map((l, i, a) => fit(x, i === a.length - 1 && all ? l + '…' : l, w));
}
const spaced = (x, s, px, py, gap) => { for (const ch of String(s)) { x.fillText(ch, px, py); px += x.measureText(ch).width + gap; } return px; };

// a card canvas plus its rank canvas: every typed glyph gets the next ordinal (R + G·256), the shader reveals by ordinal
class Paint {
  constructor(w, h) {
    this.w = w; this.h = Math.max(8, Math.round(h));
    this.c = Object.assign(document.createElement('canvas'), { width: w, height: this.h });
    this.r = Object.assign(document.createElement('canvas'), { width: w, height: this.h });
    this.x = this.c.getContext('2d'); this.rx = this.r.getContext('2d');
    this.rx.fillStyle = '#000'; this.rx.fillRect(0, 0, w, this.h);
    this.n = 0;
  }
  type(s, px, py, font, color, maxW, size) {
    const x = this.x; x.font = font; x.fillStyle = color;
    for (const ch of fit(x, s, maxW)) {
      const w = x.measureText(ch).width;
      if (ch.trim()) { this.n++; this.rx.fillStyle = `rgb(${this.n & 255},${(this.n >> 8) & 255},0)`; this.rx.fillRect(px, py - size, w + 1, size * 1.32); }
      x.fillText(ch, px, py); px += w;
    }
    return px;
  }
}
const tile = (x, px, py, s, name, { bg = K.tile, stroke = K.tileStroke } = {}) => {
  x.fillStyle = bg; x.beginPath(); x.roundRect(px, py, s, s, s * 0.28); x.fill(); icon(x, name, px + s * 0.22, py + s * 0.22, s * 0.56, stroke, 2.1);
};
// status badge (SAMS ho): returns its left edge
function badge(x, right, top, h, text, tone = 'idle', dark = false) {
  const [bg, fg, dot] = (dark ? { live: [T.liveBg, T.liveText, T.liveText], fail: [T.failBg, T.failText, T.failText], warn: [T.failBg, T.failText, T.failText], idle: [T.idleBg, T.idleText, null] }
    : { live: [K.liveBg, K.liveText, K.live], fail: [K.redBg, K.red, K.red], warn: [K.amberBg, K.amber, K.amber], idle: [K.idleBg, K.body, null] })[tone];
  const fs = Math.round(h * 0.5); x.font = fnt(650, fs);
  const tw = x.measureText(text).width, pad = h * 0.42, dw = dot ? h * 0.42 : 0, w = tw + pad * 2 + dw, left = right - w;
  x.fillStyle = bg; x.beginPath(); x.roundRect(left, top, w, h, h / 2); x.fill();
  if (dot) { x.fillStyle = dot; x.beginPath(); x.arc(left + pad + h * 0.1, top + h / 2, h * 0.13, 0, 7); x.fill(); }
  x.fillStyle = fg; x.fillText(text, left + pad + dw, top + h / 2 + fs * 0.36);
  return left;
}

// pill sizes in cluster units (SAMS: HUD 1.52/.62 x .09, Earlier .46 x .085, component (.38 + .009/char) x .075)
const pillText = (c) => c.text || (c.segments || []).map((g) => (g.pre ? g.pre + ' ' : '') + g.text).join('  ');
function pillSize(c) {
  if (c.slot === 'hud') return [1.52, 0.09];
  if (c.slot === 'status') return [c.head ? Math.min(0.62, 0.12 + pillText(c).length * 0.02) : 0.62, 0.09]; // over the head: as wide as its words
  if (c.slot === 'earlier') return [0.46, 0.085];
  if (c.w) return [c.w, c.h];
  return [Math.min(0.98, 0.38 + pillText(c).length * 0.009), 0.075];
}

// pill: HUD (segments with hairline separators) or component (mark + text)
function paintPill(c) {
  const [pw, ph] = pillSize(c), p = new Paint(1536, (1536 * ph) / pw), x = p.x, H = p.h, N = Math.round(H * 0.4), mid = H * 0.5, base = mid + N * 0.34;
  let cx = Math.max(52, H * 0.34);
  const mark = c.mark;
  if (mark === 'dot' || mark === 'live' || mark === 'accent') {
    const col = mark === 'live' ? K.live : mark === 'accent' ? c.accent : K.faint;
    x.fillStyle = mark === 'live' ? K.liveBg : col + '2e'; x.beginPath(); x.arc(cx + N * 0.5, mid, N * 0.46, 0, 7); x.fill();
    x.fillStyle = col; x.beginPath(); x.arc(cx + N * 0.5, mid, N * 0.21, 0, 7); x.fill(); cx += N * 1.35;
  } else if (mark === 'warn') {
    x.fillStyle = K.amber; x.beginPath(); x.arc(cx + N * 0.45, mid, N * 0.42, 0, 7); x.fill();
    x.fillStyle = '#fff'; x.font = fnt(800, Math.round(N * 0.66)); x.textAlign = 'center'; x.fillText('!', cx + N * 0.45, mid + N * 0.24); x.textAlign = 'left'; cx += N * 1.3;
  } else if (mark === 'done') {
    x.fillStyle = K.live; x.beginPath(); x.arc(cx + N * 0.45, mid, N * 0.4, 0, 7); x.fill(); icon(x, 'check', cx + N * 0.2, mid - N * 0.25, N * 0.5, '#fff', 3.2); cx += N * 1.3;
  } else if (mark) { icon(x, mark, cx, mid - N * 0.46, N * 0.92, K.body, 2.2); cx += N * 1.3; }
  const tone = { strong: [700, K.title], ink: [620, K.ink], muted: [500, K.muted], code: [500, K.body] };
  const segs = c.segments || [{ text: c.text, tone: 'ink', pre: c.pre }];
  segs.forEach((sg, i) => {
    if (i) { x.fillStyle = K.hair; x.fillRect(cx + N * 0.55, mid - N * 0.42, 3, N * 0.84); cx += N * 1.1; }
    if (sg.pre) { x.font = fnt(600, Math.round(N * 0.8)); x.fillStyle = K.muted; x.fillText(sg.pre, cx, base); cx += x.measureText(sg.pre).width + N * 0.45; }
    if (sg.glyph) { icon(x, sg.glyph, cx, mid - N * 0.36, N * 0.72, K.body, 2.2); cx += N * 0.95; }
    const [wt, col] = tone[sg.tone] || tone.ink, room = 1536 - cx - Math.max(52, H * 0.34);
    const share = i === segs.length - 1 ? room : Math.min(room, sg.max ? sg.max * 1536 : room);
    cx = p.type(sg.text, cx, base, fnt(wt, N, sg.tone === 'code'), col, share, N);
  });
  return p;
}

// cards as web widgets, like the page (owner, 2026-10-18: the page "bukan kaya web beneran", then "kerjakan semua" for
// the other cards): a white sheet on the glass, the robot's avatar (its colour + mark) instead of an icon tile, plain
// titles instead of spaced caps, status words as chips
const sheet = (x, w, h) => { x.fillStyle = 'rgba(255,255,255,.84)'; x.beginPath(); x.roundRect(5, 5, w - 10, h - 10, 20); x.fill(); };
function avatar(x, cx, cy, r, c) {
  const col = c.fail ? K.red : c.accent || K.title;
  x.fillStyle = c.fail ? K.redBg : col + '24'; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  icon(x, c.fail ? 'alert' : c.avatar || 'report', cx - r * 0.52, cy - r * 0.52, r * 1.04, col, 2.2);
}
const CHIP = { [K.liveText]: K.liveBg, [K.red]: K.redBg, [K.amber]: K.amberBg };
function chip(x, right, cy, h, text, color, font) { // a status chip ending at `right`: returns its left edge
  x.font = font; const w = x.measureText(text).width + h * 0.8;
  x.fillStyle = CHIP[color] || K.idleBg; x.beginPath(); x.roundRect(right - w, cy - h / 2, w, h, h / 2); x.fill();
  x.fillStyle = color; x.fillText(text, right - w + h * 0.4, cy + h * 0.22); return right - w;
}

// agent update / report card (SAMS Ct): avatar, eyebrow, badge, Urbanist title, hairline, typed body, footer
function paintWork(c) {
  const probe = document.createElement('canvas').getContext('2d'), a = 30, g = CW - a * 2;
  probe.font = fnt(650, 40); const tl = lines(probe, c.title, g, 2);
  probe.font = fnt(500, 30); const bl = c.code ? c.code.slice(0, 7) : lines(probe, c.body, g, 6);
  const top = 118 + (tl.length - 1) * 46 + 24, P = top + 40, H = Math.max(260, Math.min(620, P + bl.length * 42 + 36));
  const p = new Paint(CW, H), x = p.x;
  sheet(x, CW, H); avatar(x, a + 23, 45, 23, c);
  let right = CW - a;
  if (c.badge) right = badge(x, CW - a, 27, 36, c.badge.text, c.badge.tone) - 12;
  x.font = fnt(650, 22); x.fillStyle = K.muted; const el = fit(x, String(c.eyebrow || 'Agent update'), right - a - 62 - 24), ew = a + 62 + x.measureText(el).width; x.fillText(el, a + 62, 53);
  if (c.sub) { x.font = fnt(600, 19); x.fillStyle = K.faint; const s = fit(x, c.sub, right - ew - 24); x.fillText(s, right - x.measureText(s).width, 51); }
  tl.forEach((l, i) => p.type(l, a, 118 + i * 46, fnt(650, 40), K.title, g, 40));
  x.fillStyle = K.hair; x.fillRect(a, top, g, 2);
  if (c.code) {
    x.fillStyle = K.well; x.beginPath(); x.roundRect(a - 12, P - 34, g + 24, Math.max(52, H - 56 - (P - 34)), 14); x.fill();
    bl.forEach((l, i) => {
      const add = l.startsWith('+'), del = l.startsWith('-'), y = P + i * 40;
      if (add || del) { x.fillStyle = add ? K.addBg : K.delBg; x.fillRect(a - 10, y - 30, g + 20, 40); }
      p.type(l, a, y, fnt(450, 26, true), add ? K.add : del ? K.del : K.body, g, 26);
    });
  } else bl.forEach((l, i) => p.type(l, a, P + i * 42, fnt(500, 30), K.body, g, 30));
  if (c.foot) { x.font = fnt(500, 21); x.fillStyle = K.muted; x.fillText(fit(x, c.foot, g), a, H - 16); }
  return p;
}

// terminal card (SAMS dark command card)
function paintTerm(c) {
  const H = 330, p = new Paint(CW, H), x = p.x, a = 30;
  x.fillStyle = T.bg; x.fillRect(0, 0, CW, H); x.fillStyle = T.head; x.fillRect(0, 0, CW, 66);
  ['#f0625a', '#f4b73f', '#53c25b'].forEach((col, i) => { x.fillStyle = col; x.beginPath(); x.arc(a + 8 + i * 21, 33, 6.5, 0, 7); x.fill(); }); // a terminal window
  x.font = fnt(700, 20); x.fillStyle = T.muted; const ew = spaced(x, String(c.tool || 'Command').toUpperCase(), a + 70, 40, 2.2);
  const left = c.badge ? badge(x, CW - a, 16, 34, c.badge.text, c.badge.tone, true) : CW - a;
  x.font = fnt(600, 25); x.fillStyle = T.text; x.fillText(fit(x, c.title, left - ew - 30), ew + 14, 41);
  let px = p.type('$ ', a, 112, fnt(450, 26, true), T.prompt, 60, 26);
  const cmd = c.cmd == null ? '-' : String(c.cmd), rows = []; // '' = a prompt waiting for its first command
  for (let i = 0; i < cmd.length && rows.length < 3; i += 42) rows.push(cmd.slice(i, i + 42));
  rows.forEach((r, i) => p.type(r, i ? a : px, 112 + i * 40, fnt(450, 26, true), T.text, CW - a * 2, 26));
  String(c.out || '').split('\n').slice(0, 3).forEach((l, i) => p.type(l, a, 112 + (rows.length + 0.4) * 40 + i * 40, fnt(450, 26, true), c.fail ? T.fail : T.out, CW - a * 2, 26));
  x.font = fnt(500, 21); x.fillStyle = T.muted; x.fillText(fit(x, c.foot || '', CW - a * 2), a, H - 16);
  return p;
}

// module card (SAMS un): tile, eyebrow, meta, progress, rows with marks, right column
function paintModule(c) {
  const rows = c.rows.slice(0, c.maxRows || 5), H = MOD.head + (c.progress != null ? MOD.bar : 0) + rows.length * MOD.row + (c.foot ? MOD.foot : MOD.end);
  const p = new Paint(CW, H), x = p.x, w = CW, X0 = 32;
  sheet(x, w, H); // a widget: its title, the count as a chip on the right
  const mw = c.meta ? w - 32 - chip(x, w - 32, 38, 36, String(c.meta), c.alert ? K.amber : K.title, fnt(700, 22)) : 0;
  x.font = fnt(700, 26); x.fillStyle = c.alert ? K.amber : K.title; const et = fit(x, String(c.eyebrow), w - 32 - mw - 24 - X0), l = x.measureText(et).width; x.fillText(et, X0, 47);
  if (c.note) { x.font = fnt(600, 20); x.fillStyle = K.faint; const room = w - 32 - mw - 140 - (X0 + l + 12); if (room > 60) x.fillText(fit(x, '· ' + c.note, room), X0 + l + 12, 46); }
  if (c.total) {
    let gx = w - 32 - mw - 16;
    for (const u of String(c.total).split(' ').reverse()) {
      const files = /^[+−-]\d/.test(u); x.font = files ? fnt(600, 24, true) : fnt(600, 21); const tw = x.measureText(u).width;
      if (gx - tw < X0 + l + 18) break;
      x.fillStyle = u.startsWith('+') ? K.add : /^[−-]\d/.test(u) ? K.del : K.faint; x.fillText(u, gx - tw, 46); gx -= tw + 10;
    }
  }
  let d = MOD.head;
  if (c.progress != null) {
    const bw = w - 64; x.fillStyle = 'rgba(27,32,39,.08)'; x.beginPath(); x.roundRect(32, d + 2, bw, 9, 4.5); x.fill();
    if (c.progress > 0) { x.fillStyle = c.alert ? K.amber : K.live; x.beginPath(); x.roundRect(32, d + 2, Math.max(9, bw * Math.min(1, c.progress)), 9, 4.5); x.fill(); }
    d += MOD.bar;
  }
  rows.forEach((r, i) => {
    const g = d + i * MOD.row, u = g + MOD.row / 2, cy = u + 10, fx = 47;
    if (i) { x.fillStyle = 'rgba(27,32,39,.06)'; x.fillRect(78, g, w - 64 - 46, 1.5); }
    if (r.mark === 'done') { x.fillStyle = K.live; x.beginPath(); x.arc(fx, u, 13, 0, 7); x.fill(); icon(x, 'check', fx - 8, u - 8, 16, '#fff', 3.4); }
    else if (r.mark === 'doing') { x.strokeStyle = K.ink; x.lineWidth = 3; x.beginPath(); x.arc(fx, u, 12, 0, 7); x.stroke(); x.fillStyle = K.ink; x.beginPath(); x.arc(fx, u, 5.5, 0, 7); x.fill(); }
    else if (r.mark === 'todo') { x.strokeStyle = 'rgba(27,32,39,.28)'; x.lineWidth = 3; x.beginPath(); x.arc(fx, u, 12, 0, 7); x.stroke(); }
    else if (r.mark === 'live') { x.fillStyle = K.liveBg; x.beginPath(); x.arc(fx, u, 13, 0, 7); x.fill(); x.fillStyle = K.live; x.beginPath(); x.arc(fx, u, 6, 0, 7); x.fill(); }
    else if (r.mark === 'warn') { x.fillStyle = K.amber; x.beginPath(); x.arc(fx, u, 13, 0, 7); x.fill(); x.fillStyle = '#fff'; x.font = fnt(800, 18); x.textAlign = 'center'; x.fillText('!', fx, u + 6); x.textAlign = 'left'; }
    else if (r.mark === 'add' || r.mark === 'delete' || r.mark === 'update') {
      x.fillStyle = r.mark === 'add' ? K.addBg : r.mark === 'delete' ? K.delBg : K.tile; x.beginPath(); x.roundRect(fx - 14, u - 14, 28, 28, 8); x.fill();
      icon(x, r.mark === 'add' ? 'plus' : r.mark === 'delete' ? 'minus' : 'edit', fx - 10, u - 10, 20, r.mark === 'add' ? K.add : r.mark === 'delete' ? K.del : K.body, 2.6);
    } else if (r.mark === 'failed') { x.fillStyle = K.redBg; x.beginPath(); x.arc(fx, u, 13, 0, 7); x.fill(); icon(x, 'minus', fx - 8, u - 8, 16, K.red, 3.2); }
    else icon(x, r.icon || 'steps', fx - 12, u - 12, 24, K.body, 2.4);
    let v = w - 32;
    if (r.right) {
      const tone = /running|now|live|berjalan/.test(r.right) ? K.liveText : /fail|gagal|denied|ditolak/.test(r.right) ? K.red : /wait|need|tunggu/.test(r.right) ? K.amber : K.body;
      v = chip(x, v, u, 30, r.right, tone, /\d/.test(r.right) && !/[a-z]{3}/i.test(r.right) ? fnt(500, 19, true) : fnt(650, 18)) - 14;
    }
    const bold = r.mark === 'doing' || c.mk === 'files', room = v - 78;
    const tx = p.type(r.text, 78, cy, fnt(bold ? 650 : 520, 30), r.mark === 'done' ? K.muted : K.ink, room, 30);
    if (r.mark === 'done' && c.mk === 'plan') { x.fillStyle = 'rgba(27,32,39,.30)'; x.fillRect(78, cy - 9, tx - 78, 2); }
    if (r.sub && v - tx > 90) { x.font = fnt(500, 21); x.fillStyle = K.faint; x.fillText(fit(x, r.sub, v - tx - 14), tx + 12, cy - 1); }
  });
  if (c.foot) { x.font = fnt(600, 21); x.fillStyle = K.faint; x.fillText(fit(x, c.foot, w - 64), 32, H - 15); }
  return p;
}
// role page as a real web page (owner, 2026-10-18: first "seperti halaman Checkout di SAMS", then "ini tampilannya
// seperti list gitu ya, bukan kaya web beneran"): browser chrome (window dots, a tab with the site's favicon, back /
// forward / reload, the address behind a lock), the site's header (name, menu with this page underlined), the title
// over filter chips, then the content - review cards (avatar, stars, text, reply button) or a table (status dot, name,
// path, status chip) - beside an aside (rating + histogram, summary rows, total, action button).
// c = { icon, accent, site: { name, nav: [label] }, address, badge, title, meta, chips: [[label, n, tone]],
//   items: [{ title, sub, right, tone } | { who, stars, text, sub, tone }], details: [[label, value]],
//   sum: { title, big, hist: [n5 … n1], rows: [[label, value, tone]], total: [label, value], cta: { text, tone }, note: { text, tone } } }
const autoChips = (items = []) => { // "All n" then one chip per status word the rows carry (diubah, baru, gagal …)
  const m = new Map();
  for (const it of items) if (it.right && !/\d/.test(it.right)) m.set(it.right, [it.right, (m.get(it.right)?.[1] || 0) + 1, it.tone]);
  return items.some((it) => it.sub || it.right) ? [[tr('Semua'), items.length], ...m.values()] : []; // none on an empty state
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function paintPage(c) {
  const a = 26, L = 472, R0 = L + 18, RW = CW - a - R0, acc = c.accent || K.title, site = c.site || {};
  const items = (c.items || []).slice(0, 3), rev = items.some((it) => it.text), det = (c.details || []).slice(0, 2);
  const empty = !rev && items.length === 1 && !items[0].sub && !items[0].right;
  const s = c.sum || {}, srows = (s.rows || []).slice(0, 3), hist = s.hist?.some(Boolean) ? s.hist : null;
  const tone = (t) => ({ live: K.liveText, fail: K.red, warn: K.amber, muted: K.muted }[t] || K.ink);
  const toneBg = (t) => ({ live: K.liveBg, fail: K.redBg, warn: K.amberBg }[t] || K.idleBg);
  const B = 236, IH = rev ? 110 : 60, AT = 152;
  const leftH = B + (empty ? 112 : items.length * IH) + (det.length ? 10 + det.length * 36 : 0) + 18;
  const rightH = AT + 54 + (hist ? 186 : 0) + srows.length * 36 + (s.total ? 50 : 0) + (s.cta ? 64 : 0) + (s.note ? 28 : 0) + 18;
  const H = Math.max(leftH, rightH), p = new Paint(CW, H), x = p.x;
  const favicon = (px, py, sz) => { x.fillStyle = acc; x.beginPath(); x.roundRect(px, py, sz, sz, sz * 0.28); x.fill(); icon(x, c.icon || 'globe', px + sz * 0.19, py + sz * 0.19, sz * 0.62, '#fff', 2.4); };
  // browser chrome: tab strip, toolbar with the address
  x.fillStyle = '#dfe3e9'; x.fillRect(0, 0, CW, 44);
  ['#f0625a', '#f4b73f', '#53c25b'].forEach((col, i) => { x.fillStyle = col; x.beginPath(); x.arc(a + 10 + i * 21, 23, 6.5, 0, 7); x.fill(); });
  x.fillStyle = '#fbfcfd'; x.beginPath(); x.roundRect(104, 9, 300, 35, [12, 12, 0, 0]); x.fill();
  favicon(118, 17, 20); x.font = fnt(600, 17); x.fillStyle = K.ink; x.fillText(fit(x, c.title || site.name || '', 230), 148, 33);
  icon(x, 'plus', 418, 17, 18, K.muted, 2.2);
  x.fillStyle = '#fbfcfd'; x.fillRect(0, 44, CW, 44);
  icon(x, 'back', a - 2, 54, 22, K.muted, 2.2); icon(x, 'fwd', a + 28, 54, 22, K.faint, 2.2); icon(x, 'reload', a + 62, 55, 20, K.muted, 2.2);
  const ax = a + 96; x.fillStyle = K.tile; x.beginPath(); x.roundRect(ax, 51, CW - a - ax, 31, 15.5); x.fill();
  icon(x, 'lock', ax + 13, 58, 16, K.muted, 2.2);
  const bl = c.badge ? badge(x, CW - a - 5, 54, 25, c.badge.text, c.badge.tone) - 10 : CW - a - 14;
  p.type(c.address || '—', ax + 38, 72, fnt(500, 17, true), K.body, bl - ax - 42, 17);
  x.fillStyle = K.hair; x.fillRect(0, 88, CW, 1.5);
  // the site's header: favicon + name (+ the app it is about, on someone else's site), menu on the right
  x.fillStyle = 'rgba(255,255,255,.92)'; x.fillRect(0, 89.5, CW, 52);
  favicon(a, 101, 28); x.font = fnt(700, 21); x.fillStyle = K.title; const sn = fit(x, site.name || 'Bengkelin', 260); x.fillText(sn, a + 38, 123);
  let hx = a + 38 + x.measureText(sn).width + 12;
  if (site.name && !/bengkelin/i.test(site.name)) {
    x.font = fnt(600, 15); const w = x.measureText('Bengkelin').width + 20; x.fillStyle = K.idleBg; x.beginPath(); x.roundRect(hx, 103, w, 26, 13); x.fill();
    x.fillStyle = K.body; x.fillText('Bengkelin', hx + 10, 121); hx += w + 12;
  }
  // the menu, right-aligned (what doesn't fit beside the name is left out); the first entry the title names is this page
  let nx = CW - a; x.font = fnt(600, 17);
  const shown = [...(site.nav || [])].reverse().filter((n) => { const w = x.measureText(tr(n)).width; if (nx - w < hx + 16) return false; nx -= w + 24; return true; }).reverse();
  const on = shown.find((n) => [n, tr(n)].some((v) => new RegExp(`(^|[^\\p{L}])${esc(v)}($|[^\\p{L}])`, 'iu').test(c.title || '')));
  nx += 24;
  for (const n of shown) {
    const label = tr(n), w = x.measureText(label).width;
    x.fillStyle = n === on ? K.title : K.muted; x.fillText(label, nx, 122);
    if (n === on) { x.fillStyle = acc; x.beginPath(); x.roundRect(nx, 137, w, 4, 2); x.fill(); }
    nx += w + 24;
  }
  x.fillStyle = K.hair; x.fillRect(0, 141.5, CW, 1.5);
  // title, filter chips (the first is the one shown), meta on the right
  p.type(c.title || '', a, 184, fnt(700, 30), K.title, L - a, 30);
  let cx = a;
  for (const [i, [k, n, tn]] of (c.chips || autoChips(c.items)).entries()) {
    x.font = fnt(650, 15); const lw = x.measureText(k).width; x.font = fnt(700, 13); const ns = String(n), cw = Math.max(20, x.measureText(ns).width + 12), w = lw + cw + 30;
    if (cx + w > L) break;
    x.fillStyle = !i ? K.title : tn ? toneBg(tn) : 'rgba(255,255,255,.85)'; x.beginPath(); x.roundRect(cx, 198, w, 28, 14); x.fill();
    if (i && !tn) { x.strokeStyle = K.hair; x.lineWidth = 1.5; x.stroke(); }
    const fg = !i ? '#fff' : tn ? tone(tn) : K.body; x.font = fnt(650, 15); x.fillStyle = fg; x.fillText(k, cx + 12, 217);
    x.fillStyle = !i ? 'rgba(255,255,255,.2)' : 'rgba(27,32,39,.08)'; x.beginPath(); x.roundRect(cx + lw + 18, 203, cw, 18, 9); x.fill(); // the count, a badge
    x.font = fnt(700, 13); x.fillStyle = fg; x.fillText(ns, cx + lw + 18 + (cw - x.measureText(ns).width) / 2, 216.5); cx += w + 8;
  }
  if (c.meta) { x.font = fnt(500, 15); x.fillStyle = K.faint; const m = fit(x, c.meta, L - cx - 8); if (m.length > 1) x.fillText(m, L - x.measureText(m).width, 217); }
  let y = B;
  if (empty) { // nothing yet: an empty state, not a lone row
    x.setLineDash([8, 7]); x.strokeStyle = 'rgba(27,32,39,.2)'; x.lineWidth = 2; x.beginPath(); x.roundRect(a, y, L - a, 100, 16); x.stroke(); x.setLineDash([]);
    x.font = fnt(600, 19); const e = fit(x, items[0].title, L - a - 40); p.type(e, a + (L - a - x.measureText(e).width) / 2, y + 57, fnt(600, 19), K.muted, L - a - 40, 19);
    y += 112;
  } else if (rev) for (const it of items) { // review cards
    x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.roundRect(a, y, L - a, IH - 10, 14); x.fill();
    if (it.tone) { x.fillStyle = tone(it.tone); x.beginPath(); x.roundRect(a + 6, y + 16, 4, IH - 42, 2); x.fill(); }
    x.fillStyle = acc + '24'; x.beginPath(); x.arc(a + 36, y + 31, 17, 0, 7); x.fill(); icon(x, 'user', a + 26, y + 21, 20, acc, 2.2);
    x.font = fnt(650, 15); const rl = tr('Balas'), rw = x.measureText(rl).width + 30, rx = L - 14 - rw;
    x.beginPath(); x.roundRect(rx, y + 14, rw, 30, 15);
    if (it.tone === 'warn') { x.fillStyle = K.title; x.fill(); } else { x.strokeStyle = 'rgba(27,32,39,.22)'; x.lineWidth = 1.5; x.stroke(); }
    x.fillStyle = it.tone === 'warn' ? '#fff' : K.body; x.fillText(rl, rx + 15, y + 34);
    p.type(it.who || '', a + 62, y + 27, fnt(650, 18), K.title, rx - a - 74, 18);
    const sx = it.stars != null ? stars(x, a + 62, y + 35, 14, it.stars) + 4 : a + 62;
    if (it.sub) { x.font = fnt(500, 14); x.fillStyle = K.faint; x.fillText(fit(x, it.sub, rx - sx - 16), sx + 4, y + 47); }
    x.font = fnt(500, 19); lines(x, it.text, L - a - 36, 2).forEach((l, i) => p.type(l, a + 18, y + 74 + i * 22, fnt(500, 19), K.body, L - a - 36, 19));
    y += IH;
  } else { // a table: status dot, name over its path, status chip
    x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.roundRect(a, y, L - a, items.length * IH, 14); x.fill();
    items.forEach((it, i) => {
      const g = y + i * IH; let v = L - 14;
      if (i) { x.fillStyle = K.hair; x.fillRect(a + 14, g, L - a - 28, 1.5); }
      x.fillStyle = it.tone ? tone(it.tone) : 'rgba(27,32,39,.28)'; x.beginPath(); x.arc(a + 22, g + 30, 6, 0, 7); x.fill();
      if (it.right) {
        x.font = fnt(650, 14); const w = x.measureText(it.right).width + 22; x.fillStyle = toneBg(it.tone); x.beginPath(); x.roundRect(v - w, g + 17, w, 26, 13); x.fill();
        x.fillStyle = it.tone ? tone(it.tone) : K.body; x.fillText(it.right, v - w + 11, g + 35); v -= w + 12;
      }
      p.type(it.title, a + 42, it.sub ? g + 27 : g + 37, fnt(650, 19), K.title, v - a - 42, 19);
      if (it.sub) { x.font = fnt(500, 15); x.fillStyle = K.muted; x.fillText(fit(x, it.sub, v - a - 42), a + 42, g + 49); }
    });
    y += items.length * IH;
  }
  if (det.length) { // definition rows under the content
    y += 10;
    for (const [k, v] of det) {
      x.font = fnt(500, 16); x.fillStyle = K.muted; x.fillText(k, a + 4, y + 24);
      x.font = fnt(600, 16); x.fillStyle = K.ink; const vs = fit(x, String(v), L - a - 170); x.fillText(vs, L - 4 - x.measureText(vs).width, y + 24);
      x.fillStyle = K.hair; x.fillRect(a, y + 36, L - a, 1.2); y += 36;
    }
  }
  // aside: rating + histogram, summary rows, total, action button
  x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.roundRect(R0, AT, RW, rightH - AT - 6, 16); x.fill(); x.strokeStyle = K.hair; x.lineWidth = 1.5; x.stroke();
  let r = AT + 38; p.type(s.title || tr('Ringkasan'), R0 + 18, r, fnt(700, 21), K.title, RW - 36, 21); r += 16;
  if (hist) {
    const n = hist.reduce((q, v) => q + v, 0), top = Math.max(...hist), big = s.big || '—';
    r += 52; x.font = fnt(700, 48); x.fillStyle = K.title; x.fillText(big, R0 + 18, r); const bx = R0 + 30 + x.measureText(big).width;
    stars(x, bx, r - 36, 15, parseFloat(String(big).replace(',', '.')) || null);
    x.font = fnt(500, 15); x.fillStyle = K.muted; x.fillText(t('{0} ulasan', n), bx, r - 3); r += 16;
    hist.forEach((v, i) => {
      const yy = r + i * 22, hx0 = R0 + 36, hw = RW - 36 - 44;
      x.font = fnt(600, 14); x.fillStyle = K.muted; x.fillText(String(5 - i), R0 + 18, yy + 13);
      x.fillStyle = 'rgba(27,32,39,.08)'; x.beginPath(); x.roundRect(hx0, yy + 4, hw, 10, 5); x.fill();
      if (v) { x.fillStyle = STAR_ON; x.beginPath(); x.roundRect(hx0, yy + 4, Math.max(10, hw * v / top), 10, 5); x.fill(); }
      x.fillStyle = K.body; x.fillText(String(v), R0 + RW - 18 - x.measureText(String(v)).width, yy + 13);
    });
    r += 5 * 22 + 8;
  }
  for (const [k, v, tn] of srows) { // the value first: the label gets the rest of the row
    r += 36; x.font = fnt(650, 19); x.fillStyle = tone(tn); const vs = fit(x, String(v), RW - 120), vw = x.measureText(vs).width; x.fillText(vs, R0 + RW - 18 - vw, r);
    x.font = fnt(500, 17); x.fillStyle = K.muted; x.fillText(fit(x, k, RW - 36 - vw - 12), R0 + 18, r);
  }
  if (s.total) {
    r += 18; x.fillStyle = K.hair; x.fillRect(R0 + 18, r, RW - 36, 1.5); r += 32;
    x.font = fnt(700, 21); x.fillStyle = K.title; const tv = fit(x, String(s.total[1]), RW - 120), tw = x.measureText(tv).width;
    x.fillText(tv, R0 + RW - 18 - tw, r); x.fillText(fit(x, s.total[0], RW - 36 - tw - 12), R0 + 18, r);
  }
  if (s.cta) {
    r += 18; const bx = R0 + 14, bw = RW - 28;
    if (s.cta.tone === 'warn') { x.strokeStyle = K.amber; x.lineWidth = 4; x.beginPath(); x.roundRect(bx - 5, r - 5, bw + 10, 56, 28); x.stroke(); }
    x.fillStyle = s.cta.tone === 'fail' ? K.red : s.cta.tone === 'live' ? K.live : K.title; x.beginPath(); x.roundRect(bx, r, bw, 46, 23); x.fill();
    x.font = fnt(650, 18); x.fillStyle = '#fff'; const ct = fit(x, s.cta.text, bw - 28); x.fillText(ct, bx + (bw - x.measureText(ct).width) / 2, r + 30); r += 46;
  }
  if (s.note) { r += 28; x.font = fnt(600, 15); x.fillStyle = tone(s.note.tone); const nt = fit(x, s.note.text, RW - 20); x.fillText(nt, R0 + (RW - x.measureText(nt).width) / 2, r); }
  return p;
}
const PAINT = { pill: paintPill, work: paintWork, term: paintTerm, module: paintModule, page: paintPage };

// ---------- glass (SAMS "studio" shader), side walls, tile geometry ----------
const VERT = `attribute vec2 cellCenter; attribute float cellDelay, cellNoise; uniform float uAge;
varying vec2 vUv; varying float vReveal;
void main() {
  vUv = uv;
  float q = smoothstep(0.0, 1.0, (uAge - cellDelay) / 860.0); vReveal = q;
  float spread = (1.0 - q) * sin(q * 3.14159265 + .42);
  vec2 d = position.xy - cellCenter;
  float ax = (1.0 - q) * (.24 + cellNoise * .22), ay = (1.0 - q) * (-.34 + cellNoise * .18), az = (1.0 - q) * (-.14 + cellNoise * .28);
  d *= .72 + .28 * q; d = mat2(cos(az), sin(az), -sin(az), cos(az)) * d;
  vec3 p = vec3(d.x * cos(ay), d.y * cos(ax), -d.x * sin(ay) + d.y * sin(ax));
  p.xy += cellCenter + vec2(cellCenter.x + .12, .12 + cellCenter.y) * spread * vec2(.16, .09);
  p.z += spread * (.08 + cellNoise * .18);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FRAG = `uniform sampler2D uContent, uRank; uniform vec2 uSize; uniform vec3 uTop, uBottom;
uniform float uTyped, uAge, uActive, uCue, uVis, uRadius, uTerminal, uTime;
varying vec2 vUv; varying float vReveal;
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float ordOf(vec2 uv) { vec4 r = texture2D(uRank, uv); return floor(r.r * 255.0 + .5) + floor(r.g * 255.0 + .5) * 256.0; }
void main() {
  vec2 e = abs((vUv - .5) * uSize) - uSize * .5 + uRadius;
  float dist = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - uRadius;
  float aa = max(fwidth(dist), .0001), mask = 1.0 - smoothstep(-aa, aa, dist);
  if (mask < .005) discard;
  vec4 ink = texture2D(uContent, vUv);
  float ord = ordOf(vUv);
  ink.a *= step(ord, uTyped);
  vec3 glass = mix(uBottom, uTop, clamp(vUv.y * .76 + (1.0 - vUv.x) * .24, 0.0, 1.0));
  glass += (noise(gl_FragCoord.xy) - .5) * .012;
  float edge = 1.0 - smoothstep(.0, .014, -dist), rim = edge * (.34 + .46 * pow(vUv.y, 2.0));
  glass = mix(glass, vec3(1.0), .10 * smoothstep(.55, 1.0, vUv.y));
  glass = mix(glass, vec3(1.0), rim);
  vec3 color = mix(glass, ink.rgb, ink.a);
  color = mix(color, vec3(1.0), rim * ink.a * (.3 - .25 * uTerminal));
  float lo = ordOf(vUv - vec2(.002, 0.0));
  float caret = step(.5, abs(lo - ord)) * (1.0 - step(.5, abs(ord - floor(uTyped) - 1.0)));
  color = mix(color, mix(vec3(.11, .13, .16), vec3(.44, .86, .63), uTerminal), caret * .85);
  float alpha = mix(.95, 1.0, ink.a);
  float pass = clamp((uAge - 380.0) / 1380.0, 0.0, 1.0);
  color += max(0.0, 1.0 - abs(vUv.x + vUv.y * .26 - (-.3 + pass * 1.9)) / .13) * .22 * sin(pass * 3.14159265);
  vec2 ep = (vUv - .5) * uSize, nr = uSize * .5 - abs(ep);
  float along = nr.y < nr.x ? (ep.y > 0.0 ? ep.x + uSize.x * .5 : uSize.x + uSize.y + uSize.x * .5 - ep.x)
    : (ep.x > 0.0 ? uSize.x + uSize.y * .5 - ep.y : 2.0 * uSize.x + uSize.y + ep.y + uSize.y * .5);
  float delta = abs(fract(along / (2.0 * (uSize.x + uSize.y)) - uTime / 2600.0 + 1.0) - .5);
  float cue = edge * (1.0 - smoothstep(.0, .055, delta)) * .8;
  if (uCue > .5 && uCue < 1.5) { cue = 0.0; for (int i = 0; i < 3; i++) { vec2 c = vec2(.84 + float(i) * .048, .23);
    float lit = .2 + .8 * pow(.5 + .5 * sin(uTime / 280.0 - float(i)), 3.0);
    cue += (1.0 - smoothstep(.014, .022, length((vUv - c) * vec2(1.0, uSize.y / uSize.x)))) * lit * .35; } }
  if (uCue > 1.5) cue = edge * max(0.0, 1.0 - abs(vUv.x - fract(uTime / 2100.0)) / .12) * .8;
  color = mix(color, vec3(.12, .62, .41), clamp(cue * uActive, 0.0, 1.0));
  gl_FragColor = vec4(color, alpha * mask * uVis * smoothstep(0.0, .5, vReveal));
  #include <colorspace_fragment>
}`;
// side walls + back of the glass slab (SAMS integrated glass): 52 points round the rounded rect, 8 rings deep
const DVERT = `attribute vec4 depthMeta; attribute vec2 depthRadial; uniform vec2 uSize; uniform float uRadius, uDepth;
varying float vPart; varying vec3 vN, vEye; varying vec2 vUv;
void main() {
  vPart = depthMeta.w; float t = depthMeta.z;
  float bevel = min(uDepth * .16, uRadius * .22), inset = bevel * smoothstep(.68, 1.0, t);
  vec2 xy = vPart < 1.5 ? (depthMeta.xy * (uSize * .5 - uRadius) + depthRadial * (uRadius - inset)) / uSize : depthMeta.xy * .5;
  vUv = xy + .5;
  vec3 n = vPart < 1.5 ? normalize(vec3(depthRadial, -smoothstep(.65, 1.0, t) * .65)) : vec3(0.0, 0.0, -1.0);
  vN = normalize(normalMatrix * n); vec4 v = modelViewMatrix * vec4(xy, -uDepth * t, 1.0); vEye = normalize(-v.xyz);
  gl_Position = projectionMatrix * v;
}`;
const DFRAG = `uniform vec2 uSize; uniform vec3 uTop, uBottom; uniform float uRadius, uVis, uAge;
varying float vPart; varying vec3 vN, vEye; varying vec2 vUv;
void main() {
  float facing = abs(dot(normalize(vN), normalize(vEye)));
  vec3 glass = mix(uBottom, uTop, clamp(vUv.y * .76 + (1.0 - vUv.x) * .24, 0.0, 1.0));
  float light = pow(max(0.0, dot(normalize(vN), normalize(vec3(-.4, .8, 1.0)))), 5.0);
  float alpha = .32 + .16 * (1.0 - facing) + .10 * light;
  if (vPart > 1.5) { vec2 q = abs((vUv - .5) * uSize) - uSize * .5 + uRadius;
    if (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius > 0.0) discard; alpha = .12; }
  gl_FragColor = vec4(glass * (.81 + .12 * light), alpha * uVis * smoothstep(700.0, 1450.0, uAge));
  #include <colorspace_fragment>
}`;
function tiles(big, seed) {
  const n = big ? 18 : 12, s = big ? 12 : 8, pos = [], uv = [], cen = [], del = [], noi = [];
  for (let u = 0; u < s; u++) for (let c = 0; c < n; c++) {
    const nz = Math.abs(Math.sin((u * n + c + seed) * 12.9898) * 43758.5453) % 1;
    const cc = [(c + 0.5) / n - 0.5, (u + 0.5) / s - 0.5], dl = 180 + ((c / n) * 0.66 + ((s - 1 - u) / s) * 0.34) * 940 + nz * 120;
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) {
      const x = (c + i) / n, y = (u + j) / s;
      pos.push(x - 0.5, y - 0.5, 0); uv.push(x, y); cen.push(...cc); del.push(dl); noi.push(nz);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('cellCenter', new THREE.Float32BufferAttribute(cen, 2)); g.setAttribute('cellDelay', new THREE.Float32BufferAttribute(del, 1));
  g.setAttribute('cellNoise', new THREE.Float32BufferAttribute(noi, 1));
  return g;
}
let DEPTH = null;
function depthGeometry() {
  if (DEPTH) return DEPTH;
  const meta = [], rad = [];
  const pt = (p, m) => { p %= 52; const b = Math.floor(p / 13), a = (b * Math.PI) / 2 + ((p % 13) / 12) * (Math.PI / 2); return [b === 0 || b === 3 ? 1 : -1, b < 2 ? 1 : -1, Math.cos(a), Math.sin(a), m / 8, 1]; };
  const put = ([x, y, c, s, t, part]) => { meta.push(x, y, t, part); rad.push(c, s); };
  for (let m = 0; m < 8; m++) for (let p = 0; p < 52; p++) for (const [a, b] of [[p, m], [p + 1, m], [p, m + 1], [p + 1, m], [p + 1, m + 1], [p, m + 1]]) put(pt(a, b));
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]]) put([x, y, 0, 0, 1, 2]);
  DEPTH = new THREE.BufferGeometry();
  DEPTH.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(meta.length / 4 * 3), 3));
  DEPTH.setAttribute('depthMeta', new THREE.Float32BufferAttribute(meta, 4)); DEPTH.setAttribute('depthRadial', new THREE.Float32BufferAttribute(rad, 2));
  return DEPTH;
}
const GLASS = { light: ['#fcfdfe', '#dde2e9'], alert: ['#fff8f6', '#efdbd5'], term: ['#1f242b', '#161a20'] };

function makeCard(spec, seed) {
  const big = spec.kind === 'work' || spec.kind === 'page' || spec.kind === 'module' && spec.rows?.length > 3;
  const [top, bottom] = GLASS[spec.kind === 'term' ? 'term' : spec.alert ? 'alert' : 'light'];
  const u = { uContent: { value: null }, uRank: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uTop: { value: new THREE.Color(top) },
    uBottom: { value: new THREE.Color(bottom) }, uTyped: { value: 0 }, uAge: { value: 0 }, uActive: { value: 0 }, uCue: { value: 0 },
    uVis: { value: 0 }, uRadius: { value: 0.05 }, uTerminal: { value: spec.kind === 'term' ? 1 : 0 }, uTime: { value: 0 }, uDepth: { value: 0 } };
  const front = new THREE.Mesh(tiles(big, seed), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  const back = new THREE.Mesh(depthGeometry(), new THREE.ShaderMaterial({ vertexShader: DVERT, fragmentShader: DFRAG, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  front.renderOrder = 6; back.renderOrder = 5; front.frustumCulled = back.frustumCulled = false;
  const body = new THREE.Group(); body.add(back, front);
  const pivot = new THREE.Group(); pivot.add(body);
  return { pivot, body, front, back, u, born: -1, typedAt: 0, chars: 0, sig: '', pose: null, vis: 0 };
}

// ---------- SAMS family choreography (Qt): keyframed poses of the front card in a 1200 x 756 frame ----------
const bez = (x1, y1, x2, y2) => (t) => { const f = (u, a, b) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u * u * b + u ** 3; let lo = 0, hi = 1, m = t;
  t = Math.min(1, Math.max(0, t)); for (let i = 0; i < 13; i++) { m = (lo + hi) / 2; if (f(m, x1, x2) < t) lo = m; else hi = m; } return f(m, y1, y2); };
const AE = bez(0.72, 0, 0.18, 1), VT = bez(0.22, 1, 0.36, 1), YE = bez(0.32, 0, 0.08, 1);
const P = (x = 600, y = 373, s = 0.42, r = 0) => ({ x, y, s, r });
const lerp = (a, b, t) => a + (b - a) * t;
const key = (frames, t) => {
  if (t <= frames[0][0]) return frames[0][1];
  for (let i = 1; i < frames.length; i++) if (t <= frames[i][0]) {
    const [t0, a] = frames[i - 1], [t1, b, ease = AE] = frames[i], k = ease((t - t0) / (t1 - t0));
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), s: lerp(a.s, b.s, k), r: lerp(a.r, b.r, k) };
  }
  return frames.at(-1)[1];
};
const REST = P(600, 378, 0.94);
const FAMILY = {
  patch: [[0, REST], [1000, P(600, 374, 0.9)], [2220, P(580, 374, 1.07)], [3400, P(580, 378, 1.02)]],
  verify: [[0, REST], [900, P(600, 364, 0.88)], [2100, P(600, 378, 0.99)], [3350, REST]],
  parallel: [[0, P(600, 378, 0.8)], [1100, P(424, 360, 0.64)], [2400, P(433, 368, 0.66)], [3350, P(433, 375, 0.66)]],
  trace: [[0, REST], [1050, P(600, 361, 0.84)], [2700, REST]],
  compare: [[0, REST], [1180, P(472, 378, 0.83)], [2420, P(472, 366, 0.86)], [3380, P(472, 378, 0.83)]],
  gather: [[0, P(600, 365, 0.31)], [350, P(600, 365, 0.31)], [1300, P(600, 378, 0.94)], [2260, REST]],
  inspect: [[0, REST], [700, REST], [1710, P(592, 375, 1.1)], [2950, P(580, 378, 1.02)]],
  handoff: [[0, REST], [1100, P(419, 378, 0.71)], [3260, P(419, 378, 0.71)]],
};
const rad = (d) => (d * Math.PI) / 180;

// ---------- composition: a session (+ its feed) through a role into cards ----------
const base = (p) => tr(String(p || '').split(/[\\/]/).pop()); // tr: hidden paths arrive as "[disembunyikan]"
const dirOf = (p) => String(p || '').split(/[\\/]/).slice(-3, -1).join('/');
const dur = (ms) => (ms == null ? '' : ms < 1000 ? `${ms}ms` : ms < 60e3 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 60e3)}m`);
const since = (ts) => { const s = Math.max(0, Math.round((Date.now() - (ts || Date.now())) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`; };
const MARK = { succeeded: 'done', failed: 'failed', denied: 'failed', cancelled: 'todo', running: 'live', pending: 'warn' };
const RIGHT = { succeeded: null, failed: 'failed', denied: 'denied', cancelled: 'cancelled', running: 'running', pending: 'waiting' };
const toolRow = (t) => ({ mark: MARK[t.status] || 'todo', text: t.cmd || base(t.file) || t.tool, sub: t.cmd ? t.tool : dirOf(t.file), right: tr(RIGHT[t.status]) ?? dur(t.dur) });
const EDIT = /^(Edit|Write|MultiEdit|NotebookEdit)$/, WEB = /^(WebSearch|WebFetch)$/;
const empty = (text) => [{ mark: 'todo', text }];

function compose(tag, s, d, all) {
  const R = ROLES[tag], st = STATUS[s.status] || STATUS.idle, tools = d?.tools || [];
  const waiting = st.action && s.status !== 'error', running = ['running', 'starting', 'background'].includes(s.status);
  const cards = [];
  // HUD: who / where, and the clock (SAMS: "Agent · storefront · fix/signup-email", "● 19s | waiting for you")
  cards.push({ key: 'hud', kind: 'pill', slot: 'hud', mark: 'accent', accent: R.accent, segments: [
    { text: R.name, tone: 'strong', max: 0.3 }, { text: tr(R.role), tone: 'ink', max: 0.32 },
    { text: [s.area, s.branch].filter(Boolean).join(' / ') || '—', tone: 'muted', glyph: s.branch ? 'branch' : null }] });
  const clockFrom = waiting ? s.pending?.since : running ? s.turnStartedAt || s.lastActivityAt : s.lastActivityAt;
  const word = tr(waiting ? 'waiting for you' : running ? (s.status === 'starting' ? 'starting' : 'working') : s.status === 'error' ? 'error' : 'closed');
  cards.push({ key: 'clock', kind: 'pill', slot: 'status', mark: running ? 'live' : waiting ? 'warn' : 'dot', segments: [{ text: since(clockFrom), tone: 'strong' }, { text: word, tone: 'muted' }], live: true });

  // the agent update (front card)
  const last = tools[0], fail = s.status === 'error' || last?.status === 'failed';
  // what the agent says (SAMS "Agent update"): while it works, the latest sentence it wrote in this turn before a tool
  // call (hook narration from the transcript) - never the previous turn's answer -, else its last answer
  const said = tools.find((x) => x.text && (!s.turnStartedAt || (x.startedAt || x.endedAt || 0) >= s.turnStartedAt))?.text;
  const text = String(running ? said || '' : d?.lastText || said || '').trim();
  const [first, ...rest] = text ? text.split(/(?<=[.!?])\s+/) : [];
  const title = first || tr(s.activity) || s.title;
  const body = rest.join(' ') || (last?.res ? last.res.split('\n').slice(0, 3).join(' · ') : '') || (last ? `${last.tool}${last.cmd ? ' · ' + last.cmd : last.file ? ' · ' + last.file : ''}${last.status === 'failed' ? ' — ' + tr('gagal') + (last.err ? ': ' + last.err : '') : last.status === 'succeeded' ? ' — ' + tr('selesai') + (last.dur ? ` (${dur(last.dur)})` : '') : ''}.` : s.errorMsg || tr('Belum ada tool yang dijalankan di turn ini.'));
  // the role's page is the main card (SAMS errands' Checkout); the agent update then tops the modules
  const role = ROLE_CARDS[tag]?.(s, d, tools, all) || {}, page = pickPage(tag, s, d, tools, all);
  if (page && waiting) page.sum = { ...page.sum, cta: { text: s.status === 'input' ? tr('Jawab pertanyaan agen') : t('Izinkan {0}', s.pending?.tool || 'tool'), tone: 'warn' },
    note: { text: s.status === 'input' ? tr('Waiting for your answer') : tr('Waiting for your yes'), tone: 'warn' } };
  if (page) cards.push({ key: 'page', kind: 'page', slot: 'work', live: true, site: SITE[tag], ...page }); // live: its "51s lalu" ticks without retyping it
  cards.push({ key: 'work', kind: 'work', slot: page ? 'stack' : 'work', eyebrow: tr('Agent update'), icon: fail ? 'alert' : 'report', fail, title, body,
    badge: running ? { text: tr('Live'), tone: 'live' } : waiting ? { text: tr('Needs you'), tone: 'warn' } : fail ? { text: tr('Failed'), tone: 'fail' } : { text: tr('Recorded'), tone: 'idle' },
    sub: [s.model].filter(Boolean).join(''), foot: [s.title, d?.git ? t('+{0} −{1} di {2} file', d.git.add, d.git.del, d.git.files) : ''].filter(Boolean).join(' · '),
    active: running ? 1 : 0, cue: s.status === 'starting' ? 1 : 0 });

  // waiting: SAMS "Waiting for your yes" pill + NEEDS YOU card
  if (waiting) {
    cards.push({ key: 'yes', kind: 'pill', slot: 'stack', mark: 'warn', text: s.status === 'input' ? tr('Waiting for your answer') : tr('Waiting for your yes'), w: 0.92, h: 0.13, active: 1, cue: 2 });
    const pd = s.pending || {};
    cards.push({ key: 'needs', kind: 'module', slot: 'stack', alert: true, icon: 'alert', eyebrow: tr('Needs you'), note: pd.tool || '',
      meta: since(pd.since), live: true, rows: [{ mark: 'doing', text: pd.cmd || pd.file || pd.msg || (s.status === 'input' ? tr('Jawab pertanyaan agen') : t('Izinkan {0}', pd.tool || 'tool')), sub: pd.tool, right: tr('waiting') }] });
  }

  // role modules + report
  for (const m of role.modules || []) cards.push({ slot: 'stack', ...m, kind: 'module' });
  if (d?.todos?.length && !(role.modules || []).some((m) => m.mk === 'plan')) cards.push(planModule(d.todos));
  // every robot shows its own last command on a terminal card like SAMS's (owner, 2026-10-18: "ini dihilangkan sama
  // kamu?" - only five roles had one, and only for their kind of run): the role's own terminal, else its last shell command
  // (owner: "kan pasti semua robot tuh menggunakan terminal") - one that ran nothing yet gets an empty prompt, like SAMS's
  const shell = latest(tools, (x) => /^(Bash|PowerShell)$/.test(x.tool));
  const idle = { key: 'term', kind: 'term', tool: 'Bash', title: tr('Terminal'), cmd: '', out: '', foot: tr('Belum ada perintah di turn ini') };
  for (const r of role.reports?.length ? role.reports : [termOf(shell, shell?.tool) || idle]) cards.push({ slot: 'report', ...r });
  // "Earlier" pills: the tools before the latest one
  tools.slice(1, 3).forEach((t, i) => cards.push({ key: 'earlier' + i, kind: 'pill', slot: 'earlier', mark: 'history', segments: [{ pre: tr('Earlier'), text: `${t.tool} · ${t.cmd || base(t.file) || ''}`, tone: 'ink' }] }));
  (role.pills || []).forEach((p, i) => cards.push({ key: 'pill' + i, kind: 'pill', slot: 'pill', ...p }));
  return cards;
}

// what each role's monitor shows (real data only; an honest empty row when there is none yet)
const latest = (tools, test) => tools.find(test);
// the command's real output when the hook kept it (its last lines, storeResults), else PASS / FAIL; the footer reads
// like SAMS's "Received · Exit 0 / 3.40s": how it ended, how long it took, who ran it, when
const termOf = (t, tool) => t && { key: 'term', kind: 'term', tool, title: t.kind === 'test' ? tr('Run tests') : t.kind === 'build' ? 'Build' : t.kind === 'lint' ? 'Lint' : tr('Run'),
  cmd: t.cmd, out: t.res ? t.res.split('\n').filter(Boolean).slice(-3).join('\n') : t.status === 'failed' ? `FAIL${t.err ? '  ' + t.err : ''}` : t.status === 'succeeded' ? `PASS  ${dur(t.dur)}` : t.status === 'running' ? tr('running…') : t.status || '',
  fail: t.status === 'failed', badge: t.status === 'running' ? { text: tr('Running'), tone: 'live' } : t.status === 'failed' ? { text: tr('Failed'), tone: 'fail' } : t.status === 'succeeded' ? { text: tr('Done'), tone: 'idle' } : null,
  foot: [t.status === 'failed' ? t.err || tr('Failed') : t.status === 'succeeded' ? tr('Done') : t.status === 'running' ? tr('running…') : '', t.dur != null && dur(t.dur), t.agent,
    t.startedAt && new Date(t.startedAt).toTimeString().slice(0, 5)].filter(Boolean).join(' · ') };
const planModule = (todos) => { const done = todos.filter((t) => t.status === 'done').length;
  return { key: 'plan', kind: 'module', mk: 'plan', slot: 'stack', icon: 'plan', eyebrow: tr('Plan'), meta: todos.length ? t('{0} of {1}', done, todos.length) : '0',
    progress: todos.length ? done / todos.length : 0, rows: todos.length ? todos.map((x) => ({ mark: x.status === 'done' ? 'done' : 'todo', text: x.subject })) : empty(tr('Belum ada rencana (todo)')) }; };
// a role's second table (owner, 2026-10-18: "di SAMS ... banyak tabelnya", then "modul datanya jangan sama persis
// dengan sams ... sesuaikan dengan fungsi setiap role"): this agent's tool runs that belong to its job in Bengkelin
const runsModule = (key, icon, eyebrow, runs, none) => ({ key, icon, eyebrow: tr(eyebrow), meta: String(runs.length), rows: runs.length ? runs.slice(0, 4).map(toolRow) : empty(none) });
const filesModule = (tools, test, eyebrow, icon, d, none) => {
  const seen = new Map();
  for (const t of tools) if (EDIT.test(t.tool) && t.file && test(t.file) && !seen.has(t.file)) seen.set(t.file, t);
  const rows = [...seen.values()].slice(0, 5).map((t) => ({ mark: t.tool === 'Write' ? 'add' : 'update', text: base(t.file), sub: dirOf(t.file), right: t.status === 'failed' ? tr('failed') : null }));
  return { key: 'files', mk: 'files', icon, eyebrow: tr(eyebrow), meta: String(seen.size), total: d?.git ? `+${d.git.add} −${d.git.del}` : '', rows: rows.length ? rows : empty(none) };
};
// Green Gear's release stages: packaging (a Gradle bundle / assemble / signing task) and the release itself (publish,
// upload, deploy, rollout, a git tag, gh release). A Gradle task's 'Release' variant is packaging: 'bundleRelease'
// counted as both stages (owner's demo, 2026-10-18)
const PACKAGE = (t) => /bundle|assemble|\baab\b|\bapk\b|sign/i.test(t.cmd || '') && !/publish|upload|supply/i.test(t.cmd || '');
const RELEASE = (t) => /publish|upload|supply|deploy|rollout|\btag\b|\brelease\b/i.test(t.cmd || '') && !PACKAGE(t);
const ROLE_CARDS = {
  Cyan_Code: (s, d, tools) => ({
    modules: [filesModule(tools, (f) => /(^|[\\/])ui[\\/]|compose|screen|\.kt$|\.tsx?$|\.css$|\.html$/i.test(f), 'UI changes', 'files', d, tr('Belum ada perubahan UI')),
      runsModule('uibuild', 'code', 'Build & lint', tools.filter((t) => ['build', 'lint', 'test'].includes(t.kind) || /assemble|compose|ktlint|detekt|preview/i.test(t.cmd || '')), tr('Belum ada build / lint UI'))],
    reports: [termOf(latest(tools, (t) => ['build', 'test', 'lint'].includes(t.kind)), 'Build')].filter(Boolean),
    pills: [{ mark: 'edit', text: `${tools.filter((t) => EDIT.test(t.tool)).length} edit · ${tools.filter((t) => t.kind === 'build').length} build` }] }),
  Red_Shield: (s, d, tools) => {
    const runs = tools.filter((t) => ['test', 'lint'].includes(t.kind)), pass = runs.filter((t) => t.status === 'succeeded').length, fails = runs.filter((t) => t.status === 'failed').length;
    return { modules: [{ key: 'tests', icon: 'flask', eyebrow: tr('Test runs'), meta: runs.length ? t('{0} of {1}', pass, runs.length) : '0', progress: runs.length ? pass / runs.length : 0,
      note: fails ? t('{0} failing', fails) : '', rows: runs.length ? runs.slice(0, 5).map(toolRow) : empty(tr('Belum ada test dijalankan')) },
      runsModule('sec', 'shield', 'Security checks', tools.filter((t) => /audit|\brls\b|idor|vulnerab|secret|semgrep|policy|auth|permission/i.test(`${t.cmd || ''} ${t.file || ''}`)), tr('Belum ada cek keamanan (RLS / IDOR / audit)'))],
      reports: [termOf(runs[0], 'Bash')].filter(Boolean),
      pills: [fails ? { mark: 'warn', text: t('Penghambat rilis · {0} gagal', fails), active: 1, cue: 2 } : { mark: 'done', text: runs.length ? t('{0} lulus', pass) : tr('Menunggu test') }] };
  },
  Green_Gear: (s, d, tools) => {
    const stage = (name, test) => { const t = latest(tools, test); return { mark: t ? MARK[t.status] || 'todo' : 'todo', text: tr(name), sub: t?.cmd || '', right: t ? tr(RIGHT[t.status]) ?? dur(t.dur) : null }; };
    const rows = [stage('Build', (t) => t.kind === 'build'), stage('Test', (t) => t.kind === 'test'), stage('Lint & scan', (t) => t.kind === 'lint' || /audit|scan|secret/.test(t.cmd || '')),
      stage('Package APK/AAB', PACKAGE), stage('Release', RELEASE)];
    const done = rows.filter((r) => r.mark === 'done').length;
    return { modules: [{ key: 'pipe', icon: 'layers', eyebrow: tr('Release pipeline'), meta: t('{0} of {1}', done, rows.length), progress: done / rows.length, rows },
      filesModule(tools, (f) => /build\.gradle|gradle\.properties|version|signing|keystore|(^|[\\/])(ci|scripts|\.github)[\\/]/i.test(f), 'Version & CI', 'package', d, tr('Belum ada perubahan versi / CI'))],
      reports: [termOf(latest(tools, (t) => t.kind === 'build' || /gradle|release|deploy|bundle/i.test(t.cmd || '')), 'Bash')].filter(Boolean),
      pills: [{ mark: 'package', text: t('{0} build · {1} gagal', tools.filter((x) => x.kind === 'build').length, tools.filter((x) => x.status === 'failed').length) }] };
  },
  Orange_Database: (s, d, tools) => {
    const isData = (f) => /(^|[\\/])(data|database|db|migrations?|supabase)[\\/]|\.sql$|repository|dao/i.test(f);
    const dbRuns = tools.filter((t) => /supabase|psql|sql|migrat|room|prisma/i.test(t.cmd || ''));
    return { modules: [filesModule(tools, isData, 'Data & migrations', 'database', d, tr('Belum ada perubahan data/')),
      runsModule('db', 'database', 'Database & sync', dbRuns, tr('Belum ada perintah database / sync'))],
      reports: [termOf(dbRuns[0] || latest(tools, (t) => t.kind === 'test'), 'Bash')].filter(Boolean),
      pills: [{ mark: 'database', text: t('{0} file data · {1} migrasi', tools.filter((x) => x.file && isData(x.file)).length, tools.filter((x) => /migrat/i.test(x.file || x.cmd || '')).length) }] };
  },
  Purple_Card: (s, d, tools) => {
    const isBill = (f) => /(^|[\\/])billing[\\/]|subscri|entitle|purchase|paywall/i.test(f);
    return { modules: [filesModule(tools, isBill, 'Billing & entitlement', 'files', d, tr('Belum ada perubahan billing/')),
      runsModule('pay', 'check', 'Payment checks', tools.filter((x) => /billing|purchase|subscri|entitle|paywall|trial|qris|midtrans|xendit|invoice/i.test(x.cmd || '')), tr('Belum ada uji pembayaran / langganan'))],
      reports: [termOf(latest(tools, (x) => x.cmd), 'Bash')].filter(Boolean),
      pills: [s.pending ? { mark: 'open', text: tr('Ambil alih · buka detail') } : { mark: 'files', text: t('{0} file billing', tools.filter((x) => x.file && isBill(x.file)).length) }] };
  },
  Green_Chart: (s, d, tools) => {
    const web = tools.filter((t) => WEB.test(t.tool)), read = web.filter((t) => t.status === 'succeeded').length;
    const host = (u) => { try { return new URL(u).host; } catch { return u; } };
    return { modules: [{ key: 'sources', mk: 'sources', icon: 'read', eyebrow: tr('Sources'), meta: String(web.length), progress: web.length ? read / web.length : 0,
      total: web.length ? t('{0} read', read) : '', rows: web.length ? web.slice(0, 5).map((x, i) => ({ mark: MARK[x.status] || 'todo', text: `[${i + 1}] ${host(x.cmd || x.file || x.tool)}`, sub: x.tool === 'WebSearch' ? tr('search') : tr('page'), right: x.status === 'succeeded' ? tr('read') : tr(RIGHT[x.status]) })) : empty(tr('Belum ada riset Play Store / web')) },
      filesModule(tools, (f) => /fastlane|metadata|listing|store|strings\.xml|analytic|event|metric|review/i.test(f), 'Store listing & metrics', 'globe', d, tr('Belum ada perubahan listing / metrik'))],
      pills: [{ mark: 'hash', text: t('{0} sources · {1} read', web.length, read) }] };
  },
  Pink_Headset: (s, d, tools) => {
    const tl = d?.timeline || [], asks = tl.filter((e) => e.type === 'input' || /AskUserQuestion/.test(e.summary)), prompts = tl.filter((e) => e.type === 'message');
    const docs = tools.filter((t) => EDIT.test(t.tool) && /\.(md|txt)$|faq|help/i.test(t.file || ''));
    const rows = [...docs.slice(0, 3).map((x) => ({ mark: 'update', text: base(x.file), sub: tr('FAQ / help') })), ...asks.slice(-2).map((e) => ({ mark: 'warn', text: tr(e.summary), right: tr('question') }))];
    return { modules: [{ key: 'fb', icon: 'message', eyebrow: tr('Feedback & help'), meta: String(rows.length), rows: rows.length ? rows : empty(tr('Belum ada keluhan / FAQ diproses')) },
      filesModule(tools, (f) => /notif|push|fcm|reminder|inbox|message/i.test(f), 'Notifications', 'clock', d, tr('Belum ada perubahan notifikasi'))],
      pills: [{ mark: 'message', text: t('{0} pesan · {1} pertanyaan', prompts.length, asks.length) }] };
  },
  Gold_Team: (s, d, tools, all) => {
    const team = all.filter((o) => o.tag !== 'Gold_Team');
    const rows = team.map((o) => { const st = o.session ? STATUS[o.session.status] : null;
      return { mark: !st ? 'todo' : st.action ? 'warn' : ['running', 'starting', 'background'].includes(o.session.status) ? 'live' : o.session.status === 'complete' ? 'done' : 'doing', text: tr(ROLES[o.tag].role), sub: ROLES[o.tag].name, right: st ? st.id : 'idle' }; });
    const need = team.filter((o) => o.session && STATUS[o.session.status]?.action), busy = rows.filter((r) => r.mark === 'live').length;
    // what waits on the owner first, then the CEO's plan, the team last: the right column ends at -.95 (layout) and the
    // page beside it already lists the team (owner, 2026-10-18: the plan had dropped off under the 7-row team)
    return { modules: [...(need.length ? [{ key: 'approve', alert: true, icon: 'alert', eyebrow: tr('Approvals'), meta: String(need.length), rows: need.map((o) => ({ mark: 'warn', text: tr(ROLES[o.tag].role), sub: o.session.pending?.cmd || tr(o.session.activity), right: since(o.session.pending?.since) })) }] : []),
      planModule(d?.todos || []), // the CEO's plan: the main agent's todos, its priorities for the team
      { key: 'team', icon: 'handoff', eyebrow: tr('Team'), meta: t('{0} working', busy), progress: team.length ? rows.filter((r) => r.mark === 'done').length / team.length : 0, rows, maxRows: 7 }],
      pills: [need.length ? { mark: 'warn', text: t('{0} butuh keputusanmu', need.length), active: 1, cue: 2 } : { mark: 'done', text: tr('Semua agen jalan') }] };
  },
};

// each role's page (the main card, like SAMS errands' Checkout): what this agent is working on in Bengkelin, from its
// own tools / files / team (real data; an honest "Belum ada …" item when there is none yet)
const UI_FILE = /(^|[\\/])ui[\\/]|compose|screen|\.kt$|\.tsx?$|\.css$|\.html$/i, DATA_FILE = /(^|[\\/])(data|database|db|migrations?|supabase)[\\/]|\.sql$|repository|dao/i;
const BILL_FILE = /(^|[\\/])billing[\\/]|subscri|entitle|purchase|paywall/i, DOC_FILE = /\.(md|txt)$|faq|help/i;
const gitLine = (d) => (d?.git ? `+${d.git.add} −${d.git.del} · ${d.git.files} file` : '—');
const addr = (s, tail) => [s.area || 'Bengkelin', tail].filter(Boolean).join(' › ');
const edited = (tools, test) => { // test: a path RegExp or a predicate
  const ok = typeof test === 'function' ? test : (f) => test.test(f), seen = new Map();
  for (const t of tools) if (EDIT.test(t.tool) && t.file && ok(t.file) && !seen.has(t.file)) seen.set(t.file, t);
  return [...seen.values()];
};
const fileItems = (files, icon, none) => files.length ? files.map((t) => ({ icon, title: base(t.file), sub: dirOf(t.file), right: t.status === 'failed' ? tr('failed') : t.tool === 'Write' ? tr('baru') : tr('diubah'), tone: t.status === 'failed' ? 'fail' : null }))
  : [{ icon, title: none, sub: '' }];
const firstLine = (s) => String(s || '').split('\n').find(Boolean) || '', lastLine = (s) => String(s || '').split('\n').filter(Boolean).pop() || '';
const runItems = (runs, icon, none) => runs.length ? runs.map((t) => ({ icon, title: t.cmd || t.tool, sub: t.res ? lastLine(t.res) : t.tool, right: tr(RIGHT[t.status]) ?? dur(t.dur), tone: t.status === 'failed' ? 'fail' : t.status === 'running' ? 'live' : null }))
  : [{ icon, title: none, sub: '' }];
// the "site" each role's page sits on (paintPage header): its name and menu; pages on someone else's site (Google Play,
// payment docs) bring their own
const SITE = {
  Gold_Team: { name: 'Bengkelin HQ', nav: ['Tim', 'Rencana', 'Roadmap'] }, Cyan_Code: { name: 'Bengkelin · Kode', nav: ['Layar', 'Build', 'Navigasi', 'Ikon'] },
  Red_Shield: { name: 'Bengkelin · QA', nav: ['Test', 'Audit', 'Regresi'] }, Green_Gear: { name: 'Bengkelin · Rilis', nav: ['Rilis', 'Versi', 'Signing', 'Backup'] },
  Orange_Database: { name: 'Bengkelin · Data', nav: ['Data', 'Database', 'Sinkronisasi', 'Kontrak'] }, Purple_Card: { name: 'Bengkelin · Billing', nav: ['Langganan', 'Kasir', 'Tagihan'] },
  Green_Chart: { name: 'Bengkelin · Growth', nav: ['Riset', 'Listing', 'Kata kunci', 'Analitik'] }, Pink_Headset: { name: 'Bengkelin · Dukungan', nav: ['Bantuan', 'Notifikasi', 'Laporan bug', 'Panduan'] },
};
const hostOf = (u) => { try { return new URL(/^https?:/.test(u) ? u : `https://${u}`).host; } catch { return u; } };
const result = (x) => (!x ? null : x.status === 'failed' ? { text: tr('Gagal'), tone: 'fail' } : x.status === 'succeeded' ? { text: t('Lulus · {0}', dur(x.dur)), tone: 'live' } : x.status === 'running' ? { text: tr('Berjalan…'), tone: 'live' } : null);
const ROLE_PAGES = {
  Gold_Team: (s, d, tools, all) => { // the CEO: who of the team is on what, and what waits for the owner
    const team = all.filter((o) => o.tag !== 'Gold_Team' && o.session), on = (st) => team.filter((o) => st(o.session.status));
    const busy = on((x) => ['running', 'starting', 'background'].includes(x)), need = on((x) => STATUS[x]?.action), done = on((x) => x === 'complete');
    return { icon: 'crown', address: addr(s, s.branch), title: s.title || tr('Ringkasan tim'),
      items: team.length ? team.map((o) => ({ icon: ICON[ROLES[o.tag].icon] ? ROLES[o.tag].icon : 'files', title: tr(ROLES[o.tag].role), sub: `${ROLES[o.tag].name} · ${o.session.title || ''}`,
        right: tr(STATUS[o.session.status]?.id || o.session.status), tone: STATUS[o.session.status]?.action ? 'warn' : busy.includes(o) ? 'live' : null })) : [{ icon: 'handoff', title: tr('Belum ada sub-agen di sesi ini'), sub: '' }],
      details: [[tr('Rencana'), d?.todos?.length ? t('{0} dari {1} selesai', d.todos.filter((x) => x.status === 'done').length, d.todos.length) : '—'], [tr('Perubahan'), gitLine(d)]],
      sum: { title: tr('Ringkasan tim'), rows: [[tr('Bekerja'), busy.length, busy.length ? 'live' : null], [tr('Butuh kamu'), need.length, need.length ? 'warn' : null], [tr('Selesai'), done.length]],
        total: [tr('Sub-agen'), team.length], cta: need.length ? { text: t('Tinjau {0} persetujuan', need.length), tone: 'warn' } : { text: busy.length ? tr('Tim berjalan') : tr('Tim siaga') } } };
  },
  Cyan_Code: (s, d, tools) => {
    const f = edited(tools, UI_FILE), runs = tools.filter((t) => ['build', 'lint', 'test'].includes(t.kind)), b = runs[0];
    return { icon: 'code', address: addr(s, f[0]?.file && dirOf(f[0].file) + '/' + base(f[0].file)), title: f[0] ? base(f[0].file) : tr('Perubahan layar'),
      items: fileItems(f, 'code', tr('Belum ada perubahan UI')), details: [[tr('Build terakhir'), b ? b.cmd || b.tool : '—'], [tr('Perubahan git'), gitLine(d)]],
      sum: { title: tr('Ringkasan UI'), rows: [[tr('File UI'), f.length], [tr('Build / lint'), runs.length], [tr('Gagal'), runs.filter((t) => t.status === 'failed').length, runs.some((t) => t.status === 'failed') ? 'fail' : null]],
        total: [tr('Build'), b ? (b.status === 'failed' ? tr('Gagal') : b.status === 'succeeded' ? tr('Lulus') : tr('Berjalan…')) : '—'], cta: result(b) || { text: tr('Belum dibuild') } } };
  },
  Red_Shield: (s, d, tools) => {
    const runs = tools.filter((t) => ['test', 'lint'].includes(t.kind)), fails = runs.filter((t) => t.status === 'failed'), pass = runs.filter((t) => t.status === 'succeeded').length;
    const sec = tools.filter((t) => /audit|\brls\b|idor|vulnerab|secret|semgrep|policy|auth|permission/i.test(`${t.cmd || ''} ${t.file || ''}`));
    return { icon: 'shield', address: addr(s, runs[0]?.cmd), title: tr('Laporan test'), items: runItems(runs, 'flask', tr('Belum ada test dijalankan')),
      details: [[tr('Cek keamanan'), sec.length ? t('{0} cek', sec.length) : '—'], [tr('Gagal terakhir'), fails[0] ? fails[0].err || fails[0].cmd || fails[0].tool : '—']],
      sum: { title: tr('Hasil'), rows: [[tr('Lulus'), pass, pass ? 'live' : null], [tr('Gagal'), fails.length, fails.length ? 'fail' : null], [tr('Cek keamanan'), sec.length]],
        total: [tr('Total test'), runs.length], cta: fails.length ? { text: t('Penghambat rilis · {0} gagal', fails.length), tone: 'fail' } : runs.length ? { text: tr('Siap rilis'), tone: 'live' } : { text: tr('Menunggu test') } } };
  },
  Green_Gear: (s, d, tools) => {
    const step = (name, test) => ({ name, t: latest(tools, test) });
    const steps = [step('Build', (t) => t.kind === 'build'), step('Test', (t) => t.kind === 'test'), step('Lint & scan', (t) => t.kind === 'lint' || /audit|scan|secret/.test(t.cmd || '')),
      step('Package APK/AAB', PACKAGE), step('Release', RELEASE)];
    const ok = steps.filter((x) => x.t?.status === 'succeeded').length, bad = steps.find((x) => x.t?.status === 'failed'), next = steps.find((x) => !x.t || x.t.status !== 'succeeded');
    return { icon: 'package', address: addr(s, (steps.find((x) => x.t)?.t || {}).cmd), title: tr('Rilis Bengkelin'),
      items: steps.filter((x) => x.t).slice(0, 3).map((x) => ({ icon: 'layers', title: tr(x.name), sub: x.t.cmd || '', right: tr(RIGHT[x.t.status]) ?? dur(x.t.dur), tone: x.t.status === 'failed' ? 'fail' : x.t.status === 'running' ? 'live' : null })).concat(steps.some((x) => x.t) ? [] : [{ icon: 'layers', title: tr('Belum ada tahap rilis'), sub: tr('Build · Test · Lint · Paket · Rilis') }]),
      details: [[tr('Tahap berikutnya'), next ? tr(next.name) : '—'], [tr('Perubahan'), gitLine(d)]],
      sum: { title: tr('Alur rilis'), rows: [[tr('Lulus'), ok, ok ? 'live' : null], [tr('Gagal'), bad ? 1 : 0, bad ? 'fail' : null], [tr('Build'), tools.filter((x) => x.kind === 'build').length]],
        total: [tr('Tahap'), t('{0} dari {1}', ok, steps.length)], cta: bad ? { text: t('{0} gagal', tr(bad.name)), tone: 'fail' } : ok === steps.length ? { text: tr('Siap rilis'), tone: 'live' } : { text: next ? t('Berikutnya: {0}', tr(next.name)) : tr('Menunggu') } } };
  },
  Orange_Database: (s, d, tools) => {
    const f = edited(tools, DATA_FILE), db = tools.filter((t) => /supabase|psql|sql|migrat|room|prisma/i.test(t.cmd || '')), mig = f.filter((t) => /migrat/i.test(t.file));
    return { icon: 'database', address: addr(s, f[0]?.file && dirOf(f[0].file) + '/' + base(f[0].file)), title: tr('Data & migrasi'), items: fileItems(f, 'database', tr('Belum ada perubahan data/')),
      details: [[tr('Perintah DB terakhir'), db[0]?.cmd || '—'], [tr('Perubahan git'), gitLine(d)]],
      sum: { title: tr('Skema'), rows: [[tr('File data'), f.length], [tr('Migrasi'), mig.length], [tr('Perintah DB'), db.length]],
        total: [tr('Status'), db.some((t) => t.status === 'failed') ? tr('Gagal') : f.length ? tr('Berubah') : '—'], cta: result(db[0]) || { text: f.length ? tr('Skema berubah') : tr('Belum ada perubahan') } } };
  },
  Purple_Card: (s, d, tools) => {
    const f = edited(tools, BILL_FILE), pay = tools.filter((x) => /billing|purchase|subscri|entitle|paywall|trial|qris|midtrans|xendit|invoice/i.test(x.cmd || ''));
    return { icon: 'files', address: addr(s, f[0]?.file && dirOf(f[0].file) + '/' + base(f[0].file)), title: tr('Langganan & pembayaran'), items: fileItems(f, 'files', tr('Belum ada perubahan billing/')),
      details: [[tr('Uji pembayaran'), pay[0] ? pay[0].cmd : '—'], [tr('Perubahan git'), gitLine(d)]],
      sum: { title: tr('Ringkasan billing'), rows: [[tr('File billing'), f.length], [tr('Uji pembayaran'), pay.length], [tr('Gagal'), pay.filter((x) => x.status === 'failed').length, pay.some((x) => x.status === 'failed') ? 'fail' : null]],
        total: [tr('Status'), pay[0] ? (pay[0].status === 'failed' ? tr('Gagal') : tr('Lulus')) : '—'], cta: result(pay[0]) || { text: f.length ? tr('Siap ditinjau') : tr('Belum ada perubahan') } } };
  },
  Green_Chart: (s, d, tools) => {
    const web = tools.filter((t) => WEB.test(t.tool)), read = web.filter((t) => t.status === 'succeeded').length;
    const host = (u) => { try { return new URL(u).host; } catch { return u; } }, list = edited(tools, (f) => /fastlane|metadata|listing|store|strings\.xml|analytic|event|metric|review/i.test(f));
    return { icon: 'globe', address: web[0] ? whereOf(web[0]) : addr(s, ''), title: tr('Riset pasar & ASO'),
      items: web.length ? web.map((x) => ({ icon: x.tool === 'WebSearch' ? 'search' : 'globe', title: x.res ? firstLine(x.res) : x.q || host(x.cmd || x.file || x.tool),
        sub: x.res ? whereOf(x) : x.tool === 'WebSearch' ? tr('search') : tr('page'), right: x.status === 'succeeded' ? tr('read') : tr(RIGHT[x.status]), tone: x.status === 'failed' ? 'fail' : null }))
        : [{ icon: 'globe', title: tr('Belum ada riset Play Store / web'), sub: '' }],
      details: [[tr('Listing / metrik'), list[0] ? base(list[0].file) : '—'], [tr('Perubahan git'), gitLine(d)]],
      sum: { title: tr('Riset'), rows: [[tr('Sumber'), web.length], [tr('Dibaca'), read, read ? 'live' : null], [tr('File listing'), list.length]],
        total: [tr('Temuan'), t('{0} sumber', web.length)], cta: { text: web.length ? t('{0} sumber dibaca', read) : tr('Belum ada riset') } } };
  },
  Pink_Headset: (s, d, tools) => {
    const tl = d?.timeline || [], asks = askedOf(d), docs = edited(tools, DOC_FILE);
    return { icon: 'headset', address: addr(s, docs[0]?.file && base(docs[0].file)), title: tr('Bantuan pelanggan'),
      items: [...docs.map((t) => ({ icon: 'message', title: base(t.file), sub: tr('FAQ / help'), right: tr('diubah') })), ...asks.slice(-2).map((e) => ({ icon: 'alert', title: tr(e.summary), sub: tr('question'), tone: 'warn' }))].slice(0, 3)
        .concat(docs.length || asks.length ? [] : [{ icon: 'message', title: tr('Belum ada keluhan / FAQ diproses'), sub: '' }]),
      details: [[tr('Pesan'), tl.filter((e) => e.type === 'message').length], [tr('Perubahan git'), gitLine(d)]],
      sum: { title: tr('Dukungan'), rows: [[tr('Dokumen'), docs.length], [tr('Pertanyaan'), asks.length, asks.length ? 'warn' : null], [tr('Pesan'), tl.filter((e) => e.type === 'message').length]],
        total: [tr('Terbuka'), asks.length], cta: asks.length ? { text: t('Jawab {0} pertanyaan', asks.length), tone: 'warn' } : { text: tr('Semua terjawab') } } };
  },
};

// Many pages per role, one on the glass: the one for what the agent is doing right now (owner, 2026-10-18: "banyak
// holo data sesuai role ... disesuaikan isinya secara real time ... ga semua holo bisa muncul, itu sesuai apa yang agen
// kerjakan, misal ... agen pink ... keluhan ... di google play store"). Each page has a trigger; the page whose trigger
// matches the agent's newest tool wins (a context page wins a tie with the role's main page), so the glass changes as
// the feed does. The hook keeps WebFetch's host only and no tool output (hook.mjs, privacy): pages show what the agent
// opened and ran, never invented content.
// a review line's rating ("★1 …", "2 bintang …", "rating: 4 …") and the line without it
export const starsOf = (l) => {
  const m = l.match(/★\s*([1-5])(?!\d)|\b([1-5])\s*(?:★|bintang\b|stars?\b)|\brating\s*:?\s*([1-5])\b/i);
  return { stars: m ? +(m[1] || m[2] || m[3]) : null, text: m ? l.replace(m[0], '').replace(/^[\s·:—-]+/, '').trim() : l };
};
const askedOf = (d) =>(d?.timeline || []).filter((e) => e.type === 'input' || /AskUserQuestion/.test(e.summary));
const SEC = (t) => /audit|\brls\b|idor|vulnerab|secret|semgrep|policy|auth|permission/i.test(`${t.cmd || ''} ${t.file || ''}`);
const DB = (t) => /supabase|psql|sql|migrat|room|prisma/i.test(t.cmd || '');
const PLAY = (t) => (t.tool === 'WebFetch' && /play\.google\.com/.test(t.cmd || '')) || /play.?console|androidpublisher/i.test(`${t.tool} ${t.cmd || ''}`);
const REVIEWS = (t) => PLAY(t) || /review|ulasan|rating/i.test(`${t.tool} ${t.cmd || ''}`);
const PAY_DOCS = (t) => t.tool === 'WebFetch' && /midtrans|xendit|stripe|qris|revenuecat|developer\.android\.com/.test(t.cmd || '');
const CI_FILE = /build\.gradle|gradle\.properties|version|signing|keystore|(^|[\\/])(ci|scripts|\.github)[\\/]/i, LISTING_FILE = /fastlane|metadata|listing|store|strings\.xml/i;
const ago = (ts) => (ts ? t('{0} lalu', since(ts)) : '—');
// a page / search / MCP call: what it returned (hook storeResults) over where it was, else where it was over when
const whereOf = (x) => x.path || x.q || (x.tool === 'WebFetch' ? x.cmd || 'web' : x.tool.replace(/^mcp__/, '').replace(/__/g, ' · '));
const webItems = (hits, none) => hits.length ? hits.slice(0, 3).map((x) => ({ icon: 'globe', title: x.res ? firstLine(x.res) : whereOf(x),
  sub: x.res ? `${whereOf(x)} · ${ago(x.startedAt)}` : ago(x.startedAt), right: tr(RIGHT[x.status]) ?? dur(x.dur), tone: x.status === 'failed' ? 'fail' : x.status === 'running' ? 'live' : null })) : [{ icon: 'globe', title: none, sub: '' }];
const live = (hits) => hits.some((x) => x.status === 'running') ? { text: tr('Live'), tone: 'live' } : null;
const ROLE_TRIGGER = { // what brings each role's main page (ROLE_PAGES) back to the glass
  Gold_Team: (x) => x.tool === 'Task' || x.tool === 'Agent', Cyan_Code: (x) => EDIT.test(x.tool) && UI_FILE.test(x.file || ''),
  Red_Shield: (x) => ['test', 'lint'].includes(x.kind), Green_Gear: (x) => x.kind === 'build' || PACKAGE(x) || RELEASE(x),
  Orange_Database: (x) => EDIT.test(x.tool) && DATA_FILE.test(x.file || ''), Purple_Card: (x) => EDIT.test(x.tool) && BILL_FILE.test(x.file || ''),
  Green_Chart: (x) => WEB.test(x.tool), Pink_Headset: (x) => (EDIT.test(x.tool) && DOC_FILE.test(x.file || '')) || x.tool === 'AskUserQuestion',
};
const ROLE_CONTEXT = {
  Gold_Team: [{ when: (x) => x.tool === 'TodoWrite', page: (s, d) => { const todos = d?.todos || [], done = todos.filter((x) => x.status === 'done').length, next = todos.find((x) => x.status !== 'done');
    return { icon: 'plan', address: addr(s, tr('Rencana')), title: tr('Rencana CEO'),
      items: todos.length ? [...todos.filter((x) => x.status !== 'done'), ...todos.filter((x) => x.status === 'done')].map((x) => ({ icon: x.status === 'done' ? 'check' : 'steps', title: x.subject, sub: x.status === 'done' ? tr('Selesai') : tr('Belum'), tone: x.status === 'done' ? null : 'live' }))
        : [{ icon: 'plan', title: tr('Belum ada rencana (todo)'), sub: '' }],
      details: [[tr('Berikutnya'), next ? next.subject : '—']],
      sum: { title: tr('Rencana'), rows: [[tr('Selesai'), done, done ? 'live' : null], [tr('Belum'), todos.length - done]], total: [tr('Total'), todos.length],
        cta: { text: next ? t('Berikutnya: {0}', next.subject) : todos.length ? tr('Semua selesai') : tr('Belum ada rencana') } } }; } }],
  Cyan_Code: [{ when: (x) => ['build', 'lint'].includes(x.kind), page: (s, d, tools, all, hits) => ({ icon: 'code', badge: live(hits), address: addr(s, hits[0]?.cmd), title: tr('Build aplikasi'),
    items: runItems(hits.slice(0, 3), 'code', ''), details: [[tr('Terakhir'), ago(hits[0]?.startedAt)], [tr('Perubahan UI'), t('{0} file', edited(tools, UI_FILE).length)]],
    sum: { title: tr('Build & lint'), rows: [[tr('Lulus'), hits.filter((x) => x.status === 'succeeded').length], [tr('Gagal'), hits.filter((x) => x.status === 'failed').length, hits.some((x) => x.status === 'failed') ? 'fail' : null]],
      total: [tr('Total'), hits.length], cta: result(hits[0]) || { text: tr('Berjalan…') } } }) }],
  Red_Shield: [{ when: SEC, page: (s, d, tools, all, hits) => { const bad = hits.filter((x) => x.status === 'failed');
    return { icon: 'shield', badge: live(hits), address: addr(s, hits[0]?.cmd || (hits[0]?.file && base(hits[0].file))), title: tr('Audit keamanan'),
      items: hits.slice(0, 3).map((x) => x.file && !x.cmd ? { icon: 'shield', title: base(x.file), sub: dirOf(x.file), right: tr('diperiksa') } : runItems([x], 'shield', '')[0]),
      details: [[tr('Cakupan'), 'RLS · IDOR · secret · auth'], [tr('Terakhir'), ago(hits[0]?.startedAt)]],
      sum: { title: tr('Keamanan'), rows: [[tr('Cek'), hits.length], [tr('Temuan / gagal'), bad.length, bad.length ? 'fail' : null]], total: [tr('Status'), bad.length ? tr('Ada temuan') : tr('Aman sejauh ini')],
        cta: bad.length ? { text: t('Penghambat rilis · {0} gagal', bad.length), tone: 'fail' } : { text: tr('Lanjut audit') } } }; } }],
  Green_Gear: [{ when: (x) => EDIT.test(x.tool) && CI_FILE.test(x.file || ''), page: (s, d, tools) => { const f = edited(tools, CI_FILE);
    return { icon: 'package', address: addr(s, f[0]?.file && dirOf(f[0].file) + '/' + base(f[0].file)), title: tr('Versi & CI'), items: fileItems(f.slice(0, 3), 'package', ''),
      details: [[tr('Build terakhir'), latest(tools, (x) => x.kind === 'build')?.cmd || '—'], [tr('Perubahan git'), gitLine(d)]],
      sum: { title: tr('Konfigurasi rilis'), rows: [[tr('File CI / versi'), f.length], [tr('Build'), tools.filter((x) => x.kind === 'build').length]], total: [tr('Status'), tr('Berubah')],
        cta: { text: tr('Perlu build ulang') } } }; } }],
  Orange_Database: [{ when: DB, page: (s, d, tools, all, hits) => ({ icon: 'database', badge: live(hits), address: addr(s, hits[0]?.cmd), title: tr('Database & sinkron'),
    items: runItems(hits.slice(0, 3), 'database', ''), details: [[tr('File data'), t('{0} file', edited(tools, DATA_FILE).length)], [tr('Terakhir'), ago(hits[0]?.startedAt)]],
    sum: { title: tr('Database'), rows: [[tr('Perintah'), hits.length], [tr('Gagal'), hits.filter((x) => x.status === 'failed').length, hits.some((x) => x.status === 'failed') ? 'fail' : null]],
      total: [tr('Migrasi'), hits.filter((x) => /migrat/i.test(x.cmd || '')).length], cta: result(hits[0]) || { text: tr('Berjalan…') } } }) }],
  Purple_Card: [{ when: PAY_DOCS, page: (s, d, tools, all, hits) => ({ icon: 'files', badge: live(hits), address: hits[0]?.path || hits[0]?.cmd || 'web', title: tr('Dokumentasi pembayaran'),
    site: { name: hostOf(hits[0]?.cmd || 'web'), nav: ['Dokumentasi', 'API'] },
    items: webItems(hits, ''), details: [[tr('File billing'), t('{0} file', edited(tools, BILL_FILE).length)], [tr('Terakhir'), ago(hits[0]?.startedAt)]],
    sum: { title: tr('Integrasi'), rows: [[tr('Halaman dibaca'), hits.filter((x) => x.status === 'succeeded').length], [tr('Penyedia'), [...new Set(hits.map((x) => x.cmd))].length]],
      total: [tr('Sumber'), hits[0]?.cmd || '—'], cta: { text: tr('Menyusun integrasi') } } }) }],
  Green_Chart: [{ when: (x) => PLAY(x) || (EDIT.test(x.tool) && LISTING_FILE.test(x.file || '')), page: (s, d, tools, all, hits) => { const web = hits.filter((x) => !x.file), f = edited(tools, LISTING_FILE);
    return { icon: 'globe', badge: live(hits), address: web[0]?.path || 'play.google.com › store', title: tr('Listing Play Store'), site: { name: 'Google Play', nav: ['Aplikasi', 'Listing', 'Ulasan'] },
      items: [...webItems(web, '').filter((x) => x.title), ...fileItems(f, 'files', '').filter((x) => x.title)].slice(0, 3),
      details: [[tr('Dibuka'), t('{0} kali', web.length)], [tr('Terakhir'), ago(hits[0]?.startedAt)]],
      sum: { title: tr('ASO'), rows: [[tr('Halaman toko'), web.length], [tr('File listing'), f.length]], total: [tr('Sumber'), 'Google Play'],
        cta: { text: f.length ? tr('Listing diperbarui') : tr('Membaca listing') } } }; } }],
  Pink_Headset: [{ when: REVIEWS, page: (s, d, tools, all, hits) => {
    const asks = askedOf(d), docs = edited(tools, DOC_FILE), read = hits.filter((x) => x.status === 'succeeded').length, got = hits.find((x) => x.res);
    // the reviews themselves, one per line of what the page / tool returned, its star rating read off the line;
    // 1-2 stars stand out (the complaints)
    const revs = (got ? got.res.split('\n').filter(Boolean) : []).map(starsOf), low = (r) => r.stars != null && r.stars <= 2, rated = revs.filter((r) => r.stars != null);
    const avg = rated.length ? (rated.reduce((q, r) => q + r.stars, 0) / rated.length).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—';
    return { icon: 'headset', badge: live(hits), address: hits[0].path || 'play.google.com/console › ulasan', title: tr('Ulasan Google Play'),
      site: { name: 'Google Play Console', nav: ['Ringkasan', 'Ulasan', 'Statistik'] }, meta: ago(hits[0]?.startedAt),
      chips: revs.length ? [[tr('Semua'), revs.length], [tr('Bintang 1–2'), revs.filter(low).length, 'warn'], [tr('Bintang 3–5'), rated.length - revs.filter(low).length]] : null,
      items: revs.length ? revs.slice(0, 3).map((r) => ({ who: tr('Pengguna Google Play'), stars: r.stars, text: r.text, sub: ago(got.startedAt), tone: low(r) ? 'warn' : null })) : webItems(hits, ''),
      sum: { title: tr('Rating'), big: avg, hist: [5, 4, 3, 2, 1].map((n) => rated.filter((r) => r.stars === n).length),
        rows: [[tr('Pertanyaan ke kamu'), asks.length, asks.length ? 'warn' : null], [tr('FAQ diubah'), docs.length]],
        total: [tr('Halaman dibaca'), read], cta: hits.some((x) => x.status === 'running') ? { text: tr('Membaca ulasan…'), tone: 'live' } : revs.some(low) ? { text: t('Balas {0} keluhan', revs.filter(low).length), tone: 'warn' } : { text: tr('Ulasan sudah dibaca') },
        note: revs.length ? null : { text: tr('Isi ulasan belum tersedia'), tone: 'muted' } } }; } }],
};
// The rest of each robot's job in Bengkelin (owner: "bukan cuma pink ya, tapi semua robot ... role dan detail tugas
// masing masing"; roles.js keywords and the app's UI_UX_SPEC parts): one page per topic, up when the agent's newest
// tool touches it - a file it edits or reads, a command it runs, a site it opens. The pages above win a tie (later).
const TOPICS = {
  Gold_Team: [['Roadmap & PRD', 'plan', /roadmap|\bprd\b|ui_ux_spec|scope|priorit/i]],
  Cyan_Code: [['Navigasi', 'steps', /navigasi|navigation|navhost|navgraph|route/i], ['Pengaturan', 'layers', /pengaturan|settings/i],
    ['Ikon & launcher', 'files', /ikon|icon|launcher|drawable|mipmap/i], ['Onboarding', 'steps', /onboarding/i]],
  Red_Shield: [['Uji regresi', 'flask', /regression|regresi|e2e|espresso|androidtest|instrument/i]],
  Green_Gear: [['Signing & keystore', 'shield', /signing|keystore|\bsign\b/i], ['Backup', 'database', /backup/i], ['Knowledge graph', 'layers', /graphify|knowledge.?graph/i]],
  Orange_Database: [['Sinkronisasi', 'database', /sync|sinkron|offline|worker/i], ['Work order', 'files', /work.?order/i],
    ['Kontrak lintas modul', 'layers', /kontrak|contract|\bapi\b|schema|skema/i], ['Keuangan & shift', 'database', /ledger|keuangan|shift/i]],
  Purple_Card: [['Kasir', 'files', /kasir|\bpos\b|checkout|cart/i], ['Langganan', 'files', /subscri|langganan|plus\b|trial|paywall|entitle/i],
    ['Tagihan & invoice', 'files', /invoice|tagihan|receipt|struk/i], ['Play Billing', 'package', /play.?billing|billingclient|purchase/i]],
  Green_Chart: [['Kata kunci ASO', 'search', /keyword|kata.?kunci|\baso\b/i], ['Rating & ulasan', 'globe', /review|rating|ulasan/i],
    ['Analitik & metrik', 'layers', /analyti|metri[ck]|event|conversion|retention/i]],
  Pink_Headset: [['Notifikasi', 'clock', /notif|push|fcm|reminder/i], ['Laporan bug', 'bug', /bug.?report|crash|\banr\b|crashlytics/i],
    ['Panduan pengguna', 'message', /onboarding.?guide|panduan|tutorial|guide/i]],
};
const textOf = (x) => `${x.tool} ${x.cmd || ''} ${x.file || ''}`;
const topicPage = (title, icon) => (s, d, tools, all, hits) => {
  const files = [...new Map(hits.filter((x) => x.file).map((x) => [x.file, x])).values()], web = hits.filter((x) => x.tool === 'WebFetch'), runs = hits.filter((x) => x.cmd && x.tool !== 'WebFetch');
  const items = [...files.map((x) => ({ icon, title: base(x.file), sub: dirOf(x.file), right: x.status === 'failed' ? tr('failed') : !EDIT.test(x.tool) ? tr('dibaca') : x.tool === 'Write' ? tr('baru') : tr('diubah'), tone: x.status === 'failed' ? 'fail' : null })),
    ...runItems(runs, icon, '').filter((x) => x.title), ...webItems(web, '').filter((x) => x.title)].slice(0, 3);
  return { icon, badge: live(hits), address: addr(s, hits[0].file ? dirOf(hits[0].file) + '/' + base(hits[0].file) : hits[0].cmd), title: tr(title), items,
    details: [[tr('Terakhir'), ago(hits[0].startedAt)], [tr('Perubahan git'), gitLine(d)]],
    sum: { title: tr('Ringkasan'), rows: [[tr('File'), files.length], [tr('Perintah'), runs.length], [tr('Halaman dibaca'), web.length]],
      total: [tr('Status'), hits[0].status === 'failed' ? tr('Gagal') : hits[0].status === 'running' ? tr('Berjalan…') : tr('Dikerjakan')],
      cta: result(runs[0]) || { text: files.some((x) => EDIT.test(x.tool)) ? tr('Sedang diubah') : tr('Sedang dibaca') } } };
};
for (const [tag, list] of Object.entries(TOPICS)) ROLE_CONTEXT[tag] = [...list.map(([title, icon, re]) => ({ when: (x) => re.test(textOf(x)), page: topicPage(title, icon) })), ...ROLE_CONTEXT[tag]];

export function pickPage(tag, s, d, tools, all) {
  const at = (when) => { const i = when ? tools.findIndex(when) : -1; return i < 0 ? Infinity : i; };
  let best = null, bi = at(ROLE_TRIGGER[tag]);
  for (const v of ROLE_CONTEXT[tag] || []) { const i = at(v.when); if (i <= bi && i < Infinity) { bi = i; best = v; } }
  return best ? best.page(s, d, tools, all, tools.filter(best.when)) : ROLE_PAGES[tag]?.(s, d, tools, all);
}

// ---------- the cluster ----------
export function createCluster(tag) {
  const group = new THREE.Group(), inner = new THREE.Group();
  group.add(inner); group.scale.setScalar(U); group.visible = false;
  const cards = new Map(), R = ROLES[tag];
  let session = null, feed = null, all = [], beat = 0, beatSig = '', vis = 0, near = 1, pop = 0, aspect = 1.6, fontsReady = false;
  // the composed cards, redone on new data (set) or every 250 ms for the ticking clocks - compose runs regexes over up
  // to 100 tools, too much for every frame; sigOf: each card's JSON as composed (tick adds .ratio to the spec later)
  let specs = null, specsAt = 0;
  const sigOf = new WeakMap();
  const popAt = new THREE.Vector3(), popUp = new THREE.Vector3();
  document.fonts?.load('600 40px Urbanist').then(() => { fontsReady = true; for (const c of cards.values()) c.sig = ''; }).catch(() => {});

  function set(s, d, others) {
    session = s && s.status !== 'ended' ? s : null; feed = d || null; all = others || []; specs = null;
    const sig =session ? [session.status, d?.tools?.[0]?.id, d?.tools?.[0]?.status].join('|') : '';
    if (sig !== beatSig) { beatSig = sig; beat = performance.now(); }
  }

  function layout(specs, t, compact) {
    const frames = FAMILY[R.family] || FAMILY.verify, fam = key(frames, t);
    const work = specs.find((c) => c.slot === 'work'), wr = work ? work.ratio : 1.7;
    const box = (p) => { const w = 1.6 * Math.max(0.88, Math.min(1.02, p.s / 0.94)); return { x: -0.09 + (p.x - 600) / 470, y: 0.08 - (p.y - 378) / 650, w, h: w / wr }; };
    const wa = box(fam), wf = box(frames[frames.length - 1][1]); // the agent update now / where its family leaves it
    const out = new Map();
    // packed (owner, 2026-10-18: "agak rapat agar tidak bertabrakan dengan yang lain", then "masih ada banyak jarak ...
    // bisa lebih disempitkan lagi ... tapi harus tetap rapi"): one gap G everywhere. The modules ride G right of the
    // agent update as its family moves and shrinks it (a fixed column left half a card of empty glass after the CEO's
    // handoff); the HUD stays put over the Earlier pills, from the agent update's final left edge, the status pill ends
    // over the modules' final right edge; the reports G left of it and narrower
    // Every card on one plane Z, square to the glass (owner, 2026-10-18: the modules' top "harus sama tingginya" with
    // the main card's, "secara visual enak dilihat dan terasa modern"): SAMS's depths (.1 modules, .2 main, .25 pills)
    // and the main card's -3° turn put the tops at different heights from our raised camera.
    const G = 0.025, Z = 0.2, hy = wf.y + wf.h / 2 + 2 * G + 0.13, SXf = wf.x + wf.w / 2 + G + 0.92;
    // compact (every glass but the one in full, office3d glassLevels): only the status pill, over the agent's head
    // (tick turns it to the camera and keeps it readable from afar)
    for (const c of specs) {
      if (c.slot === 'hud') out.set(c, { x: wf.x - wf.w / 2 + 0.76, y: hy, z: Z, w: 1.52, h: 0.09 });
      else if (c.slot === 'status') out.set(c, compact ? { x: 0, y: 0.05, z: 0, w: pillSize({ ...c, head: true })[0], h: 0.09 } : { x: SXf - 0.31, y: hy, z: Z, w: 0.62, h: 0.09 });
      else if (c.slot === 'work') out.set(c, { ...wa, z: Z, rz: rad(fam.r) });
    }
    // one column on the right (w .92, from the main card's top down to -.95, gap G): the first module, then the
    // reports (the terminal), then the other modules. The reports used to stand left of the main card, which put the
    // full glass 2.1 m wide over the neighbour's desk (owner, 2026-10-18, "apa ga tabrakan"); now it is 1.5 m
    const st = specs.filter((c) => c.slot === 'stack'), col = [...st.slice(0, 1), ...specs.filter((c) => c.slot === 'report'), ...st.slice(1)];
    let top = wa.y + wa.h / 2;
    for (const c of col) {
      const w = c.slot === 'report' ? 0.92 : c.w || 0.92, h = c.slot !== 'report' && c.h || w / c.ratio;
      if (top - h < -0.95) continue; // a later, shorter card may still fit
      out.set(c, { x: wa.x + wa.w / 2 + G + w / 2, y: top - h / 2, z: Z, w, h }); top -= h + G;
    }
    // Earlier pills just above the main card, summary pills below it
    const wb = work ? out.get(work) : { x: -0.09, y: 0.08, w: 1.6, h: 0.55 };
    specs.filter((c) => c.slot === 'earlier').forEach((c, f) => out.set(c, { x: wb.x - wb.w / 2 + 0.23 + f * (0.46 + G), y: wb.y + wb.h / 2 + G + 0.0425, z: Z, w: 0.46, h: 0.085 }));
    specs.filter((c) => c.slot === 'stack' && c.kind === 'pill').forEach((c) => { const q = out.get(c); if (q) [q.w, q.h] = pillSize(c); });
    specs.filter((c) => c.slot === 'pill').forEach((c, f) => {
      const v = YE(Math.min(1, Math.max(0, (t - 180 - f * 110) / 740))), [w, h] = pillSize(c);
      out.set(c, { x: wb.x - wb.w / 2 + w / 2, y: wb.y - wb.h / 2 - G - h / 2 - f * (h + G) + (1 - v) * 0.06, z: Z, w, h });
    });
    return out;
  }

  function tick(now, dt, anchor, camera, anim, level, fit, yaw, over) { // yaw: the way the glass faces (square to its desk)
    // level (office3d glassLevels): 2 the full glass, 1 its status pill only, 0 nothing; over: just over the agent's head
    if (fit) level = 2;
    vis += ((session && level > 0 ? 1 : 0) - vis) * Math.min(1, dt * 6);
    group.visible = vis > 0.01;
    if (!group.visible) return;
    // the full glass only for the cluster office3d picks; otherwise just its status pill over the agent's head, turned to
    // the camera and grown with the distance (up to 4x, 1.5 m wide - desks are 1.9 m apart) so it reads from the home view
    near += ((level === 2 ? 1 : 0) - near) * (anim ? Math.min(1, dt * 4) : 1);
    group.position.copy(anchor);
    if (over) group.position.lerp(over, 1 - near);
    if (anim) group.position.y += Math.sin(now / 1000 * 0.9 + anchor.x) * 0.012;
    const far = 1 - near, toCam = Math.atan2(camera.position.x - anchor.x, camera.position.z - anchor.z);
    group.rotation.set(0, yaw + Math.atan2(Math.sin(toCam - yaw), Math.cos(toCam - yaw)) * far, 0);
    const grow = 1 + (Math.min(4, Math.max(1, camera.position.distanceTo(anchor) / 3.5)) - 1) * far;
    if (!specs || now - specsAt > 250) {
      specs = session ? compose(tag, session, feed, all) : []; specsAt = now;
      for (const c of specs) sigOf.set(c, JSON.stringify(c).replace(/"(\d+[sm]|\d+h)"/g, '"t"')); // the ticking clock alone doesn't retype
    }
    const keep = new Set();
    let late = false; // a card painted now that changed while unseen: the poses jump to where they would have glided
    for (const c of specs) {
      const k = c.key; keep.add(k);
      let card = cards.get(k);
      if (!card) { card = makeCard(c, cards.size * 7 + tag.length); cards.set(k, card); inner.add(card.pivot); }
      card.spec = c;
      const head = c.slot === 'status' && near < 0.5; // closed glass: the pill over the head, as wide as its words
      const sig = `${sigOf.get(c)}|${fontsReady}|${head}`;
      if (sig !== card.want) { card.want = sig; card.wantAt = now; } // when this content came, for its typing if painted later
      // painted only where it can be seen - the open glass, the status pill, a card still fading out - and once at its
      // birth (its canvas gives its size); the rest when it shows
      const seen = !card.u.uContent.value || near > 0.5 || c.slot === 'status' || card.vis > 0.01;
      if (seen && (sig !== card.sig || (c.live && now - (card.paintedAt || 0) > 1000))) {
        const retype = sig !== card.sig; card.sig = sig; card.paintedAt = now; late ||= retype && card.wantAt < now;
        const p = PAINT[c.kind === 'pill' ? 'pill' : c.kind]({ accent: R.accent, avatar: ICON[R.icon] ? R.icon : 'files', ...c, head }); // the robot's colour + mark
        card.u.uContent.value?.dispose(); card.u.uRank.value?.dispose();
        const tex = new THREE.CanvasTexture(p.c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
        const rank = new THREE.CanvasTexture(p.r); rank.colorSpace = THREE.NoColorSpace; rank.generateMipmaps = false; rank.minFilter = rank.magFilter = THREE.NearestFilter;
        card.u.uContent.value = tex; card.u.uRank.value = rank; card.chars = p.n; c.ratio = p.w / p.h;
        if (card.born < 0) { card.born = now; card.typedAt = now; } else if (retype && !c.live) card.typedAt = card.wantAt - 200;
      }
      c.ratio = card.u.uContent.value.image.width / card.u.uContent.value.image.height;
    }
    for (const [k, card] of cards) if (!keep.has(k)) { card.pivot.removeFromParent(); card.u.uContent.value?.dispose(); card.u.uRank.value?.dispose(); card.front.geometry.dispose(); cards.delete(k); }
    const t = anim ? now - beat : 4800, poses = layout(specs, t, near < 0.5);
    const shown = (c) => near > 0.5 || c.slot === 'status';
    // SAMS's origin: the agent update straight in front of the agent's face, the modules off to its right (owner,
    // 2026-10-18, samsai close-up); centred on the anchor only while popped out to fill the screen
    let lo = Infinity, hi = -Infinity, ylo = Infinity, yhi = -Infinity;
    for (const [c, q] of poses) if (shown(c)) { lo = Math.min(lo, q.x - q.w / 2); hi = Math.max(hi, q.x + q.w / 2); ylo = Math.min(ylo, q.y - q.h / 2); yhi = Math.max(yhi, q.y + q.h / 2); }
    if (lo < hi) inner.position.x += (-(lo + hi) / 2 * pop - inner.position.x) * (anim ? Math.min(1, dt * 3) : 1);
    for (const c of specs) {
      const card = cards.get(c.key), pose = poses.get(c);
      const show = pose && shown(c);
      const target = pose || card.pose || { x: 0, y: 0, z: 0, w: 1, h: 0.1 };
      if (!card.pose) card.pose = { ...target, rx: 0, ry: 0, rz: 0 };
      else if (late && show && card.vis <= 0.01) Object.assign(card.pose, target); // still unseen: no glide from stale sizes
      const k = anim ? Math.min(1, dt * 7) : 1;
      for (const f of ['x', 'y', 'z', 'w', 'h', 'rx', 'ry', 'rz']) card.pose[f] += ((target[f] || 0) - card.pose[f]) * k;
      const q = card.pose;
      card.pivot.position.set(q.x, q.y, q.z); card.pivot.rotation.set(q.rx, q.ry, q.rz);
      card.body.scale.set(q.w, q.h, 1);
      const u = card.u, age = anim ? now - card.born : 9e3;
      u.uSize.value.set(q.w, q.h); u.uRadius.value = Math.min(q.w, q.h) * (c.kind === 'pill' ? 0.5 : 0.035) * (c.kind === 'pill' ? 1 : 1);
      u.uDepth.value = Math.min(0.068, Math.min(q.w, q.h) * 0.26);
      u.uAge.value = age; u.uTime.value = now;
      u.uTyped.value = anim ? Math.max(0, (now - card.typedAt - 240) / 16) : 65535;
      u.uActive.value = c.active ? 1 : 0; u.uCue.value = c.cue || 0;
      if (c.slot === 'status') { // holo glass over the head too (owner, 2026-10-18: "buat warna ini jadi holo, jangan hitam")
        const g = GLASS[c.alert ? 'alert' : 'light'];
        u.uTop.value.set(g[0]); u.uBottom.value.set(g[1]); u.uTerminal.value = 0;
      }
      card.vis += ((show ? 1 : 0) - card.vis) * Math.min(1, dt * 5);
      u.uVis.value = card.vis * vis; card.pivot.visible = u.uVis.value > 0.01;
      card.front.userData.sessionId = session?.id ?? null;
    }
    // clicked (office3d passes fit = width / height of the free part of the view): the glass leaves the robot and fills
    // the screen 1.2 m in front of the camera, drawn over office3d's frosted scrim (owner: "jika di klik langsung
    // memperbesar gitu layarnya, ini kan terlalu kecil")
    pop += ((fit ? 1 : 0) - pop) * (anim ? Math.min(1, dt * 5) : 1);
    if (fit) aspect = fit;
    const e = pop * pop * (3 - 2 * pop);
    if (e > 0.001 && lo < hi) {
      const H = 2 * 1.2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), sc = Math.min(0.94 * H * aspect / (hi - lo), 0.86 * H / (yhi - ylo));
      camera.getWorldDirection(popAt).multiplyScalar(1.2).add(camera.position);
      popAt.addScaledVector(popUp.set(0, 1, 0).applyQuaternion(camera.quaternion), -(ylo + yhi) / 2 * sc);
      group.position.lerp(popAt, e); group.quaternion.slerp(camera.quaternion, e); group.scale.setScalar(U + (sc - U) * e);
    } else group.scale.setScalar(U * grow);
    const lift = pop > 0.001 ? 6 : 0; // over the scrim (10) and every other glass
    for (const card of cards.values()) { card.front.renderOrder = 6 + lift; card.back.renderOrder = 5 + lift; }
  }
  return { mesh: group, set, tick, get pop() { return pop; } };
}

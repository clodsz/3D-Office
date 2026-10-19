// Hologram boards (owner's reference images): a projector on the floor throws a light fan up to a floating glass board.
// Blender builds projector, fan and rim (SAMS_Projector_* / SAMS_HoloBeam_* / SAMS_HoloFrame_*); SAMS_HoloScreen_<key>
// marks the glass (extras: board, size). Here the glass is a holo.js card with live content from the session list:
//   plan   - whiteboard: sessions grouped by area, task progress, today's focus
//   kanban - (middle) Design Board: the shown session's work as a storyboard - notes, four flows of cards, hand-offs
//   flow   - (right) Kanban & flow: the team's hand-off chain on top, the project's sessions in status columns
import * as THREE from 'three';
import { STATUS } from './status.js';
import { card, dot, SANS, MONO, INK, MUTED, OK } from './holo.js';
import { lang, t, tr } from './i18n.js';
import { base, agentLabel, agentOf, PHASES, phaseOf, cardTitle, taskBoard, LANES, MARK, planColumns, designNotes, VAULT, vaultCard, othersWaiting } from './work.js';

const PX = 640; // canvas px per metre of glass
// clickable cards of the board being drawn: [x, y, w, h, { id: session, tag: robot }] in canvas px (pick())
let HITS = [];
const hit = (x0, y0, w, h, id, tag = null, uri = null) => { if (id || uri) HITS.push([x0, y0, w, h, { id, tag, uri }]); }; // uri: an Obsidian note
const HAND = '"Segoe Print", "Comic Sans MS", cursive';
const LINE = 'rgba(27,34,48,0.1)';
const PALETTE = ['#3b82f6', '#8b5cf6', '#22a06b', '#f08a24', '#0fb5c9'];

// the fan: cyan glass-light, brightest at the lens and at its silhouette, fading toward the glass (normal blending:
// additive light vanishes on the white island)
const BEAM = {
  uniforms: { uGlow: { value: new THREE.Color('#3fe0f2') }, uCore: { value: new THREE.Color('#e9feff') }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; varying vec3 vN, vV;
    void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
      gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform vec3 uGlow, uCore; uniform float uTime; varying vec2 vUv; varying vec3 vN, vV;
    void main() {
      float up = 1.0 - vUv.y, edge = 1.0 - abs(dot(normalize(vN), vV));
      float scan = 0.85 + 0.15 * sin(vUv.y * 40.0 - uTime * 3.0);
      float streak = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(vUv.x * 6.2832 * 18.0 + 2.0 * sin(vUv.x * 31.0)), 5.0);
      vec2 cell = vec2(floor(vUv.x * 90.0), floor(vUv.y * 14.0 - uTime * 1.2));
      float mote = step(0.965, fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453));
      float a = pow(up, 0.9) * (0.2 + 0.45 * edge * edge) * scan * streak + mote * 0.35 * up;
      gl_FragColor = vec4(mix(uGlow, uCore, pow(up, 3.0)), a);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
};

const fit = (x, s, w) => { if (x.measureText(s).width <= w) return s; while (s.length > 1 && x.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; };
function wrap(x, s, w, n) {
  const out = []; let line = '';
  for (const word of s.split(/\s+/)) {
    const t = line ? line + ' ' + word : word;
    if (x.measureText(t).width <= w) { line = t; continue; }
    if (line) out.push(line); line = word;
    if (out.length === n) break;
  }
  if (out.length < n && line) out.push(line);
  if (out.length === n && out.join(' ').length < s.length) out[n - 1] = fit(x, out[n - 1] + '…', w);
  return out.slice(0, n).map((l) => fit(x, l, w));
}
const box = (x, x0, y0, w, h, r, fill, stroke) => { x.beginPath(); x.roundRect(x0, y0, w, h, r); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = 2; x.stroke(); } };
const hhmm = (ts) => (ts ? new Date(ts).toTimeString().slice(0, 5) : '—');
const [JUST, MIN, HR, DAY] = lang === 'en' ? ['just now', 'min', 'hr', 'd'] : ['baru saja', 'mnt', 'jam', 'hr'];
const ago = (ts) => { const m = Math.round((Date.now() - ts) / 60e3); return !ts ? '' : m < 1 ? JUST : m < 60 ? `${m} ${MIN}` : m < 1440 ? `${Math.floor(m / 60)} ${HR}` : `${Math.floor(m / 1440)} ${DAY}`; };
const tint = (hex, k) => { const c = new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), k); return `#${c.getHexString()}`; };
const toolLine = (s) => { const t = s.lastTool; return t ? `${t.tool}${t.cmd ? ' · ' + t.cmd : t.file ? ' · ' + tr(t.file.split(/[\\/]/).pop()) : ''}` : ''; };
function logo(x, x0, y0, s, color = '#0fb5c9') { // the robot visor mark of the references
  box(x, x0, y0, s, s, s * 0.28, color);
  box(x, x0 + s * 0.16, y0 + s * 0.3, s * 0.68, s * 0.42, s * 0.2, '#10161d');
  dot(x, x0 + s * 0.37, y0 + s * 0.51, s * 0.08, '#7ff3ff'); dot(x, x0 + s * 0.63, y0 + s * 0.51, s * 0.08, '#7ff3ff');
}
function pill(x, right, y, text, color) {
  x.font = `600 22px ${SANS}`; const w = x.measureText(text).width + 50, x0 = right - w;
  box(x, x0, y, w, 42, 21, 'rgba(255,255,255,0.75)', LINE); dot(x, x0 + 22, y + 21, 7, color);
  x.fillStyle = INK; x.fillText(text, x0 + 36, y + 10);
}
function arrow(x, x0, y0, x1, y1, color) {
  x.strokeStyle = color; x.fillStyle = color; x.lineWidth = 3; x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
  const a = Math.atan2(y1 - y0, x1 - x0); x.beginPath(); x.moveTo(x1, y1);
  x.lineTo(x1 - 12 * Math.cos(a - 0.45), y1 - 12 * Math.sin(a - 0.45)); x.lineTo(x1 - 12 * Math.cos(a + 0.45), y1 - 12 * Math.sin(a + 0.45)); x.fill();
}

// ---------- the boards (canvas 1536 x 864); owner, 2026-10-17: "digabung aja kanban dan alur aktivitas, pindah di papan
// paling kanan dan yang di tengah ganti design board seperti ini" (SAMS Design Board storyboard) ----------
const COLUMNS = [
  ['Butuh kamu', ['permission', 'input'], '#f59e0b'],
  ['Berjalan', ['running', 'starting', 'background'], '#22c55e'],
  ['Bermasalah', ['error', 'stalled', 'stale', 'unknown'], '#ef4444'], // not 'detected': no hook is no problem (owner, 2026-10-19)
  ['Selesai & idle', ['complete', 'idle'], '#8b8f96'],
];
const short = (role) => tr(role || '').split(' & ')[0];

// a sticky note of the reference: label, up to three lines, the agent and the time; slightly turned
function note(x, x0, y0, w, h, rot, bg, label, ink, text, agent, time, id = null) {
  hit(x0, y0, w, h, id, agent?.tag);
  x.save(); x.translate(x0 + w / 2, y0 + h / 2); x.rotate(rot); x.translate(-w / 2, -h / 2);
  box(x, 3, 7, w, h, 10, 'rgba(27,34,48,0.1)'); box(x, 0, 0, w, h, 10, bg);
  x.font = `600 17px ${SANS}`; x.fillStyle = ink; x.fillText(label, 18, 14);
  x.font = `500 21px ${SANS}`; x.fillStyle = INK; wrap(x, text || '—', w - 36, 2).forEach((l, k) => x.fillText(l, 18, 42 + k * 27)); // two lines: the agent line stays clear
  if (agent) { dot(x, 24, h - 22, 6, agent.color); x.font = `500 15px ${SANS}`; x.fillStyle = MUTED; x.fillText(fit(x, agent.name, w - 110), 36, h - 31); }
  x.font = `500 15px ${SANS}`; x.fillStyle = MUTED; x.textAlign = 'right'; x.fillText(time || '', w - 16, h - 31); x.textAlign = 'left';
  x.restore();
}
function curve(x, x0, y0, x1, y1, color, dash) {
  x.save(); x.strokeStyle = color; x.lineWidth = 3; if (dash) x.setLineDash([10, 8]);
  x.beginPath(); x.moveTo(x0, y0); x.bezierCurveTo(x0 + (x1 - x0) * 0.1, y1 + (y0 - y1) * 0.2, x1 - 60, y1, x1, y1); x.stroke();
  x.setLineDash([]); dot(x, x1, y1, 6, color); x.restore();
}
function drawDesign(x, list, who, W, H, team) {
  box(x, 36, 26, 212, 48, 14, 'rgba(255,255,255,0.85)', LINE); dot(x, 62, 50, 9, '#8b5cf6');
  x.font = `700 24px ${SANS}`; x.fillStyle = INK; x.fillText(tr('Design Board'), 80, 37);
  if (!team) { x.font = `500 28px ${SANS}`; x.fillStyle = MUTED; x.fillText(tr('Belum ada sesi tim.'), 40, 140); return; }
  const s = team.s, d = team.feed || {}, tools = d.tools || [];
  const cols = PHASES.map(() => []);
  for (const tl of tools) cols[phaseOf(tl)].push(tl);
  x.font = `700 30px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, s.title, 760), 270, 26);
  x.font = `500 18px ${SANS}`; x.fillStyle = MUTED; x.fillText(t('{0} kartu · {1} alur · diperbarui {2}', tools.length, PHASES.length, ago(s.lastActivityAt)), 272, 64);
  team.agents.slice(0, 8).forEach((a, i) => { const cx = W - 60 - i * 40; dot(x, cx, 50, 19, '#fff'); dot(x, cx, 50, 15, a.color); });

  // notes over the flows: what the main agent says, the decision it waits on, the next step (work.js designNotes)
  const N = designNotes(team), put = (n, x0, y0, w, h, rot) => note(x, x0, y0, w, h, rot, n.bg, tr(n.label), n.ink, n.text, n.agent, !n.at ? '' : n.rel ? ago(n.at) : hhmm(n.at), s.id);
  put(N.say, 150, 104, 300, 132, -0.03); put(N.decide, 618, 96, 300, 132, 0.02); put(N.next, 1086, 104, 300, 132, 0.035);

  // the four flows, arrows between, cards newest first; the card being worked on lifts off, tilted (the reference's drag)
  const gap = 50, cw = (W - 80 - gap * 3) / 4, top = 268, bottom = 690, ch = 92;
  PHASES.forEach(([name, , color], i) => {
    const x0 = 40 + i * (cw + gap), rows = cols[i];
    box(x, x0, top, cw, bottom - top, 16, 'rgba(255,255,255,0.5)', LINE);
    x.font = `600 21px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, `${i + 1}. ${tr(name)}`, cw - 80), x0 + 18, top + 18);
    x.font = `700 17px ${SANS}`; const n = String(rows.length), nw = x.measureText(n).width + 22;
    box(x, x0 + cw - 16 - nw, top + 14, nw, 30, 15, 'rgba(27,34,48,0.08)'); x.fillStyle = INK; x.fillText(n, x0 + cw - 16 - nw + 11, top + 20);
    if (i < 3) arrow(x, x0 + cw + 8, top + 30, x0 + cw + gap - 8, top + 30, 'rgba(27,34,48,0.45)');
    rows.slice(0, 3).forEach((tl, j) => {
      const y = top + 60 + j * (ch + 10), a = agentOf(team, tl.aid), live = tl.status === 'running';
      x.save();
      if (live) { x.translate(x0 + cw / 2 + 14, y + ch / 2 + 10); x.rotate(0.035); x.translate(-(x0 + cw / 2), -(y + ch / 2)); box(x, x0 + 16, y + 8, cw - 32, ch, 12, 'rgba(27,34,48,0.14)'); }
      box(x, x0 + 12, y, cw - 24, ch, 12, 'rgba(255,255,255,0.95)', live ? color : LINE); hit(x0 + 12, y, cw - 24, ch, s.id, a.tag);
      x.font = `600 20px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, cardTitle(tl), cw - 60), x0 + 28, y + 12);
      x.font = `600 14px ${SANS}`; const tag = short(a.role) || tl.tool, tw = x.measureText(tag).width + 16;
      box(x, x0 + 28, y + 40, tw, 22, 6, tint(a.color, 0.82)); x.fillStyle = new THREE.Color(a.color).multiplyScalar(0.7).getStyle(); x.fillText(tag, x0 + 36, y + 44);
      dot(x, x0 + 34, y + 76, 6, a.color); x.font = `500 15px ${SANS}`; x.fillStyle = MUTED;
      x.fillText(fit(x, agentLabel(a), cw - 150), x0 + 46, y + 67);
      x.textAlign = 'right'; x.fillStyle = live ? color : MUTED; x.fillText(live ? tr('sedang berjalan') : hhmm(tl.endedAt || tl.startedAt), x0 + cw - 26, y + 67); x.textAlign = 'left';
      x.restore();
    });
    if (rows.length > 3) { x.font = `600 17px ${SANS}`; x.fillStyle = MUTED; x.fillText(t('+{0} lagi', rows.length - 3), x0 + 22, bottom - 34); }
  });

  // notes under the flows: what came back from the sub-agents, what changed, who has the work now
  put(N.back, 230, 712, 290, 124, -0.035);
  curve(x, 300, 712, 52, top + 60 + ch / 2, '#8b5cf6');
  put(N.changes, 630, 712, 280, 124, 0); put(N.handed, 1040, 712, 300, 124, 0.03);
  curve(x, 1040, 760, 40 + 2 * (cw + gap) + cw / 2, bottom - 4, '#f59e0b', true);
}

// Kanban + flow in one (right): the team's hand-offs along the top (main agent -> each sub-agent in the order they
// started), the sessions of the project in status columns below, each card with its flow line (activity, tool, time)
function drawKanbanFlow(x, list, who, W, H, team, stripOnly = false) {
  logo(x, 40, 28, 60);
  x.font = `700 38px ${SANS}`; x.fillStyle = INK; x.fillText(tr('Kanban & Alur'), 116, 26);
  x.font = `500 20px ${SANS}`; x.fillStyle = MUTED; x.fillText(fit(x, t('{0} sesi · alur tim: {1}', list.length, team?.s.title || '—'), 900), 118, 72);
  pill(x, W - 40, 36, tr('Live Sync'), '#22c55e');
  // the hand-off strip
  const sy = 112, sh = 92;
  box(x, 40, sy, W - 80, sh, 16, 'rgba(255,255,255,0.55)', LINE);
  x.font = `700 16px ${SANS}`; x.fillStyle = MUTED; x.fillText(tr('Alur tim').toUpperCase(), 58, sy + 12);
  const chain = team ? [...team.agents].sort((a, b) => (a.aid ? 1 : 0) - (b.aid ? 1 : 0) || (a.startedAt || 0) - (b.startedAt || 0)).slice(0, 6) : [];
  const n = Math.max(1, chain.length), aw = 40, chw = (W - 120 - (n - 1) * aw) / n;
  chain.forEach((a, i) => {
    const x0 = 60 + i * (chw + aw), y0 = sy + 38;
    box(x, x0, y0, chw, 44, 22, tint(a.color, 0.82)); hit(x0, y0, chw, 44, team.s.id, a.tag);
    dot(x, x0 + 22, y0 + 22, 8, a.color);
    const st = STATUS[a.status] || STATUS.idle;
    x.font = `600 18px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, agentLabel(a), chw - 70), x0 + 38, y0 + 11);
    dot(x, x0 + chw - 20, y0 + 22, 7, st.color);
    if (i < n - 1) arrow(x, x0 + chw + 4, y0 + 22, x0 + chw + aw - 4, y0 + 22, 'rgba(27,34,48,0.45)');
  });
  if (!chain.length) { x.font = `500 20px ${SANS}`; x.fillStyle = MUTED; x.fillText(tr('Belum ada sesi tim.'), 60, sy + 48); }
  if (stripOnly) return; // drawKanbanWall draws the task lanes below
  // the status columns
  const gap = 16, cw = (W - 80 - gap * 3) / 4, top = 226, bottom = H - 28, ch = 124;
  COLUMNS.forEach(([name, ids, color], i) => {
    const x0 = 40 + i * (cw + gap), rows = list.filter((s) => ids.includes(s.status)).sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
    box(x, x0, top, cw, bottom - top, 18, 'rgba(27,34,48,0.045)', LINE);
    dot(x, x0 + 26, top + 30, 9, color);
    x.font = `700 22px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, tr(name), cw - 110), x0 + 44, top + 17);
    x.font = `700 18px ${SANS}`; const k = String(rows.length), kw = x.measureText(k).width + 22;
    box(x, x0 + cw - 16 - kw, top + 14, kw, 30, 15, 'rgba(27,34,48,0.08)'); x.fillStyle = INK; x.fillText(k, x0 + cw - 16 - kw + 11, top + 20);
    const max = Math.floor((bottom - top - 64) / (ch + 10));
    rows.slice(0, rows.length > max ? max - 1 : max).forEach((s, j) => {
      const y = top + 60 + j * (ch + 10), r = who(s.id), m = STATUS[s.status];
      box(x, x0 + 12, y, cw - 24, ch, 12, 'rgba(255,255,255,0.92)', LINE); hit(x0 + 12, y, cw - 24, ch, s.id);
      box(x, x0 + 12, y + 12, 6, ch - 24, 3, r.color);
      x.font = `600 20px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, s.title, cw - 64), x0 + 30, y + 12);
      x.font = `500 17px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, tr(s.activity) || '', cw - 64), x0 + 30, y + 42);
      x.font = `500 15px ${MONO}`; x.fillStyle = 'rgba(27,34,48,0.65)'; x.fillText(fit(x, toolLine(s) || s.area, cw - 64), x0 + 30, y + 68);
      dot(x, x0 + 38, y + ch - 20, 7, r.color);
      x.font = `500 15px ${SANS}`; x.fillStyle = MUTED; x.fillText(fit(x, r.name, cw - 150), x0 + 52, y + ch - 29);
      x.textAlign = 'right'; x.fillStyle = m.action ? m.color : MUTED; x.fillText(`${hhmm(s.lastActivityAt)} · ${ago(s.lastActivityAt)}`, x0 + cw - 28, y + ch - 29); x.textAlign = 'left';
    });
    if (rows.length > max) { x.font = `600 18px ${SANS}`; x.fillStyle = MUTED; x.fillText(t('+{0} lagi', rows.length - max + 1), x0 + 24, top + 60 + (max - 1) * (ch + 10) + 10); }
  });
}

function drawPlan(x, list, who, W, H) {
  box(x, 36, 28, 220, 54, 14, 'rgba(255,255,255,0.85)', LINE); dot(x, 64, 55, 10, '#f08a24');
  x.font = `700 26px ${SANS}`; x.fillStyle = INK; x.fillText(tr('Whiteboard'), 84, 41);
  x.font = `italic 600 44px ${HAND}`; x.textAlign = 'center'; x.fillStyle = '#1e3a8a'; x.fillText(tr('Rencana Kerja Tim'), W / 2 + 60, 26); x.textAlign = 'left';
  x.strokeStyle = '#3b82f6'; x.lineWidth = 3; x.beginPath(); x.moveTo(W / 2 - 150, 92); x.quadraticCurveTo(W / 2 + 60, 80, W / 2 + 270, 90); x.stroke();
  const areas = [...new Set(list.map((s) => s.area))].sort((a, b) => list.filter((s) => s.area === b).length - list.filter((s) => s.area === a).length).slice(0, 5);
  const cols = Math.max(1, areas.length), gap = 22, cw = (W - 80 - gap * (cols - 1)) / cols, top = 120, bottom = H - 150;
  areas.forEach((a, i) => {
    const x0 = 40 + i * (cw + gap), rows = list.filter((s) => s.area === a), color = PALETTE[i % PALETTE.length];
    box(x, x0, top, cw, bottom - top, 16, 'rgba(255,255,255,0.55)', LINE);
    box(x, x0 + 16, top + 16, 40, 40, 10, tint(color, 0.8)); dot(x, x0 + 36, top + 36, 9, color);
    x.font = `700 26px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, a.split(/[\/]/).pop(), cw - 120), x0 + 68, top + 22); // last folder: 'Bengkelin/dashboard' -> 'dashboard'
    x.font = `600 20px ${SANS}`; x.fillStyle = MUTED; x.textAlign = 'right'; x.fillText(String(rows.length), x0 + cw - 20, top + 26); x.textAlign = 'left';
    if (i < cols - 1) arrow(x, x0 + cw + 2, top + 36, x0 + cw + gap - 2, top + 36, 'rgba(59,130,246,0.7)');
    const ch = 104, max = Math.floor((bottom - top - 76) / (ch + 10));
    rows.slice(0, max).forEach((s, j) => {
      const y = top + 72 + j * (ch + 10), r = who(s.id), tot = s.tasks?.total || 0, done = s.tasks?.done || 0;
      box(x, x0 + 14, y, cw - 28, ch, 12, 'rgba(255,255,255,0.92)', LINE); hit(x0 + 14, y, cw - 28, ch, s.id);
      x.font = `600 21px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, s.title, cw - 60), x0 + 30, y + 14);
      dot(x, x0 + 38, y + 58, 7, r.color);
      x.font = `500 17px ${SANS}`; x.fillStyle = MUTED;
      x.fillText(fit(x, `${r.name} · ${tot ? `${done}/${tot} task` : STATUS[s.status].id}`, cw - 80), x0 + 52, y + 48);
      box(x, x0 + 30, y + 80, cw - 60, 8, 4, 'rgba(27,34,48,0.08)');
      if (tot) box(x, x0 + 30, y + 80, (cw - 60) * done / tot, 8, 4, OK);
    });
    if (rows.length > max) { x.font = `600 18px ${SANS}`; x.fillStyle = MUTED; x.fillText(t('+{0} lagi', rows.length - max), x0 + 24, bottom - 34); }
  });
  // today's focus, like the reference's "Objective" box
  const need = list.filter((s) => STATUS[s.status].action).length, tot = list.reduce((n, s) => n + (s.tasks?.total || 0), 0), done = list.reduce((n, s) => n + (s.tasks?.done || 0), 0);
  const bw = 900, bx = (W - bw) / 2, by = H - 122;
  box(x, bx, by, bw, 96, 16, 'rgba(255,255,255,0.92)', 'rgba(59,130,246,0.35)');
  x.fillStyle = '#f5b301'; x.beginPath();
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 9 : 22; x.lineTo(bx + 48 + r * Math.cos(a), by + 48 + r * Math.sin(a)); } x.fill();
  x.font = `700 28px ${SANS}`; x.fillStyle = INK;
  x.fillText(need ? t('Fokus: {0} sesi butuh tindakanmu', need) : tr('Fokus: semua agen jalan tanpa hambatan'), bx + 88, by + 16);
  x.font = `500 21px ${SANS}`; x.fillStyle = MUTED;
  x.fillText(`${t('{0} sesi aktif · {1} area', list.length, areas.length)} · ${tot ? t('{0}/{1} task selesai', done, tot) : tr('belum ada task tercatat')}`, bx + 88, by + 56);
}

// ---------- every piece of furniture does a job (owner, 2026-10-17: "jadi setiap furniture itu mempunyai fungsinya
// masing2, bukan hanya pajangan" - the SAMS cards: whiteboard = goal into a plan, Kanban = work moves visibly, vault =
// agents pull context from it, security gate = actions go through guardrails) ----------
// Whiteboard (left): the goal turned into a plan - one column per agent with its tasks (or, before any task is
// recorded, the work it did), arrows from one hand to the next, and the objective underneath
function drawWhiteboard(x, list, who, W, H, team) {
  if (!team) return drawPlan(x, list, who, W, H);
  const s = team.s, items = taskBoard(team);
  box(x, 36, 28, 220, 54, 14, 'rgba(255,255,255,0.85)', LINE); dot(x, 64, 55, 10, '#f08a24');
  x.font = `700 26px ${SANS}`; x.fillStyle = INK; x.fillText(tr('Whiteboard'), 84, 41);
  x.font = `italic 600 42px ${HAND}`; x.textAlign = 'center'; x.fillStyle = '#1e3a8a'; x.fillText(fit(x, s.title, 900), W / 2 + 60, 26); x.textAlign = 'left';
  x.strokeStyle = '#3b82f6'; x.lineWidth = 3; x.beginPath(); x.moveTo(W / 2 - 200, 90); x.quadraticCurveTo(W / 2 + 60, 80, W / 2 + 320, 88); x.stroke();
  // columns: the main agent first, then the sub-agents in the order they started (work.js planColumns)
  const cols = planColumns(team);
  const more = cols.splice(5).length; // five columns fit; the rest are named under them, not dropped silently
  const n = Math.max(1, cols.length), gap = 34, cw = (W - 80 - gap * (n - 1)) / n, top = 118, bottom = H - 150, ch = 86;
  cols.forEach(({ a, rows }, i) => {
    const x0 = 40 + i * (cw + gap);
    box(x, x0, top, cw, bottom - top, 16, 'rgba(255,255,255,0.55)', LINE);
    box(x, x0 + 14, top + 14, 40, 40, 10, tint(a.color, 0.78)); dot(x, x0 + 34, top + 34, 9, a.color);
    x.font = `700 23px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, agentLabel(a), cw - 110), x0 + 64, top + 22);
    x.font = `600 19px ${SANS}`; x.fillStyle = MUTED; x.textAlign = 'right'; x.fillText(String(rows.length), x0 + cw - 18, top + 24); x.textAlign = 'left';
    if (i < n - 1) arrow(x, x0 + cw + 3, top + 34, x0 + cw + gap - 3, top + 34, 'rgba(59,130,246,0.7)');
    const max = Math.floor((bottom - top - 70) / (ch + 10));
    rows.slice(0, max).forEach((r, j) => {
      const y = top + 68 + j * (ch + 10), [m, mc, ml] = MARK[r.state] || MARK.done;
      box(x, x0 + 12, y, cw - 24, ch, 10, 'rgba(255,255,255,0.93)', LINE); hit(x0 + 12, y, cw - 24, ch, s.id, a.tag);
      x.font = `600 19px ${SANS}`; x.fillStyle = INK; wrap(x, r.title, cw - 56, 2).forEach((l, k) => x.fillText(l, x0 + 26, y + 10 + k * 24));
      x.font = `600 16px ${SANS}`; x.fillStyle = mc; x.fillText(`${m} ${tr(ml)}`, x0 + 26, y + ch - 26);
      x.fillStyle = MUTED; x.textAlign = 'right'; x.fillText(hhmm(r.at), x0 + cw - 26, y + ch - 26); x.textAlign = 'left';
    });
    if (rows.length > max) { x.font = `600 17px ${SANS}`; x.fillStyle = MUTED; x.fillText(t('+{0} lagi', rows.length - max), x0 + 22, bottom - 30); }
  });
  if (!cols.length) { x.font = `500 26px ${SANS}`; x.fillStyle = MUTED; x.fillText(tr('Belum ada rencana: agen belum membuat task atau menyentuh file.'), 40, 160); }
  if (more) { x.font = `600 18px ${SANS}`; x.fillStyle = MUTED; x.textAlign = 'right'; x.fillText(t('+{0} agen lagi', more), W - 40, top - 32); x.textAlign = 'left'; }
  // the objective box (SAMS: "Objective ... Launch window")
  const tot = items.length, done = items.filter((k) => k.col === 'done').length, wait = s.pending ? 1 : 0;
  const bw = 980, bx = (W - bw) / 2, by = H - 126;
  box(x, bx, by, bw, 100, 16, 'rgba(255,255,255,0.93)', 'rgba(59,130,246,0.35)'); hit(bx, by, bw, 100, s.id);
  x.fillStyle = '#f5b301'; x.beginPath();
  for (let k = 0; k < 10; k++) { const ang = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 9 : 22; x.lineTo(bx + 48 + r * Math.cos(ang), by + 50 + r * Math.sin(ang)); } x.fill();
  x.font = `700 27px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, t('Tujuan: {0}', s.title), bw - 120), bx + 88, by + 16);
  x.font = `500 21px ${SANS}`; x.fillStyle = MUTED;
  x.fillText(fit(x, t('{0}/{1} task selesai · {2} agen · {3} keputusan menunggumu', done, tot, team.agents.length, wait), bw - 120), bx + 88, by + 58);
}

// Kanban & flow (right): the team's hand-offs along the top, the tasks in Backlog / In Progress / Review / Done below
// (SAMS "Work moves visibly": pastel cards, the agent and its progress on each); without a team: the sessions
function drawKanbanWall(x, list, who, W, H, team) {
  if (!team) return drawKanbanFlow(x, list, who, W, H, team);
  drawKanbanFlow(x, list, who, W, H, team, true);                     // header + team strip only
  const items = taskBoard(team), gap = 18, cw = (W - 80 - gap * 3) / 4, top = 226, bottom = H - 26, ch = 120;
  const prog = (aid) => { const m = items.filter((k) => (k.aid || null) === (aid || null)); return `${m.filter((k) => k.col === 'done').length}/${m.length}`; };
  LANES.forEach(([id, name, bg, ink], i) => {
    const x0 = 40 + i * (cw + gap), rows = items.filter((k) => k.col === id).sort((a, b) => (b.doneAt || b.at || 0) - (a.doneAt || a.at || 0));
    box(x, x0, top, cw, bottom - top, 18, 'rgba(255,255,255,0.4)', LINE);
    x.font = `700 26px ${SANS}`; x.fillStyle = INK; x.textAlign = 'center'; x.fillText(tr(name), x0 + cw / 2, top + 16); x.textAlign = 'left';
    x.font = `600 17px ${SANS}`; x.fillStyle = MUTED; x.textAlign = 'right'; x.fillText(String(rows.length), x0 + cw - 18, top + 22); x.textAlign = 'left';
    const max = Math.floor((bottom - top - 64) / (ch + 12));
    rows.slice(0, rows.length > max ? max - 1 : max).forEach((k, j) => {
      const y = top + 60 + j * (ch + 12), a = k.agent, rot = id === 'review' && j === 0 ? -0.02 : 0;
      x.save(); x.translate(x0 + cw / 2, y + ch / 2); x.rotate(rot); x.translate(-(x0 + cw / 2), -(y + ch / 2));
      box(x, x0 + 14, y + 6, cw - 28, ch, 12, 'rgba(27,34,48,0.08)'); box(x, x0 + 12, y, cw - 24, ch, 12, bg, 'rgba(255,255,255,0.8)');
      x.restore(); hit(x0 + 12, y, cw - 24, ch, team.s.id, a.tag);
      x.font = `600 20px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, k.subject, cw - 60), x0 + 28, y + 14);
      x.font = `500 15px ${SANS}`; x.fillStyle = MUTED; x.fillText(fit(x, agentLabel(a), cw - 60), x0 + 28, y + 42);
      x.font = `600 14px ${SANS}`; const label = tr(name), lw = x.measureText(label).width + 20;
      box(x, x0 + 26, y + ch - 36, lw, 24, 7, 'rgba(255,255,255,0.65)'); x.fillStyle = ink; x.fillText(label, x0 + 36, y + ch - 31);
      dot(x, x0 + cw - 74, y + ch - 24, 11, '#fff'); dot(x, x0 + cw - 74, y + ch - 24, 8, a.color);
      x.font = `600 15px ${SANS}`; x.fillStyle = MUTED; x.fillText(prog(k.aid), x0 + cw - 60, y + ch - 33);
    });
    if (rows.length > max) { x.font = `600 17px ${SANS}`; x.fillStyle = MUTED; x.fillText(t('+{0} lagi', rows.length - max + 1), x0 + 24, top + 60 + (max - 1) * (ch + 12) + 10); }
  });
}

// the vault's cards (SAMS "Agents pull from the Vault"): the project's context by what it is (work.js VAULT), names only -
// each card's true size, the vault folders behind it, its newest notes and who of the team read them when
function drawVault(i) {
  return (x, list, who, W, H, team) => {
    const [title, , color, cat] = VAULT[i], { rows, total, groups } = vaultCard(team?.feed, i);
    box(x, 26, 24, 64, 64, 18, tint(color, 0.8)); dot(x, 58, 56, 13, color);
    x.font = `700 24px ${SANS}`; x.textAlign = 'right'; x.fillStyle = INK; x.fillText(String(total), W - 30, 30); const tw = x.measureText(String(total)).width; x.textAlign = 'left';
    x.font = `700 32px ${SANS}`; x.fillText(fit(x, tr(title), W - 150 - tw), 106, 24);
    const vs = [...new Set((team?.feed?.vaults || []).map((v) => v.vault))];
    const sub = groups.length ? groups.map(([g, n]) => `${g} ${n}`).join(' · ')
      : i === 0 ? t('{0} instruksi · {1} definisi agen', rows.filter((c) => c.kind === 'instruksi').length, rows.filter((c) => c.kind === 'agen').length)
      : i === 3 ? tr('dibaca agen di sesi ini') : cat && vs.length ? vs.join(', ') : '';
    x.font = `500 17px ${SANS}`; x.fillStyle = MUTED; x.fillText(fit(x, sub, W - 136), 107, 66);
    // two files of one name (a CLAUDE.md per folder): show the folder too
    const label = (f) => rows.filter((o) => base(o.path) === base(f)).length > 1 ? String(f).split(/[\\/]/).slice(-2).join('/') : base(f);
    rows.slice(0, 5).forEach((c, k) => {
      const y = 112 + k * 42, last = c.reads.at(-1), a = last && agentOf(team, last.aid);
      dot(x, 40, y + 13, 5, c.kind === 'obsidian' ? color : INK);
      const right = a ? `${agentLabel(a)} ${hhmm(last.at)}` : [c.group, c.at && ago(c.at)].filter(Boolean).join(' · ');
      x.font = `500 16px ${SANS}`; const rw = right ? Math.min(170, x.measureText(right).width) : 0;
      x.font = `500 22px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, label(c.path), W - 90 - rw - (a ? 20 : 0)), 56, y);
      x.font = `500 16px ${SANS}`; x.fillStyle = MUTED; x.textAlign = 'right'; x.fillText(fit(x, right, 170), W - 30, y + 4); x.textAlign = 'left';
      if (a) dot(x, W - 40 - rw, y + 13, 7, a.color);
      hit(24, y - 6, W - 48, 40, team?.s.id, a?.tag, c.uri);
    });
    if (!rows.length) { x.font = `500 21px ${SANS}`; x.fillStyle = MUTED; x.fillText(tr(i === 3 ? 'Belum ada yang dibaca agen.' : 'Belum ada di brankas.'), 40, 120); }
  };
}
// the security gate's panel (SAMS "Actions go through guardrails"): the permission requests of the shown session -
// allowed, denied, waiting - the permission mode, and where to answer (the terminal: the dashboard is read-only)
function drawGate(x, list, who, W, H, team) {
  const ps = team?.feed?.permissions || [], pend = ps.find((k) => k.result === 'pending');
  const a0 = pend ? agentOf(team, pend.aid) : ps[0] ? agentOf(team, ps[0].aid) : null;
  x.font = `700 40px ${SANS}`; x.fillStyle = INK; x.fillText(tr('Action Request'), 34, 30);
  x.font = `500 21px ${SANS}`; x.fillStyle = MUTED; x.fillText(fit(x, a0 ? t('Agen: {0}', agentLabel(a0)) : tr('Belum ada permintaan izin'), W - 70), 36, 84);
  const MARK = { allowed: ['✓', '#16a34a'], denied: ['✕', '#dc2626'], pending: ['…', '#d97706'], asked: ['?', '#64748b'] };
  ps.slice(0, 6).forEach((k, i) => {
    const y = 132 + i * 92, [m, mc] = MARK[k.result] || MARK.asked, a = agentOf(team, k.aid);
    box(x, 26, y, W - 52, 80, 14, k.result === 'pending' ? '#fff7e6' : 'rgba(255,255,255,0.9)', k.result === 'pending' ? 'rgba(217,119,6,0.5)' : LINE);
    hit(26, y, W - 52, 80, team.s.id, a.tag);
    box(x, 44, y + 18, 44, 44, 10, tint(a.color, 0.8)); dot(x, 66, y + 40, 8, a.color);
    x.font = `600 22px ${SANS}`; x.fillStyle = INK; x.fillText(fit(x, k.tool || tr('Izin'), W - 230), 104, y + 12);
    x.font = `500 17px ${MONO}`; x.fillStyle = MUTED; x.fillText(fit(x, k.cmd || base(k.file) || '', W - 230), 104, y + 44);
    dot(x, W - 66, y + 40, 20, tint(mc, 0.82)); x.font = `700 22px ${SANS}`; x.fillStyle = mc; x.textAlign = 'center'; x.fillText(m, W - 66, y + 28); x.textAlign = 'left';
  });
  const fy = H - 126, others = othersWaiting(list, team);
  if (others.length) { // asks of sessions outside the team: one line over the footer, a click opens the first of them
    const y = fy - 58, o = others[0], ask = [o.pending?.tool, o.pending?.cmd || base(o.pending?.file)].filter(Boolean).join(' · ');
    box(x, 26, y, W - 52, 46, 12, '#fff7e6', 'rgba(217,119,6,0.5)'); dot(x, 48, y + 23, 7, '#d97706');
    x.font = `600 19px ${SANS}`; x.fillStyle = INK;
    x.fillText(fit(x, `${t('{0} sesi lain menunggu izin', others.length)}: ${o.title}${ask ? ' — ' + ask : ''}`, W - 106), 66, y + 12);
    hit(26, y, W - 52, 46, o.id);
  }
  box(x, 26, fy, W - 52, 96, 16, pend ? '#d97706' : '#2563eb');
  x.font = `700 23px ${SANS}`; x.fillStyle = '#fff';
  x.fillText(fit(x, pend ? tr('Menunggu persetujuanmu di terminal') : tr('Semua aksi tercatat'), W - 90), 48, fy + 18);
  x.font = `500 18px ${SANS}`; x.fillStyle = 'rgba(255,255,255,0.85)';
  x.fillText(fit(x, t('Mode izin: {0} · {1} aksi tercatat', team?.feed?.permissionMode || '—', ps.length), W - 90), 48, fy + 56);
  if (team) hit(26, fy, W - 52, 96, team.s.id);
}

// light running along a tube from the vault's door to each of its cards (agents pulling context out of it)
const STREAM = {
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uTime, uVis, uSeed; varying vec2 vUv;
    void main() { float p = fract(vUv.x * 3.0 - uTime * 0.8 + uSeed); float k = smoothstep(0.78, 1.0, p);
      gl_FragColor = vec4(mix(vec3(0.25, 0.88, 0.95), vec3(0.91, 1.0, 1.0), k), (0.22 + 0.78 * k) * uVis);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false, toneMapped: false,
};

// Blender's three screens: plan (left) = whiteboard, kanban (middle) = Design Board, flow (right) = Kanban & flow;
// vault0-3 = the vault's cards, gate = the security gate's panel
const DRAW = { plan: drawWhiteboard, kanban: drawDesign, flow: drawKanbanWall, vault0: drawVault(0), vault1: drawVault(1), vault2: drawVault(2), vault3: drawVault(3), vault4: drawVault(4), gate: drawGate };

export function createBoards(office) {
  const boards = [], beams = [];
  office.traverse((o) => {
    if (o.name.startsWith('SAMS_HoloFrame_')) o.visible = false; // Blender preview only: the glass shader draws the edge
    if (o.isMesh && o.name.startsWith('SAMS_HoloBeam_')) {
      o.material = new THREE.ShaderMaterial({ ...BEAM, uniforms: THREE.UniformsUtils.clone(BEAM.uniforms) });
      o.userData.noShadow = true; o.renderOrder = 4; beams.push(o);
    }
    const key = o.userData.board;
    if (!key || !DRAW[key]) return;
    const [w, h] = o.userData.size || [2.4, 1.35];
    const c = card(w, Math.round(w * PX), Math.round(h * PX), 0.06, false);
    c.u.uAccent.value.set('#3fe0f2'); c.u.uBoard.value = 1; c.u.uVis.value = 1;
    o.updateWorldMatrix(true, false);
    new THREE.Box3().setFromObject(o).getCenter(c.mesh.position);
    o.getWorldQuaternion(c.mesh.quaternion);
    o.visible = false;
    boards.push({ key, c, drawn: '', w, h, at: c.mesh.position.clone(), q: c.mesh.quaternion.clone(), pop: 0 });
  });
  // the vault's four cards (out of its door, only while it is open - a click on it - or just after an agent pulled a
  // document) and the security gate's panel beside it: the same glass as the boards, facing the home camera's side
  const yawTo = (q) => Math.atan2(8.2 - q.x, 7.6 - q.z);
  function panel(key, w, h, pos) {
    const c = card(w, Math.round(w * PX), Math.round(h * PX), 0.05, false);
    c.u.uAccent.value.set('#3fe0f2'); c.u.uBoard.value = 1; c.u.uVis.value = 0; c.mesh.position.copy(pos);
    c.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawTo(pos)); c.mesh.visible = false;
    const b = { key, c, drawn: '', w, h, at: pos.clone(), q: c.mesh.quaternion.clone(), pop: 0, show: 0, extra: true };
    boards.push(b); return b;
  }
  const vaultObj = office.getObjectByName('SAMS_Vault'), gateObj = office.getObjectByName('SAMS_Gate'), streams = [];
  if (vaultObj) {
    const vb = new THREE.Box3().setFromObject(vaultObj), door = new THREE.Vector3(vb.max.x + 0.02, (vb.min.y + vb.max.y) / 2, (vb.min.z + vb.max.z) / 2);
    [[0.8, 1.5, -1.0], [1.35, 1.05, -0.3], [0.9, 1.6, 0.5], [1.5, 0.9, 0.6], [1.45, 2.15, 0.1]].forEach(([dx, y, dz], i) => {
      const pos = new THREE.Vector3(door.x + dx, vb.min.y + y, door.z + dz);
      panel(`vault${i}`, 0.78, 0.5, pos);
      const curve = new THREE.CatmullRomCurve3([door.clone(), door.clone().lerp(pos, 0.5).add(new THREE.Vector3(0, -0.2, 0)), pos.clone()]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.007, 6, false),
        new THREE.ShaderMaterial({ ...STREAM, uniforms: { uTime: { value: 0 }, uVis: { value: 0 }, uSeed: { value: i * 0.37 } } }));
      tube.renderOrder = 4; tube.visible = false; tube.userData.noShadow = true; streams.push(tube);
    });
  }
  // the gate's lights: cyan while nothing waits, a slow amber pulse while a permission is pending
  const gateLights = [];
  if (gateObj) {
    const gb = new THREE.Box3().setFromObject(gateObj);
    // above and behind the gate (it stands in the island's front-right corner: beside it would float off the island)
    panel('gate', 0.95, 1.15, new THREE.Vector3((gb.min.x + gb.max.x) / 2 - 0.25, gb.max.y + 0.78, gb.min.z - 0.45));
    gateObj.traverse((o) => { if (o.isMesh && /glow|led|core|screen/i.test(o.material?.name || '')) { o.material = o.material.clone(); gateLights.push(o.material); } });
  }
  let vaultOpen = false;
  let list = [], who = () => ({ name: '', color: '#94a3b8' }), team = null, shownAt = performance.now();
  const amber = new THREE.Color('#f59e0b'), cyan = new THREE.Color('#3fe0f2');
  const front = new THREE.Vector3(), up = new THREE.Vector3();

  return {
    meshes: boards.map((b) => b.c.mesh),
    extras: boards.filter((b) => b.extra).map((b) => ({ key: b.key, mesh: b.c.mesh, w: b.w, h: b.h })), // gate + vault panels
    objects: [...boards.map((b) => b.c.mesh), ...streams],          // what office3d adds to the scene
    vault: vaultObj, gate: gateObj,
    toggleVault() { vaultOpen = !vaultOpen; },
    setVault(v) { vaultOpen = !!v; },
    keyOf: (mesh) => boards.find((b) => b.c.mesh === mesh)?.key ?? null,
    // the card under a ray hit on a board's glass: { id: session, tag: robot } or null (the glass is the card()
    // plane, centred, its canvas filling size x size.y metres of it)
    pick(mesh, point) {
      const b = boards.find((k) => k.c.mesh === mesh); if (!b?.hits) return null;
      const l = mesh.worldToLocal(point.clone()), size = b.c.u.uSize.value;
      const px = (l.x / size.x + 0.5) * b.c.w, py = (0.5 - l.y / size.y) * b.c.h;
      return b.hits.find(([x0, y0, w, h]) => px >= x0 && px <= x0 + w && py >= y0 && py <= y0 + h)?.[4] || null;
    },
    get pop() { return Math.max(0, ...boards.map((b) => b.pop)); },
    // team = the session the 3D office shows: { s, feed, agents: [{ name, color, role, aid, type, status, last ... }] }
    set(l, w, tm = null) { list = l.filter((s) => s.status !== 'ended'); who = w; team = tm; },
    // focus = the clicked board's key: it leaves its projector and fills the free part of the view (fit = its width /
    // height) 1.2 m in front of the camera, over office3d's scrim - the same pop as the agents' glass (cluster.js)
    // hidden: panels standing over an agent's open glass on screen (office3d glassLevels), faded out meanwhile
    tick(now, anim, dt = 0, camera = null, focus = null, fit = 1.6, hidden = null) {
      const minute = Math.floor(Date.now() / 60e3);
      const lastPull = Math.max(0, ...(team?.feed?.context || []).flatMap((c) => c.reads.map((r) => r.at || 0)));
      const vaultOut = vaultOpen || Date.now() - lastPull < 15e3;
      // what every board draws from, once a frame; a change redraws one stale board a frame - the one drawn longest ago,
      // so a busy feed can't starve the last ones - as each is a canvas of up to 1536 x 864 to draw and upload; the
      // first drawing all at once
      const key = JSON.stringify([minute, team && [team.s.id, team.s.status, team.s.activity, team.s.pending, team.feed?.git, team.feed?.todos,
        team.feed?.tasks?.map((k) => [k.id, k.status]), team.feed?.permissions?.map((k) => [k.ts, k.result]), team.feed?.context?.map((k) => [k.path, k.reads.length]),
        (team.feed?.tools || []).slice(0, 40).map((k) => [k.id, k.status]), team.agents.map((k) => [k.aid, k.status])], list.map((s) => [s.id, s.title, s.status, s.area, s.branch, s.activity, toolLine(s), s.tasks, s.lastActivityAt, who(s.id).name])]);
      const due = boards.reduce((o, b) => b.drawn && b.drawn !== key && (!o || b.drawnAt < o.drawnAt) ? b : o, null);
      for (const b of boards) {
        if (key !== b.drawn && (!b.drawn || b === due)) {
          b.drawn = key; b.drawnAt = now; const x = b.c.ctx; b.hits = HITS = [];
          x.clearRect(0, 0, b.c.w, b.c.h); DRAW[b.key](x, list, who, b.c.w, b.c.h, team); b.c.map.needsUpdate = true;
        }
        b.c.u.uTime.value = now / 1000; b.c.u.uAge.value = anim ? (now - shownAt) / 1000 : 9;
        b.pop += ((b.key === focus ? 1 : 0) - b.pop) * (anim ? Math.min(1, dt * 5) : 1);
        const e = b.pop * b.pop * (3 - 2 * b.pop), m = b.c.mesh;
        m.position.copy(b.at); m.quaternion.copy(b.q); m.scale.setScalar(1);
        if (e > 0.001 && camera) {
          const H = 2 * 1.2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), sc = Math.min(0.94 * H * fit / b.w, 0.76 * H / b.h);
          camera.getWorldDirection(front).multiplyScalar(1.2).add(camera.position);
          front.addScaledVector(up.set(0, 1, 0).applyQuaternion(camera.quaternion), 0.08 * H); // clear of the 3D toolbar along the bottom
          m.position.lerp(front, e); m.quaternion.slerp(camera.quaternion, e); m.scale.setScalar(1 + (sc - 1) * e);
        }
        m.renderOrder = b.pop > 0.001 ? 12 : 5; // over the scrim (10)
        if (b.extra) { // vault cards out while open / just after a pull; the gate panel always
          b.show += (((b.key === 'gate' || vaultOut) && !hidden?.has(b.key) ? 1 : 0) - b.show) * (anim ? Math.min(1, dt * 4) : 1);
          b.c.u.uVis.value = Math.max(b.show, b.pop); m.visible = b.c.u.uVis.value > 0.01;
        }
      }
      for (const [i, o] of streams.entries()) {
        const b = boards.find((k) => k.key === `vault${i}`);
        o.material.uniforms.uVis.value = (b?.show || 0) * 0.9; o.material.uniforms.uTime.value = anim ? now / 1000 : 0; o.visible = (b?.show || 0) > 0.01;
      }
      const waiting = (team?.feed?.permissions || []).some((k) => k.result === 'pending');
      const glow = waiting ? amber : cyan, k = waiting ? 0.6 + 0.4 * Math.sin(now / 300) : 1;
      for (const mt of gateLights) { if (mt.emissive) { mt.emissive.copy(glow); mt.emissiveIntensity = 1.6 * k; } else if (mt.color) mt.color.copy(glow); }
      for (const o of beams) o.material.uniforms.uTime.value = anim ? now / 1000 : 0;
    },
  };
}

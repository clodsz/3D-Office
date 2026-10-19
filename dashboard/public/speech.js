// What the robots say (owner, 2026-10-19: "aku mau ini berbentuk seperti holo ... kata kata asli agen, seperti
// percakapan antar agen juga harus asli"): a small hologram glass over the speaker's head - the boards' glass (holo.js
// card, board look) in the robot's colour - with its real words only: the CEO's brief to a sub-agent (the Task prompt)
// and the sub-agent's answer back (its last message), or a role sub-session's brief (its prompt) and its answer. They
// exist only when the hook stored them (storeText); nothing is ever written for a robot.
import { card, dot, SANS, INK, MUTED } from './holo.js';
import { t, tr } from './i18n.js';

const W = 0.95, PX = 1024, PY = 300;
// how long a line stays up: by its length, 4-9 s
export const sayFor = (text) => Math.min(9, Math.max(4, 2.5 + String(text || '').length / 22));
// a robot's agent and its CEO, in the order they spoke: the brief, then the answer; id: which time it was said (a live
// line is said once - the same words said again later are said again)
export const exchange = ({ brief, briefId, reply, replyId }) => [brief && { who: 'ceo', kind: 'brief', text: brief, id: briefId },
  reply && { who: 'agent', kind: 'reply', text: reply, id: replyId }].filter(Boolean);

// text in up to n lines of width w; the last one cut with … when it runs over
export function wrap(measure, text, w, n) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' '), out = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (measure(next) <= w || !cur) { cur = next; continue; }
    out.push(cur); cur = words[i];
    if (out.length === n - 1) { cur = words.slice(i).join(' '); break; }
  }
  if (cur) out.push(cur);
  const last = out.length - 1;
  if (last >= 0 && measure(out[last]) > w) { let s = out[last]; while (s && measure(`${s}…`) > w) s = s.slice(0, -1); out[last] = `${s.trimEnd()}…`; }
  return out;
}

export function createSpeech(color) {
  const c = card(W, PX, PY, 0.05);
  c.u.uBoard.value = 1; c.u.uAccent.value.set(color); c.u.uVis.value = 0;
  c.mesh.renderOrder = 8; c.mesh.visible = false;
  let line = null, since = 0, vis = 0;
  function draw(l) {
    const x = c.ctx; x.clearRect(0, 0, PX, PY); x.textBaseline = 'top';
    dot(x, 46, 47, 11, l.color);
    x.font = `600 30px ${SANS}`; x.fillStyle = MUTED;
    x.fillText(`${t('{0} ke {1}', l.from, l.to)} · ${tr(l.kind === 'brief' ? 'Brief tugas' : 'Laporan balik')}`, 68, 31);
    x.font = `500 38px ${SANS}`; x.fillStyle = INK;
    wrap((s) => x.measureText(s).width, l.text, PX - 84, 3).forEach((s, i) => x.fillText(s, 42, 94 + i * 58));
    c.map.needsUpdate = true;
  }
  return {
    mesh: c.mesh,
    say(l, now) { line = l; since = now; draw(l); }, // l: { from, to, color, kind, text }
    hush() { line = null; },
    get on() { return !!line; },
    // over the head at `at`, square to the camera; fades in and out, the glass's tiles fly in (SAMS) when it appears
    tick(now, dt, camera, at, anim) {
      vis += ((line ? 1 : 0) - vis) * Math.min(1, dt * 6);
      c.u.uVis.value = vis; c.mesh.visible = vis > 0.01; if (!c.mesh.visible) return;
      c.mesh.position.copy(at); c.mesh.quaternion.copy(camera.quaternion);
      c.u.uTime.value = anim ? now / 1000 : 0; c.u.uAge.value = anim ? (now - since) / 1000 : 9;
    },
  };
}

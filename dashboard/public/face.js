// SAMS "Agent States" on each robot's visor: idle, researching, active, error, offline, success. Drawn on a canvas
// that maps onto the visor screen built in Blender (GEO_Face_<tag>, glTF extras face = { aspect, eye colour }).
import * as THREE from 'three';

const READING = new Set(['Read', 'Grep', 'Glob', 'LS', 'WebSearch', 'WebFetch', 'NotebookRead', 'Task', 'Agent']);

export function faceState(s, clip) {
  if (clip === 'present' || clip === 'bow' || clip === 'approve') return 'success';
  if (!s) return 'offline';
  switch (s.status) {
    case 'error': return 'error';
    case 'complete': return 'success';
    case 'running': case 'starting': case 'background':
      return READING.has(s.lastTool?.tool) ? 'researching' : 'active';
    case 'permission': case 'input': return 'active';
    case 'idle': case 'stalled': return 'idle';
    default: return 'offline'; // ended, stale, unknown, detected
  }
}

// blink about every 4.2 s (sometimes twice), as SAMS idles; only the open eyes blink. Shared with the chest screen
// (chest.js), which goes dark on the same frames
export function eyesClosed(state, t, seed = 0) {
  const p = (t + seed) % 4.2, cycle = Math.floor((t + seed) / 4.2);
  return (state === 'idle' || state === 'active') && (p < 0.12 || (cycle % 4 === 1 && p > 0.24 && p < 0.36));
}

export function createFace(mesh, seed = 0) {
  const { aspect = 1.7, eye = [0.35, 0.85, 1] } = mesh.userData.face || {};
  const W = 512, H = Math.round(W / aspect);
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  // glossy black glass like the visor under it; the eyes glow through emission
  mesh.material = new THREE.MeshStandardMaterial({ color: 0x020304, roughness: 0.12, metalness: 0, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.5 });
  mesh.castShadow = false;
  const col = `rgb(${eye.map((c) => Math.round(c * 255)).join(',')})`;
  let drawn = '';

  const pill = (cx, cy, w, h) => { ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, Math.min(w, h) / 2); ctx.fill(); };
  const line = (x0, y0, x1, y1) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };

  function paint(state, closed) {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = ctx.strokeStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 22; ctx.lineCap = 'round';
    const cy = H * 0.5;
    for (const cx of [W * 0.33, W * 0.67]) {
      if (state === 'idle' || state === 'active') {
        const w = W * (state === 'active' ? 0.125 : 0.11), h = H * (state === 'active' ? 0.48 : 0.4);
        pill(cx, cy, w, closed ? H * 0.06 : h);
      } else if (state === 'researching') { // three stacked bars inside the eye
        const w = W * 0.125, h = H * 0.46;
        ctx.save(); ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, w / 2); ctx.clip();
        for (let i = 0; i < 3; i++) ctx.fillRect(cx - w / 2, cy - h / 2 + (i * h) / 3 + h * 0.035, w, h / 3 - h * 0.07);
        ctx.restore();
      } else if (state === 'error') {
        const r = W * 0.055; ctx.lineWidth = W * 0.042;
        line(cx - r, cy - r, cx + r, cy + r); line(cx - r, cy + r, cx + r, cy - r);
      } else if (state === 'offline') {
        ctx.lineWidth = W * 0.042; line(cx - W * 0.06, cy, cx + W * 0.06, cy);
      } else if (state === 'success') { // happy arcs ∩
        ctx.lineWidth = W * 0.042; ctx.beginPath(); ctx.arc(cx, cy + H * 0.1, W * 0.065, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      }
    }
    tex.needsUpdate = true;
  }

  function update(state, t) {
    const closed = eyesClosed(state, t, seed);
    const key = state + closed;
    if (key !== drawn) { drawn = key; paint(state, closed); }
  }
  return { update };
}

// One glass card in the SAMS style (canvas content, tile fly-in, rim, glint), used by the hologram boards (boards.js).
// The agents' own glass clusters are cluster.js.
import * as THREE from 'three';

export const SANS = '"Inter", "Segoe UI", system-ui, sans-serif', MONO = '"Cascadia Code", Consolas, monospace';
const PAD = 0.1; // room around each card for its glow
export const INK = '#1b2230', MUTED = '#5b6472', OK = '#1f9d55';

// cards arrive as 12x8 tiles (SAMS): each tile flies in from in front of the card over 860 ms after its own delay
const vert = `attribute vec3 aCenter; attribute float aDelay; uniform float uAge; varying vec2 vUv; varying float vIn;
void main() {
  vUv = uv;
  float p = clamp((uAge * 1000.0 - aDelay) / 860.0, 0.0, 1.0), e = 1.0 - pow(1.0 - p, 3.0);
  vIn = p;
  vec3 pos = aCenter + (position - aCenter) * mix(0.3, 1.0, e) + vec3(aCenter.xy * 0.7, 0.35) * (1.0 - e);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}`;

function tiles(w, h, nx = 12, ny = 8) {
  const pos = [], uv = [], cen = [], del = [], idx = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const u0 = i / nx, u1 = (i + 1) / nx, v0 = j / ny, v1 = (j + 1) / ny, k = pos.length / 3;
    const cx = ((u0 + u1) / 2 - 0.5) * w, cy = ((v0 + v1) / 2 - 0.5) * h;
    const jitter = (Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
    const d = 180 + 1060 * (0.55 * (i / nx) + 0.3 * (1 - j / ny) + 0.15 * Math.abs(jitter)); // sweeps left to right, top down
    for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) { pos.push((u - 0.5) * w, (v - 0.5) * h, 0); uv.push(u, v); cen.push(cx, cy, 0); del.push(d); }
    idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aCenter', new THREE.Float32BufferAttribute(cen, 3));
  g.setAttribute('aDelay', new THREE.Float32BufferAttribute(del, 1));
  g.setIndex(idx);
  return g;
}
const frag = `
uniform sampler2D uMap; uniform vec2 uSize; uniform float uPad, uRadius; uniform vec3 uAccent;
uniform float uAge, uTime, uActive, uAlert, uDark, uVis, uBoard;
varying vec2 vUv; varying float vIn;
float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 p = (vUv - 0.5) * (uSize + 2.0 * uPad);
  float d = sdRound(p, uSize * 0.5, uRadius);
  float mask = 1.0 - smoothstep(-0.003, 0.0, d);
  vec2 cuv = p / uSize + 0.5;
  if (uBoard > 0.5) { // hologram board (boards.js): a hairline of light on the outline with a soft cyan bloom, thin
    // corner brackets just outside, cool glass with a faint 5 cm grid and a light sweep every 7 s
    float line = exp(-abs(d) / 0.0025), bloom = exp(-max(d, 0.0) / 0.035), pulse = 0.85 + 0.15 * sin(uTime * 1.6);
    vec2 q = abs(p) - (uSize * 0.5 - 0.14);
    float bracket = step(0.0, q.x) * step(0.0, q.y) * exp(-abs(sdRound(p, uSize * 0.5 + 0.028, uRadius + 0.028)) / 0.0022);
    vec3 white = vec3(0.86, 1.0, 1.0);
    if (mask <= 0.0) {
      float a = 0.7 * line + 0.2 * bloom * pulse + 0.85 * bracket;
      if (a < 0.01) discard;
      gl_FragColor = vec4(mix(uAccent, white, clamp(line + bracket, 0.0, 1.0)), a * uVis * smoothstep(0.0, 0.5, vIn));
      #include <colorspace_fragment>
      return;
    }
    vec3 col = mix(vec3(0.80, 0.88, 0.93), vec3(0.94, 0.98, 1.0), cuv.y);
    vec2 g = abs(fract(p / 0.05) - 0.5);
    col = mix(col, uAccent, 0.07 * (1.0 - smoothstep(0.0, 0.03, min(g.x, g.y))));
    col = mix(col, uAccent, 0.22 * exp(d / 0.06));                               // cyan tint creeping in from the edge
    col = mix(col, white, 0.85 * line);
    float sw = fract(uTime / 7.0) * 2.8 - 0.9;
    col += 0.07 * exp(-pow((cuv.x + cuv.y * 0.35 - sw) / 0.05, 2.0));
    vec4 ink = texture2D(uMap, cuv);
    col = mix(col, ink.rgb, ink.a);
    gl_FragColor = vec4(col, (0.72 * mask + ink.a * 0.2) * uVis * smoothstep(0.0, 0.5, vIn));
    #include <colorspace_fragment>
    return;
  }
  // working / needs-you cards glow in their status colour
  float halo = max(uActive, uAlert) * exp(-max(d, 0.0) * 34.0) * (0.45 + 0.12 * sin(uTime * 3.0)) * (1.0 - mask);
  if (mask <= 0.0) { if (halo < 0.01) discard; gl_FragColor = vec4(uAccent, halo * uVis * vIn); return; }
  vec3 top = mix(vec3(0.988, 0.992, 0.996), vec3(1.0, 0.973, 0.965), uAlert);
  vec3 bot = mix(vec3(0.867, 0.886, 0.914), vec3(0.937, 0.859, 0.835), uAlert);
  vec3 col = mix(mix(bot, top, cuv.y), mix(vec3(0.07, 0.09, 0.10), vec3(0.13, 0.16, 0.17), cuv.y), uDark);
  float edge = 1.0 - smoothstep(0.0, 0.02, -d);
  col += edge * (0.22 + 0.48 * pow(cuv.y, 3.0)) * mix(0.6, 0.25, uDark);      // rim, brighter toward the top
  float s = (uAge - 0.38) / 1.38;                                              // one diagonal pass after appearing
  if (s > 0.0 && s < 1.0) col += 0.3 * (1.0 - smoothstep(0.0, 0.06, abs(cuv.x + cuv.y * 0.5 - s * 1.9 + 0.2)));
  float a = atan(p.y / uSize.y, p.x / uSize.x), t = fract(uTime / 2.6) * 6.2832 - 3.1416; // highlight orbiting the edge
  col += uActive * edge * 0.8 * pow(max(0.0, cos(a - t)), 24.0) * uAccent;
  vec4 ink = texture2D(uMap, cuv);
  col = mix(col, ink.rgb, ink.a);
  gl_FragColor = vec4(col, (mix(0.84, 0.94, uDark) * mask * uVis + ink.a * 0.1) * smoothstep(0.0, 0.5, vIn));
  #include <colorspace_fragment>
}`;

// one glass card: w metres wide, canvas px × px; radius in metres (also the glass of the hologram boards, boards.js)
export function card(w, px, py, radius, dark) {
  const canvas = Object.assign(document.createElement('canvas'), { width: px, height: py });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const size = new THREE.Vector2(w, w * py / px);
  const u = {
    uMap: { value: map }, uSize: { value: size }, uPad: { value: PAD }, uRadius: { value: radius }, uAccent: { value: new THREE.Color() },
    uAge: { value: 9 }, uTime: { value: 0 }, uActive: { value: 0 }, uAlert: { value: 0 }, uDark: { value: dark ? 1 : 0 }, uVis: { value: 0 }, uBoard: { value: 0 },
  };
  const mesh = new THREE.Mesh(tiles(size.x + 2 * PAD, size.y + 2 * PAD),
    new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: frag, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  mesh.renderOrder = 5;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'top';
  return { mesh, ctx, map, u, w: px, h: py };
}

export function dot(ctx, x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }

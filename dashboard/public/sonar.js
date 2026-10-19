// SAMS's sonar backdrop, reverse-engineered from samsai.co on 2026-10-19 (owner: "ininya kok ga berkedip seperti sams").
// The dot grid is the shader of its c-R7WIBP4R.js (createSonarBackdrop) as shipped; the rings follow its s-WQUQY44E.js
// (the G settings, a ring's life = (screen diagonal + width) / speed, fading as it goes). A full-screen triangle on the
// transparent canvas - the page's gradient shows through (style.css .office) - drawn after the room, only where the
// frame is still empty. Like on samsai.co the colour is written un-premultiplied, so the #4f9fc6 dots composite as
// light dots on the grey.
import * as THREE from 'three';

export const SONAR = { spacing: 26, dot: 1.2, base: 0.2, peak: 0.75, every: 3.2, speed: 300, width: 110, amp: 1.8, rings: 5, ink: '#4f9fc6', gap: 4.5,
  clear: 8, fade: 10 }; // ours: the dots keep 8 px off the office's silhouette on screen, then fade in over 10 px
const STEPS = 6, TAPS = 12; // rings of taps around a dot that find how near the office is

const VERT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAG = `
  uniform vec2 uRes, uCss;
  uniform vec3 uInk;
  uniform float uBase, uPeak, uDot, uAmp, uGap, uWidth;
  uniform vec4 uRings[RINGS];
  uniform sampler2D uSeen; // the frame as drawn: its alpha is the office's silhouette, glass and glow included
  uniform float uClear, uFade;
  void main() {
    vec2 k = uCss / uRes;
    vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * k;
    vec2 o = vec2(mod(uCss.x * 0.5, uGap), uGap * 0.5);
    vec2 c = o + floor((p - o) / uGap + 0.5) * uGap;
    float px = 1.0 / k.x, d = distance(p, c) * px;
    if (d > uDot * (1.0 + uAmp) * px + 0.5) discard;
    // owner, 2026-10-19: "titiknya jangan sampe menyentuh 3d officenya", then "titik sonarnya yang presisi": the dot's
    // distance to the office's silhouette itself (the nearest ring of taps that meets it), none within uClear px
    vec2 cb = vec2(c.x, uCss.y - c.y) / k;
    float far = uClear + uFade, near = far;
    for (int i = 0; i <= STEPS; i++) {
      float r = far * float(i) / float(STEPS);
      bool hit = false;
      for (int j = 0; j < TAPS; j++) {
        float t = (float(j) + 0.5 * float(i)) * 6.2831853 / float(TAPS);
        if (texture2D(uSeen, (cb + vec2(cos(t), sin(t)) * r / k) / uRes).a > 0.04) hit = true;
      }
      if (hit) { near = r; break; }
    }
    float keep = smoothstep(uClear, far, near);
    if (keep < 0.002) discard;
    float e = 0.0;
    for (int i = 0; i < RINGS; i++) {
      vec4 r = uRings[i];
      if (r.w <= 0.0) continue;
      float t = clamp(1.0 - abs(distance(c, r.xy) - r.z) / uWidth, 0.0, 1.0);
      e = max(e, t * t * (3.0 - 2.0 * t) * r.w);
    }
    if (e < 0.01) e = 0.0;
    float a0 = clamp(uDot * px + 0.5 - d, 0.0, 1.0) * uBase;
    float a1 = clamp(uDot * (1.0 + uAmp * e) * px + 0.5 - d, 0.0, 1.0) * (uPeak - uBase) * e;
    float m = mix(1.0, 0.4, clamp((length((p - uCss * vec2(0.5, 0.38)) / (uCss * vec2(1.2, 0.95))) - 0.4) / 0.6, 0.0, 1.0));
    float a = (a0 + a1 - a0 * a1) * m * keep;
    if (a < 0.002) discard;
    // blended (1 - frame alpha, 1): on the empty canvas the same (ink·a, a²) the old SrcAlpha / OneMinusSrcAlpha pass
    // left there, and nothing over what the room drew
    gl_FragColor = vec4(uInk * a, a * a);
  }`;

export function createSonar(renderer) {
  const O = SONAR, el = renderer.domElement, rings = [];
  const ink = [1, 3, 5].map((i) => parseInt(O.ink.slice(i, i + 2), 16) / 255);
  const U = {
    uRes: { value: new THREE.Vector2(1, 1) }, uCss: { value: new THREE.Vector2(1, 1) }, uInk: { value: new THREE.Vector3(...ink) },
    uBase: { value: O.base }, uPeak: { value: O.peak }, uDot: { value: O.dot }, uAmp: { value: O.amp }, uGap: { value: O.spacing },
    uWidth: { value: O.width }, uRings: { value: Array.from({ length: O.rings }, () => new THREE.Vector4()) },
    uSeen: { value: null }, uClear: { value: O.clear }, uFade: { value: O.fade },
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT,
    fragmentShader: `#define RINGS ${O.rings}\n#define STEPS ${STEPS}\n#define TAPS ${TAPS}\n${FRAG}`,
    depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstAlphaFactor, blendDst: THREE.OneFactor }));
  Object.assign(mesh, { frustumCulled: false, matrixAutoUpdate: false });
  const own = new THREE.Scene().add(mesh); // drawn on its own, never in the room's scene (nor its mirror)
  let seen = null;
  const life = () => (Math.hypot(el.clientWidth, el.clientHeight) + O.width) / O.speed; // seconds until it leaves the screen
  return {
    // a ring from (x, y) in CSS px of the canvas; the oldest goes when there are more than five
    ping(x, y, now = performance.now()) { rings.push({ x, y, born: now }); while (rings.length > O.rings) rings.shift(); },
    clear() { rings.length = 0; },
    // right after the room is drawn: keep that frame (its alpha = where the office is), then the dots where it is empty
    draw(camera) {
      const s = renderer.getDrawingBufferSize(U.uRes.value);
      if (!seen || seen.image.width !== s.x || seen.image.height !== s.y) { seen?.dispose(); seen = U.uSeen.value = new THREE.FramebufferTexture(s.x, s.y); }
      renderer.copyFramebufferToTexture(seen);
      const auto = renderer.autoClear; renderer.autoClear = false; renderer.render(own, camera); renderer.autoClear = auto;
    },
    update(now = performance.now()) {
      renderer.getDrawingBufferSize(U.uRes.value); U.uCss.value.set(el.clientWidth || 1, el.clientHeight || 1);
      const L = life();
      for (let i = rings.length - 1; i >= 0; i--) if ((now - rings[i].born) / 1e3 >= L) rings.splice(i, 1);
      U.uRings.value.forEach((v, i) => {
        const r = rings[i]; if (!r) { v.set(0, 0, 0, 0); return; }
        const t = (now - r.born) / 1e3; v.set(r.x, r.y, t * O.speed, 1 - t / L);
      });
    },
    get rings() { return rings.length; },
  };
}

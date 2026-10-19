// 3D office: a *view* of the same session list the 2D UI renders (FR-18/19). No state of its own.
// office.glb comes from Blender (blender/office_lib.py via the Blender MCP): the 8 robots stand at their stations
// (extras: station, sit) with full-quality, opaque materials. Sessions are assigned to those 8 robots.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { createCluster, roleScore, roleOf, pairRoles, GLASS_BACK, SAMS_SCALE, WORK_Y } from './cluster.js';
import { createFace, faceState } from './face.js';
import { createChest } from './chest.js';
import { createBoards } from './boards.js';
import { teamFeed } from './work.js';
import { createSonar, SONAR } from './sonar.js';
import { createNav } from './nav.js';
import { createSpeech, exchange, sayFor } from './speech.js';
import { STATUS } from './status.js';
import * as i18n from './i18n.js'; // namespaced: `t` is a common local name in this file

// assignment preference: desk first, then the work-room stations, then the council seats
const ROBOTS = ['Cyan_Code', 'Green_Chart', 'Purple_Card', 'Orange_Database', 'Red_Shield', 'Gold_Team', 'Green_Gear', 'Pink_Headset'];
// name (roles.js) and accent of each robot, for the hologram boards (boards.js)
const LOOK = Object.fromEntries(Object.entries({ Cyan_Code: '#1fb6d4', Green_Chart: '#2fb36b', Purple_Card: '#8b5cf6', Orange_Database: '#f08a24',
  Red_Shield: '#e5484d', Gold_Team: '#d4a017', Green_Gear: '#5fae3e', Pink_Headset: '#e0559a' }).map(([tag, c]) => [tag, [roleOf(tag).name, c]]));
// agents that aren't working stand REST m back from their desk, clear of it with every gesture (owner: "tangannya tembus
// meja"); R_AGENT = an agent's radius for walking, TURN = how fast it turns on the spot (rad/s, 'turn' clip)
const REST = 0.3, R_AGENT = 0.3, TURN = 2.4;

export async function mountOffice(container, { onSelect, onFail, onMessage, onOverflow, onQuality, quality = 'high', animations = true, robotFinish = 'gloss', floorFinish = 'gloss' }) {
  const probe = document.createElement('canvas');
  if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) { onFail(i18n.tr('WebGL tidak didukung')); return null; }

  // alpha: the office sits directly on the page canvas (no box around it), like the reference
  const renderer = new THREE.WebGLRenderer({ antialias: quality === 'high', alpha: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping; // keeps the assets' own colours (no ACES hue shift)
  container.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = null;
  const sonar = createSonar(renderer); // SAMS's dots around the room, with their rings (sonar.js, drawn after the room)
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  // same diagonal as the reference: looking at the work room's back corner from the front-right
  // reference framing: the work room's back corner up top, council room entering on the right
  // same diagonal as before (front-right, ~45° down), centred on the SAMS island (Blender ISLAND centre, z = -y)
  const HOME = { pos: new THREE.Vector3(8.2, 9.2, 7.6), target: new THREE.Vector3(0.3, 0.9, -2.1) }; // whole board row in view
  camera.position.copy(HOME.pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME.target); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.46; controls.minDistance = 2; controls.maxDistance = 40;
  // Fitted home (owner, 2026-10-17: from the fixed far camera the robots were small and the boards unreadable): the
  // same diagonal, as close as the office's content (desks, robots, boards, vault, gate) allows inside the part of the
  // canvas not under the right panel and the toolbar. Refitted on resize while the view is at home.
  // same compass bearing as the old home (the SAMS diagonal), a little lower (HOME_PITCH) so the island's depth takes
  // less of the height and the robots come out larger
  const HOME_PITCH = THREE.MathUtils.degToRad(28), az = Math.atan2(HOME.pos.x - HOME.target.x, HOME.pos.z - HOME.target.z);
  const HOME_DIR = new THREE.Vector3(Math.cos(HOME_PITCH) * Math.sin(az), Math.sin(HOME_PITCH), Math.cos(HOME_PITCH) * Math.cos(az)), BAR_PX = 20;
  let content = null, atHome = true;
  controls.addEventListener('start', () => { atHome = false; });
  function fitHome() {
    const w = container.clientWidth, h = container.clientHeight; if (!content || !w || !h) return;
    const cam = new THREE.PerspectiveCamera(camera.fov, (w + inset) / h, 0.1, 200);
    const xMax = ((w - inset) / (w + inset)) * 0.97, yTop = 0.97, yBot = -1 + (2 * BAR_PX) / h; // the toolbar sits in the empty front-left corner
    const pts = content, target = new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3()), p = new THREE.Vector3();
    const span = (d) => { // projected extent of the content from distance d
      cam.position.copy(target).addScaledVector(HOME_DIR, d); cam.lookAt(target); cam.updateMatrixWorld();
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const q of pts) { p.copy(q).project(cam); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      return { x0, x1, y0, y1 };
    };
    let d = 0;
    for (let pass = 0; pass < 3; pass++) { // fit the size, then centre it in the free window (asymmetric: the toolbar)
      let lo = 2, hi = 60;
      for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2, s = span(m); (s.x1 - s.x0 <= 2 * xMax && s.y1 - s.y0 <= yTop - yBot) ? (hi = m) : (lo = m); }
      d = hi; const s = span(d);
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const hw = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * d; // world units per NDC unit at the target
      target.addScaledVector(right, ((s.x0 + s.x1) / 2) * hw * cam.aspect).addScaledVector(up, ((s.y0 + s.y1) / 2 - (yTop + yBot) / 2) * hw);
    }
    HOME.target.copy(target); HOME.pos.copy(target).addScaledVector(HOME_DIR, d);
  }
  function goHome() { fitHome(); camera.position.copy(HOME.pos); controls.target.copy(HOME.target); atHome = true; }

  // Look = samsai.co "island" (see 3D Office Vault/kb/output/reverse-engineer-samsai.md): no walls, a floating
  // rounded slab over SAMS's dotted backdrop (CSS, transparent canvas), softbox environment, one shadowed key spot + fill/rim/front, faint mirror floor.
  // Reflections matter: without an environment, glossy plastic shades flat (e.g. the back of the Gold Team helmet).
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(softboxes(), 0.02).texture;
  scene.environmentIntensity = 0.8;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  scene.add(new THREE.HemisphereLight('#f4f7ff', '#d9dbe0', 0.75));
  const key = new THREE.SpotLight('#fff5ea', 120, 0, 0.58, 1, 2);
  Object.assign(key.shadow, { bias: -4e-4, radius: 9, blurSamples: 16, intensity: 0.55 });
  key.shadow.mapSize.set(2048, 2048);
  const fill = new THREE.DirectionalLight('#e4ecff', 0.7), rim = new THREE.DirectionalLight('#ffffff', 2.1), front = new THREE.DirectionalLight('#fffaf4', 0.35);
  for (const l of [key, fill, rim, front]) scene.add(l, l.target);

  let quality_ = quality, anim = animations, mirror = null, floorY = 0, boards = null, nav = null, spots = null;
  // robot accents (SAMS robots are chrome/glossy: metalness 0.45, roughness 0.29, clearcoat 0.75). The Meshy atlases
  // paint the white shell and the coloured accents in one texture, so the accents are found per texel by saturation
  // (linear max - min > ~0.1-0.28); the shell, visor and dark joints keep their own roughness. Finish (owner:
  // "default itu glossy ... metalic itu yang mengkilap"):
  //   "Glossy" (default) - the robots as modelled (their own glossy plastic), nothing changed
  //   "Metalik"          - the shiny one: accents become coloured chrome (metalness 0.85, roughness 0.12) with doubled
  //                        softbox highlights, reflections tinted by the accent
  // One shared uniform switches all 8 robots.
  const METAL = { value: robotFinish === 'metal' ? 1 : 0 };
  const glossy = (m) => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uMetal = METAL;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uMetal;')
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        float accentSat = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) - min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b);
        float accentK = smoothstep(0.1, 0.28, accentSat) * uMetal;
        roughnessFactor = mix(roughnessFactor, 0.12, accentK);
        metalnessFactor = mix(metalnessFactor, 0.85, accentK);`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectSpecular *= 1.0 + accentK; // softbox highlights read as gloss`);
    };
    m.customProgramCacheKey = () => 'robot-accent-finish';
    m.needsUpdate = true;
  };
  function applyQuality() {
    renderer.setPixelRatio(quality_ === 'high' ? Math.min(devicePixelRatio, 2) : 1);
    renderer.shadowMap.enabled = quality_ === 'high'; key.castShadow = quality_ === 'high';
    scene.traverse((o) => { if (o.isMesh && !o.userData.noShadow) o.castShadow = o.receiveShadow = quality_ === 'high'; });
    if (mirror) mirror.visible = quality_ === 'high' && (FLOOR[floorFinish] || FLOOR.gloss).mirror > 0;
  }
  // floor finish (owner: "glossy itu bukan mengkilap", "metalic itu yang mengkilap"): "Glossy" (default) = the white
  // island without reflections (the mirror pass is skipped too); "Metalik" = the shiny one - the same white with the mirror
  // the owner approved (strength 0.55). Colour and sheen calibrated from the HOME camera (readPixels), see 3D Office Vault.
  const FLOOR = { gloss: { color: '#f5f6f9', rough: 0.62, metal: 0, env: 1.2, mirror: 0 },
    metal: { color: '#f5f6f9', rough: 0.62, metal: 0, env: 1.2, mirror: 0.55 } };
  let floorTop = null;
  function applyFloor() {
    const f = FLOOR[floorFinish] || FLOOR.gloss;
    if (floorTop) { floorTop.color.set(f.color); Object.assign(floorTop, { roughness: f.rough, metalness: f.metal, envMapIntensity: f.env }); }
    if (mirror) { mirror.material.uniforms.uStrength.value = f.mirror; mirror.visible = quality_ === 'high' && f.mirror > 0; }
  }

  // ---------- assets ----------
  const robots = new Map(); // tag → robot station
  const clampMips = new Set();
  // ?glb=office.<x>.glb loads another export from public/ (to compare one against the current); nothing else
  const glbUrl = () => { const q = new URLSearchParams(location.search).get('glb') || ''; return /^office[\w.-]*\.glb$/.test(q) ? '/' + q : '/office.glb'; };
  try {
    onMessage?.(i18n.tr('Memuat kantor 3D…'));
    // geometry is Draco-compressed at high precision (owner, 2026-10-17: "pastikan jika dikompres harus masih terlihat
    // jelas dan detail"): positions and UVs 16 bit, normals 12; textures are the original JPEGs, untouched
    const draco = new DRACOLoader().setDecoderPath('/vendor/three/examples/jsm/libs/draco/gltf/');
    const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(glbUrl(), (e) => { if (e.total) onMessage?.(i18n.t('Memuat kantor 3D… {0}%', Math.round((e.loaded / e.total) * 100))); });
    scene.add(gltf.scene);
    buildIsland(gltf.scene);
    // Robot textures are Meshy atlases with tightly packed UV islands: from the normal camera distance the GPU samples
    // deep mip levels where neighbouring islands blend, drawing thin dark "cracks" over heads, visors and bodies.
    // Mips stop at level 2 (1/4 size); close-ups are unchanged. Applied after the first upload (see animate()).
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !/^GEO_(Face|Chest)_/.test(o.name)) for (const t of [o.material.map, o.material.normalMap, o.material.roughnessMap, o.material.metalnessMap]) if (t) clampMips.add(t); });
    gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !/^GEO_(Face|Chest)_/.test(o.name)) glossy(o.material); });
    for (const tag of ROBOTS) {
      const root = gltf.scene.getObjectByName(`TPL_Robot_${tag}`);
      if (root) robots.set(tag, makeRobot(tag, root, gltf.animations));
    }
    boards = createBoards(gltf.scene);
    ({ nav, spots } = buildNav(gltf.scene));
    for (const m of boards.objects) { m.userData.noShadow = true; scene.add(m); }
    // the corners of each piece (one box round everything was far looser on the diagonal: empty corners pushed it back)
    content = [];
    gltf.scene.traverse((o) => {
      if (!o.isMesh || !/^(SAMS_(Desk_|Vault|Gate|HoloScreen|Projector)|GEO_Body_)/.test(o.name)) return;
      const { min: a, max: b } = new THREE.Box3().setFromObject(o);
      for (const x of [a.x, b.x]) for (const y of [a.y, b.y]) for (const z of [a.z, b.z]) content.push(new THREE.Vector3(x, y, z));
    });
    // fitted by the first resize() below (inset is set up there)
    onMessage?.('');
  } catch (err) {
    onFail(i18n.t('office.glb tidak bisa dimuat: {0}', err.message || err));
    return null;
  }
  applyQuality(); applyFloor();

  // The island (slab, LED strips, raised council platform, gate outline) is built in Blender (sams_island() in
  // blender/office_lib.py). ISL_Slab carries its outline as extras: island = [x0, x1, y0, y1, r] in Blender axes
  // (three.js z = -Blender y). Here: only what Blender can't export — mirror, lights fitted to that outline.
  function buildIsland(office) {
    const slab = office.getObjectByName('ISL_Slab');
    if (!slab?.userData.island) { onMessage?.(i18n.tr('office.glb lama: belum ada pulau dari Blender (ISL_Slab) — export ulang dari Blender.')); return; }
    const [x0, x1, y0, y1, r] = slab.userData.island;
    floorY = new THREE.Box3().setFromObject(slab).max.y;
    const c = new THREE.Vector3((x0 + x1) / 2, floorY, -(y0 + y1) / 2);
    const w = x1 - x0, d = y1 - y0, k = Math.max(w, d) / 7.6;
    // samsai.co island: top envMapIntensity 0.42; side 0.9, darkened toward the bottom by vertex colour
    // (1 - 0.2·(depth/0.26)^1.4); desks 0.6; the cyan strip is SAMS's shader on Blender's ISL_LED band (uv.x = across).
    // envMap set explicitly like SAMS: three.js ignores envMapIntensity for materials that only use scene.environment
    const env = (m, k) => Object.assign(m, { envMap: scene.environment, envMapIntensity: k });
    const quiet = [];
    office.traverse((o) => {
      if (!o.isMesh) return; const n = o.material?.name || '';
      // SAMS #eceef1 / env 0.42 reads near-white and glossy only at its hero's grazing angle; from our ~35° camera it read
      // grey (#e3-#e8 vs samsai.co #f0f1f5). Calibrated by readPixels from HOME: #f5f6f9 with env 1.2 -> #f0f1f0, and the
      // stronger softbox sheen gives the gloss the owner sees on samsai.co
      if (n === 'M_Island_Top') floorTop = env(o.material, 1.2); // colour, sheen and mirror: applyFloor()
      else if (n.startsWith('M_Desk_')) env(o.material, 0.6);
      else if (n === 'M_Island_Side') {
        const p = o.geometry.attributes.position, col = new Float32Array(p.count * 3), wp = new THREE.Vector3();
        o.updateWorldMatrix(true, false);
        for (let i = 0; i < p.count; i++) { const l = 1 - 0.2 * Math.min(1, Math.max(0, (floorY - wp.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).y) / 0.26)) ** 1.4; col.set([l, l, l * 1.01], i * 3); }
        o.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
        Object.assign(env(o.material, 0.9), { vertexColors: true, needsUpdate: true });
      } else if (n === 'M_LED_Strip') {
        o.material = new THREE.ShaderMaterial({ ...STRIP, uniforms: { uCore: { value: new THREE.Color('#e9feff').convertLinearToSRGB() }, uGlow: { value: new THREE.Color('#3fe0f2').convertLinearToSRGB() } } });
        o.renderOrder = 2; o.userData.noShadow = true; quiet.push(o);
      }
    });
    // SAMS contact shadows, always on: a soft quad under each desk (0.5) and each agent (0.42, follows it)
    const deskShadow = shadowMat(softShadow(0.66, 0.44, 0.35, 0.42), 0.5);
    office.traverse((o) => {
      if (!o.name.startsWith('SAMS_Desk_') || o.parent?.name.startsWith('SAMS_Desk_')) return;
      const g = new THREE.Group(), q = new THREE.Mesh(new THREE.PlaneGeometry(0.99, 0.77), deskShadow);
      q.rotation.x = -Math.PI / 2; g.add(q); o.getWorldPosition(g.position).setY(floorY + 0.0015); o.getWorldQuaternion(g.quaternion);
      g.userData.noShadow = q.userData.noShadow = true; scene.add(g); quiet.push(g);
    });
    bodyShadow = shadowMat(softShadow(1, 1, 1, 0.7, 64), 0.42);
    // Blender's SAMS_Holo_* are static example screens for the viewport; here holo.js draws them live per session
    office.traverse((o) => { if (o.name.startsWith('SAMS_Holo_')) o.visible = false; });

    mirror = new Reflector(new THREE.ShapeGeometry(rrect(w - 0.09, d - 0.09, r - 0.045), 24), { shader: MIRROR, textureWidth: 1024, textureHeight: 1024, clipBias: 0.003 });
    mirror.rotateX(-Math.PI / 2); mirror.position.set(c.x, floorY + 0.002, c.z);
    Object.assign(mirror.material, { transparent: true, depthWrite: false });
    mirror.renderOrder = 1; mirror.userData.noShadow = true;
    const reflect = mirror.onBeforeRender; // like SAMS: strip and contact shadows stay out of the reflection
    mirror.onBeforeRender = (...a) => { for (const o of quiet) o.visible = false; reflect.apply(mirror, a); for (const o of quiet) o.visible = true; };

    // no sky dome any more: the canvas is transparent over SAMS's dotted backdrop (style.css .office; owner, 2026-10-19:
    // "background 3d officenya sama seperti sams"). The reflection never showed the sky either, so the floor is unchanged
    scene.add(mirror);
    // and never the island itself: the mirror sits 2 mm above the floor and the reflector's 3 mm clip bias let the slab's
    // top render from below - a flat grey sheet over every reflection (SAMS hides its slab in the mirror pass too)
    quiet.push(slab);

    // SAMS rig positions are for a 7.6 m island: scale offsets by k, and the spot's intensity by k² (decay 2)
    const at = (l, p, t = [0, 0, 0]) => { l.position.set(c.x + p[0] * k, floorY + p[1] * k, c.z + p[2] * k); l.target.position.set(c.x + t[0] * k, floorY + t[1] * k, c.z + t[2] * k); };
    at(key, [-3.32, 8.2, 5.3], [0.03, 0, -0.1]); key.intensity = 120 * k * k;
    Object.assign(key.shadow.camera, { near: 4 * k, far: 20 * k }); key.shadow.normalBias = 0.01 * k;
    at(fill, [4.58, 2.6, -0.8]); at(rim, [-0.72, 4.2, -7.8], [0.08, 0.5, 0.1]); at(front, [0.68, 2, 6.7], [0.13, 0.4, 0.1]);
  }

  const walkTo = new THREE.Vector3();

  // Motion comes from Blender (sams_actions() in office_lib.py): per robot the clips <tag>_typing / _raise / _nod / _idle,
  // keyed on the rig's bones (legs untouched, so seated robots stay seated). Played here by session status.
  function makeRobot(tag, root, clips) {
    const mixer = new THREE.AnimationMixer(root);
    const acts = {};
    for (const c of clips) if (c.name.startsWith(tag + '_')) acts[c.name.slice(tag.length + 1)] = mixer.clipAction(c);
    // 'wave' = 'raise' without its baked Bone_Root turn to the room: a wave at an agent walking past, wherever it stands
    if (acts.raise) { const c = acts.raise.getClip().clone(); c.name = `${tag}_wave`; c.tracks = c.tracks.filter((k) => !k.name.startsWith('Bone_Root.')); acts.wave = mixer.clipAction(c); }
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), bodyShadow);
    shadow.rotation.x = -Math.PI / 2; shadow.userData.noShadow = true; scene.add(shadow);
    // click target: the skinned body sits outside the rig and is 300k+ vertices, so picking uses an invisible capsule
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.35, 12), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.68; hit.userData.noShadow = true; root.add(hit);
    const holo = createCluster(tag); scene.add(holo.mesh); // SAMS glass for this robot's role (cluster.js)
    const speech = createSpeech(LOOK[tag][1]); scene.add(speech.mesh); // its real words, on a small hologram (speech.js)
    const faceMesh = scene.getObjectByName(`GEO_Face_${tag}`); // skinned meshes sit at the glTF root, not under the rig
    const face = faceMesh ? createFace(faceMesh, ROBOTS.indexOf(tag) * 1.3) : null;
    const chestMesh = scene.getObjectByName(`GEO_Chest_${tag}`); // the chest logo as a screen (chest.js), blinking with the visor
    const chest = chestMesh ? createChest(chestMesh, ROBOTS.indexOf(tag) * 1.3) : null;
    const home = root.position.clone(), fwd0 = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion); // faces local +Z
    const turned = fwd0.dot(new THREE.Vector3().subVectors(HOME.pos, home).setY(0)) < 0;
    // the glass where SAMS puts it (owner, 2026-10-18: "di depan muka agen dan di atas meja pas", then the samsai close-up
    // "di sams loh kaya gini"; samsai Ml(): over the desk's far side, square to the desk): GLASS_BACK beyond the desk's
    // middle, its origin at the agent's eyes (the visor, bind pose), facing the home side - the agents with their backs
    // to it face their glass like a monitor. It used to turn to the camera, behind the heads of the agents facing it.
    const desk = scene.getObjectByName(`SAMS_Desk_${tag}`);
    desk?.updateWorldMatrix(true, true);
    if (faceMesh) { faceMesh.updateWorldMatrix(true, false); if (!faceMesh.geometry.boundingBox) faceMesh.geometry.computeBoundingBox(); }
    const deskAt = desk ? new THREE.Box3().setFromObject(desk).getCenter(new THREE.Vector3()) : home.clone();
    const eye = faceMesh ? faceMesh.geometry.boundingBox.clone().applyMatrix4(faceMesh.matrixWorld).getCenter(new THREE.Vector3()).y : home.y + 0.85;
    deskAt.y = eye;
    const anchor = deskAt.clone().addScaledVector(fwd0, GLASS_BACK), glassYaw = Math.atan2(fwd0.x, fwd0.z) + (turned ? Math.PI : 0);
    // the agent update's middle level with the agent's eyes (owner, 2026-10-18: "agak ke bawahan sedikit ... pas di mata
    // agen ... tampak melihat beneran"), not the glass origin under it
    anchor.y = eye - WORK_Y;
    const r = { tag, root, mixer, acts, clip: null, shadow, holo, anchor, glassYaw, view: deskAt, speech, sayQ: [], sayUntil: 0, sayKey: null, face, chest, station: root.userData.station || tag, session: null,
      home, yaw0: Math.atan2(fwd0.x, fwd0.z), queue: [], path: null, atLine: 0, prev: null,
      // idle life: where it stands when not working, the activity it is doing, when it may pick the next one
      rest: home.clone().addScaledVector(fwd0, -REST), act: null, next: 2 + ROBOTS.indexOf(tag) * 1.7, last: '', blocked: 0, greetAt: -99, hi: 0, hiTo: null,
      // clips that face the room (raise/present/bow/approve) turn the robot 180° if it has its back to the home camera
      turned,
      // just over its head, where its status pill floats while its glass is closed (cluster.js tick)
      over: new THREE.Vector3(), head: (() => { let b = null; root.traverse((o) => { if (!b && o.isBone && /^Bone_Head(_\d+)?$/.test(o.name)) b = o; }); return b; })() }; // GLTFLoader suffixes repeated names
    r.yaw = r.yaw0;
    play(r, 'idle');
    mixer.update(ROBOTS.indexOf(tag) * 0.37); // robots don't move in lockstep
    return r;
  }

  // ---------- sessions → robots (stable: a session keeps its robot until it leaves the list) ----------
  // ---------- one session's team → robots (owner, 2026-10-17: "bukan persesi ... agen utama itu ceo dan sisanya adalah
  // sub agen"): the office shows ONE session of the Bengkelin project - the one picked in the toolbar, else the one
  // active last. Gold Team (CEO) is its main agent; each sub-agent it started gets the free robot whose role fits its
  // description (meta.json: "Digest UI_UX_SPEC Bagian 9 Langganan" → Payment) and its name (agent_type
  // "payment-integrator", "qa-security" ...; Bengkelin's are all "general-purpose"), else the paths / commands of its
  // own tools, and keeps it.
  const CEO = 'Gold_Team';
  const subOwner = new Map(); // sessionId~agentId → tag
  let selectedId = null, feedMap = new Map(), lastList = [], pinned = null, active = null, lastTeam = null;
  let wantFocus = null; // a focus asked before its robot was there / had its agent: { want, until } (focusAgent)
  const SUB_STATUS = { running: 'running', done: 'complete' }; // a sub-agent's status as a robot status (else idle)
  const TEAM_GRACE = 20e3; // ms a team keeps the office after its turn ends (assign)
  // an agent's own part of its session's feed: the main agent's tools (no agent id) or one sub-agent's
  const agentFeed = (d, aid) => d && { ...d, tools: (d.tools || []).filter((t) => (t.aid || null) === aid), todos: aid ? [] : d.todos, timeline: aid ? [] : d.timeline,
    lastText: aid ? null : d.lastText }; // the main agent's answer is not its sub-agents' (their glass has their own narration)
  // every robot's glass gets its agent, that agent's feed (/api/feed: tools, timeline, todos) and the whole team
  function refreshGlass() {
    const team = [...robots.values()].map((o) => ({ tag: o.tag, session: o.session }));
    for (const r of robots.values()) {
      const s = WORKING.has(r.session?.status) ? r.session : null; // the glass only while the agent works (owner)
      r.holo.set(s, s ? agentFeed(feedMap.get(s.parent || s.id), s.aid || null) : null, team);
    }
  }
  function subView(sess, a) { // a sub-agent as a session-like record for the robot, its glass and its role match
    const tools = (feedMap.get(sess.id)?.tools || []).filter((t) => t.aid === a.id), last = tools[0];
    return { ...sess, id: `${sess.id}~${a.id}`, parent: sess.id, aid: a.id, title: a.desc || a.type || i18n.tr('Sub-agen'), agentType: a.type, status: SUB_STATUS[a.status] || 'idle',
      pending: null, startedAt: a.startedAt, lastActivityAt: a.endedAt || last?.endedAt || last?.startedAt || a.startedAt, tasks: { total: 0, done: 0 },
      lastTool: last ? { tool: last.tool, cmd: last.cmd, file: last.file, kind: last.kind, status: last.status, at: last.endedAt || last.startedAt } : null,
      activity: last ? `${last.tool}${last.cmd ? ' · ' + last.cmd : last.file ? ' · ' + last.file : ''}` : a.desc || a.type || '' };
  }
  // what a robot's agent and its CEO really said to each other (speech.js exchange): a sub-agent's Task brief and its
  // answer (/api/feed subagents), a role sub-session's prompt and its answer
  function talkOf(r) {
    const s = r.session; if (!s || r.tag === CEO) return [];
    if (s.aid) {
      const a = (feedMap.get(s.parent)?.subagents || []).find((x) => x.id === s.aid);
      return a ? exchange({ brief: a.brief, briefId: `t:${a.briefId}`, reply: a.reply, replyId: `r:${s.id}@${a.endedAt}` }) : [];
    }
    if (s.parentId) { const d = feedMap.get(s.id); return d ? exchange({ brief: d.prompt, briefId: `p:${s.id}:${d.prompt}`, reply: d.lastText, replyId: `l:${s.id}:${d.lastText}` }) : []; }
    return [];
  }
  // live: a brief or an answer that wasn't there before is said as it arrives; what was there when the office first got
  // its data stays unsaid (the idle chats replay it)
  const heard = new Set(); let primed = false, heardTeam = null; // heardTeam: the team whose talk `heard` holds (assign)
  function listen() {
    const t = clock.getElapsedTime(), ceo = robots.get(CEO);
    for (const r of robots.values()) {
      const k = r.session?.id || null;
      if (k !== r.sayKey) { r.sayKey = k; r.sayQ.length = 0; }
      if (!k || r === ceo || !ceo) continue;
      for (const l of talkOf(r)) {
        if (heard.has(l.id)) continue;
        heard.add(l.id); if (!primed) continue;
        if (l.who === 'agent' && !busy(r)) goReport(r, [l], t); // done: it walks over to report
        else { const by = l.who === 'ceo' ? ceo : r; tell(by, by === ceo ? r : ceo, l, t); }
      }
    }
    if (robots.size && (!active || feedMap.has(active.id))) primed = true; // not before the team's own feed is in: its talk so far is history
  }
  function assign() {
    const live = lastList.filter((x) => x.status !== 'ended');
    // the latest = working first, then waiting on you, then the most recent activity (a "detected" session without
    // hooks last, however fresh its transcript)
    const rank = (x) => WORKING.has(x.status) ? 0 : STATUS[x.status]?.action ? 1 : x.status === 'detected' ? 3 : 2;
    // a CEO's sub-session (role + parentId from its brief) is never the team itself while its CEO lives: it is a robot
    const liveIds = new Set(live.map((x) => x.id)), isChild = (x) => x.parentId && liveIds.has(x.parentId);
    const best = [...live].filter((x) => !isChild(x)).sort((a, b) => rank(a) - rank(b) || (b.lastActivityAt || 0) - (a.lastActivityAt || 0))[0] || null;
    // the team on screen stays while it works, and for a while after its turn ends (the owner reads the answer and asks
    // again): only a session that starts working takes the office from it. Without this the office jumped to a session
    // with just a background task, or between two working ones, at every gap between prompts (2026-10-18, live demo)
    const prev = active && live.find((x) => x.id === active.id && !isChild(x)), busy = (x) => ['running', 'starting'].includes(x?.status);
    const stay = prev && (busy(prev) || (!busy(best) && Date.now() - (prev.lastActivityAt || 0) < TEAM_GRACE));
    active = live.find((x) => x.id === pinned && !isChild(x)) || (stay ? prev : best);
    // another team took the office (picked in the sidebar, or handed over after TEAM_GRACE): what it said so far is
    // history - the next listen() marks it heard unsaid, and no walk-over of the old team is still waiting its turn
    if ((active?.id ?? null) !== heardTeam) { heardTeam = active?.id ?? null; primed = false; heard.clear(); reportQ.length = 0; }
    for (const r of robots.values()) r.session = null;
    if (active && robots.has(CEO)) robots.get(CEO).session = active;
    // its sub-sessions take their own role's robot first (one per role: working, then the latest), before any sub-agent
    const kids = new Map();
    for (const x of live.filter((x) => active && x.parentId === active.id && robots.has(x.role)).sort((a, b) => rank(a) - rank(b) || (b.lastActivityAt || 0) - (a.lastActivityAt || 0)))
      if (!kids.has(x.role)) kids.set(x.role, x);
    for (const [t, x] of kids) robots.get(t).session = x;
    const subs = active ? feedMap.get(active.id)?.subagents || [] : [];
    const key = (a) => `${active.id}~${a.id}`, keys = new Set(subs.map(key));
    for (const [k, t] of subOwner) if (!keys.has(k) || kids.has(t)) subOwner.delete(k);
    // running sub-agents first, then the latest finished; one robot each (7), a sub-agent keeps the robot it got
    const order = [...subs].sort((a, b) => (b.status === 'running') - (a.status === 'running') || (b.startedAt || 0) - (a.startedAt || 0));
    const taken = new Set([CEO, ...kids.keys(), ...order.map((a) => subOwner.get(key(a))).filter(Boolean)]);
    const fresh = order.filter((a) => !subOwner.has(key(a))), running = fresh.filter((a) => a.status === 'running');
    // Bengkelin runs 8-11 sub-agents at once: finished ones give their robots up to running ones that have none, oldest first
    let need = running.length - ROBOTS.filter((x) => robots.has(x) && !taken.has(x)).length;
    for (const a of [...order].reverse()) {
      if (need <= 0) break;
      if (a.status !== 'running' && subOwner.has(key(a))) { taken.delete(subOwner.get(key(a))); subOwner.delete(key(a)); need--; }
    }
    const score = (x, a) => roleScore(x, subView(active, a), agentFeed(feedMap.get(active.id), a.id));
    for (const group of [running, fresh.filter((a) => a.status !== 'running')]) // running ones choose first
      for (const [id, t] of pairRoles(group, ROBOTS.filter((x) => robots.has(x) && !taken.has(x)), score)) { subOwner.set(`${active.id}~${id}`, t); taken.add(t); }
    for (const a of order) { const t = subOwner.get(key(a)); if (t) robots.get(t).session = subView(active, a); }
    for (const r of robots.values()) {
      const cur = r.session?.status;
      // SAMS "approve": the agent that was waiting on you celebrates once when it gets going again
      if (STATUS[r.prev]?.action && cur && !STATUS[cur].action && cur !== 'ended') r.queue = [['approve', clock.getElapsedTime() + 2.6]];
      r.prev = cur;
      if (!r.placed) { r.placed = true; r.root.position.copy(spot(r)); } // first data: straight to its spot, no shuffle
      paint(r);
    }
    const placed = new Set(kids.values());
    onOverflow?.(live.filter((x) => x !== active && !placed.has(x)), active, live);
    refreshGlass();
    listen();
    const agents = [...robots.values()].filter((r) => r.session).map((r) => ({ tag: r.tag, name: LOOK[r.tag][0], color: LOOK[r.tag][1], role: roleOf(r.tag)?.role || '',
      // a sub-session: its own key + session id (sid) so the dock / pages read its feed, not the CEO's main agent
      aid: r.session.aid || (r.session.parentId ? `sesi:${r.session.id}` : null), sid: r.session.parentId ? r.session.id : null,
      type: r.session.aid || r.session.parentId ? r.session.title : null, status: r.session.status, startedAt: r.session.startedAt,
      lastActivityAt: r.session.lastActivityAt, last: r.session.lastTool }));
    // roster: all 8 robots, the ones without an agent in this session marked idle (owner: "bukankah ada 8?")
    const roster = ROBOTS.filter((tg) => robots.has(tg)).map((tg) => agents.find((a) => a.tag === tg)
      || { tag: tg, name: LOOK[tg][0], color: LOOK[tg][1], role: roleOf(tg)?.role || '', idle: true, status: 'offline' });
    lastTeam = active ? { id: active.id, title: active.title, agents, roster } : null; // app.js dock
    boards?.set(lastList, (id) => id === active?.id ? { name: LOOK[CEO][0], color: LOOK[CEO][1] } : { name: i18n.tr('Tanpa robot'), color: '#94a3b8' },
      active && { s: active, feed: teamFeed(feedMap.get(active.id), agents, (id) => feedMap.get(id)), agents }); // the boards show this team, sub-sessions' work included
    if (wantFocus) { if (performance.now() > wantFocus.until) wantFocus = null; else focusAgent(wantFocus.want); }
  }
  function update(list) { lastList = list; assign(); }

  function paint(r) {
    r.root.traverse((o) => { if (o.isMesh) o.userData.sessionId = r.session?.parent || r.session?.id || null; }); // picking: its session
  }

  // ---------- animation: status → motion (§11), Blender clips crossfaded like SAMS (≈0.45 s blends) ----------
  const clock = new THREE.Clock();
  const CLIP_OF = { running: 'typing', starting: 'typing', background: 'typing', permission: 'raise', input: 'raise', error: 'error', complete: 'nod' };
  const NEEDS = new Set(['permission', 'input']);
  const WORKING = new Set(['running', 'starting', 'background']);
  // ---------- idle life (owner, 2026-10-17: "jangan dibuat ngobrol terus ... buat aktivitas lain seperti jalan jalan, atau
  // mengecek papan"): an agent with nothing to do picks something every few seconds, never the same twice running - read
  // a hologram board, stroll round the island, check the vault, chat with a neighbour (8-12 s, one pair at a time),
  // stretch or look round by its desk - and waves at agents it passes. Work comes first: when its session starts it walks
  // straight back to its desk. Walks follow nav.js routes; an agent stops rather than walk into another one ("bertabrakan
  // bisa tembus") and, held up, looks for a way round it. Blender clips: read, look, stretch, tap, turn, talk, nod, point.
  // chats are real (owner, 2026-10-19: "percakapan antar agen juga harus asli"): only the CEO with an agent it briefed,
  // replaying what they said - its brief, the agent's answer - on their holograms (speech.js); the speaker gestures
  // ('talk'), the listener nods. No real words, no chat
  const KINDS = [['board', 3], ['stroll', 3], ['vault', 1.5], ['chat', 1.5], ['stretch', 1.5], ['look', 1.5]]; // weights
  const rand = (a, b) => a + Math.random() * (b - a);
  // busy = it has its own thing to show: work (typing at its desk), waiting on you or an error (by its desk), the team line
  const busy = (r) => team || !!(r.session && (WORKING.has(r.session.status) || STATUS[r.session.status]?.action || r.session.status === 'error'));
  const spot = (r) => WORKING.has(r.session?.status) ? r.home : r.rest; // where it stands between activities
  const near = (r, p, d = 0.06) => Math.hypot(r.root.position.x - p.x, r.root.position.z - p.z) < d;
  const gap = (a, b) => Math.hypot(a.root.position.x - b.root.position.x, a.root.position.z - b.root.position.z);

  function buildNav(office) { // the walkable floor and where the activities happen, from the Blender layout
    const parts = [], re = /^SAMS_(Desk_|Vault|Projector_|Gate)/;
    office.traverse((o) => { if (re.test(o.name) && !re.test(o.parent?.name || '')) parts.push(o); });
    const box = (o) => { const b = new THREE.Box3().setFromObject(o); return [b.min.x, b.min.z, b.max.x, b.max.z]; };
    const [x0, z0, x1, z1] = box(office.getObjectByName('ISL_Slab'));
    const n = createNav({ x0, x1, z0, z1, boxes: parts.map(box), pad: R_AGENT });
    const y = [...robots.values()][0]?.home.y ?? floorY;
    // the boards face the desks (+z): read from 1.3 m in front of the projector; the vault faces +x (sams_scene)
    const boardAt = parts.filter((o) => o.name.startsWith('SAMS_Projector_')).map((o) => { const p = o.getWorldPosition(new THREE.Vector3()); return { at: new THREE.Vector3(p.x, y, p.z + 1.3), yaw: Math.PI }; });
    const vb = parts.find((o) => o.name === 'SAMS_Vault'), v = vb && box(vb);
    const vault = v && { at: new THREE.Vector3(v[2] + R_AGENT + 0.03, y, (v[1] + v[3]) / 2), yaw: -Math.PI / 2 };
    // stroll stops in the open: the corners, behind the back row, the middle aisle (dropped if the layout covers one)
    const stroll = [[-4.6, 1.9], [-4.7, -2.6], [-2.4, -3.4], [0.6, -3.3], [3.4, -3.4], [4.9, -2.2], [4.9, 0.4], [4.8, 2.1], [-1.9, -0.25], [1.9, -0.25]]
      .filter(([x, z]) => n.free(x, z)).map(([x, z]) => new THREE.Vector3(x, y, z));
    return { nav: n, spots: { boards: boardAt, vault, stroll } };
  }
  function route(r, to) { // nav.js route round the furniture and the other agents (discs of two radii)
    const discs = [...robots.values()].filter((o) => o !== r).map((o) => ({ x: o.root.position.x, z: o.root.position.z, r: 2 * R_AGENT }));
    const pts = nav?.plan({ x: r.root.position.x, z: r.root.position.z }, { x: to.x, z: to.z }, discs);
    return pts ? pts.map((p) => new THREE.Vector3(p.x, r.home.y, p.z)) : null;
  }
  // the agent a step to (x, z) would walk into: closer than two radii and getting closer
  const blocker = (r, x, z) => [...robots.values()].find((o) => {
    if (o === r) return false;
    const d = Math.hypot(o.root.position.x - x, o.root.position.z - z);
    return d < 2 * R_AGENT - 0.02 && d < gap(o, r);
  });
  function partner(r) { // whom it really talked to - the CEO, or (for the CEO) an agent it briefed -, free and at its spot
    const free = (o) => o && !busy(o) && !o.act && !o.path && !o.queue.length && near(o, o.rest);
    if (r.tag === CEO) return [...robots.values()].find((o) => o !== r && talkOf(o).length && free(o)) || null;
    const ceo = robots.get(CEO);
    return talkOf(r).length && free(ceo) ? ceo : null;
  }
  // a line for `by` to say to `to` at time `at` (dropped if `to`'s agent has changed by then)
  const tell = (by, to, l, at) => by.sayQ.push({ to, toKey: to.session?.id, kind: l.kind, text: l.text, at });
  const tellAll = (sub, ceo, lines, t) => { let k = t; for (const l of lines) { const by = l.who === 'ceo' ? ceo : sub; tell(by, by === ceo ? sub : ceo, l, k); k += sayFor(l.text) + 0.4; } };
  // where an agent stands to report to the CEO: 0.95 m from it on the agent's own side (else turned a little either
  // way), on free floor it can reach
  function beside(ceo, r) {
    if (!nav) return null;
    const c = ceo.root.position, d = new THREE.Vector3().subVectors(r.rest, c).setY(0).normalize();
    const clear = (p) => [...robots.values()].every((o) => o === r || o === ceo || Math.hypot(o.root.position.x - p.x, o.root.position.z - p.z) > 2 * R_AGENT);
    for (const a of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
      const p = c.clone().addScaledVector(d.clone().applyAxisAngle(Y, a), 0.95); p.y = r.home.y;
      if (nav.free(p.x, p.z) && clear(p) && route(r, p)) return p;
    }
    return null;
  }
  // one at a time at the CEO's desk: the others wait at theirs for their turn (a wave of sub-agents finishing together
  // crowded round it - 2026-10-19 test)
  const reportQ = [];
  function nextReport(t) {
    const ceo = robots.get(CEO);
    if (!anim || team) { for (const q of reportQ.splice(0)) tellAll(q.r, ceo, q.lines, t); return; } // said from where they are
    if (!reportQ.length || !ceo || reporting(ceo)) return;
    const q = reportQ.shift();
    if (q.r.session?.id === q.key && !busy(q.r)) goReport(q.r, q.lines, t);
  }
  // owner, 2026-10-19: "buat sub-agen berjalan mendekati Gold saat melapor, lalu kembali ke mejanya": it walks over,
  // says its lines there facing the CEO (in an idle chat the CEO's brief first), then walks back to its desk; with
  // nowhere to stand (or the animations off, the team line on) it says them from where it is
  function goReport(r, lines, t) {
    const ceo = robots.get(CEO), now = ceo && reporting(ceo);
    if (anim && !team && now && now !== r) { reportQ.push({ r, lines, key: r.session?.id }); return true; } // its turn comes
    const at = anim && !team && ceo ? beside(ceo, r) : null;
    if (!at) { tellAll(r, ceo, lines, t); return false; }
    if (r.act) endAct(r, t);
    r.act = { kind: 'report', i: 0, until: 0, routed: false, away: true, spot: at, with: ceo, t0: t,
      steps: [{ go: at }, { chat: ceo, lines, dur: lines.reduce((s, l) => s + sayFor(l.text) + 0.4, 0.8) }, { go: r.rest }] };
    return true;
  }
  // the agent walking over to report to the CEO, or reporting to it now (not once it walks back)
  const reporting = (ceo) => [...robots.values()].find((o) => o.act?.kind === 'report' && o.act.with === ceo && o.act.i < 2) || null;
  function startAct(r, t) {
    const all = [...robots.values()], away = all.filter((o) => o.act?.away).length, taken = new Set(all.map((o) => o.act?.spot));
    const boardsFree = spots.boards.filter((b) => !taken.has(b)), mate = partner(r);
    const ok = { board: away < 3 && boardsFree.length, stroll: away < 3 && spots.stroll.length, vault: away < 3 && spots.vault && !taken.has(spots.vault),
      chat: mate && !all.some((o) => o.act?.kind === 'report'), stretch: true, look: true };
    const pool = KINDS.filter(([k]) => k !== r.last && ok[k]);
    let roll = Math.random() * pool.reduce((s, [, w]) => s + w, 0), kind = pool[0][0];
    for (const [k, w] of pool) if ((roll -= w) < 0) { kind = k; break; }
    const a = { kind, i: 0, until: 0, routed: false, away: ['board', 'stroll', 'vault'].includes(kind), spot: null, with: null, t0: t };
    if (kind === 'board') {
      const b = boardsFree[Math.floor(Math.random() * boardsFree.length)]; a.spot = b;
      a.steps = [{ go: b.at }, { clip: 'read', dur: rand(6, 9), yaw: b.yaw }, { clip: 'point', dur: 2.2, yaw: b.yaw }, { clip: 'nod', dur: 1.5, yaw: b.yaw }, { go: r.rest }];
    } else if (kind === 'vault') {
      const v = spots.vault; a.spot = v;
      a.steps = [{ go: v.at }, { clip: 'tap', dur: 3, yaw: v.yaw }, { clip: 'nod', dur: 1.5, yaw: v.yaw }, { go: r.rest }];
    } else if (kind === 'stroll') {
      const open = spots.stroll.filter((p) => all.every((o) => o === r || (o.root.position.distanceTo(p) > 1.2 && o.act?.spot !== p)));
      const [p1, p2] = open.sort(() => Math.random() - 0.5); a.spot = p1;
      a.steps = [p1 && { go: p1 }, p1 && { clip: 'look', dur: 3.5 }, p2 && { go: p2 }, p2 && { clip: 'look', dur: 3.5 }, { go: r.rest }].filter(Boolean);
    } else if (kind === 'chat') { // the agent walks over to the CEO, they replay the brief and its answer (goReport)
      const ceo = r.tag === CEO ? r : mate, sub = ceo === r ? mate : r;
      if (!goReport(sub, talkOf(sub), t)) sub.next = t + rand(8, 14);
      sub.last = r.last = kind; if (r === ceo) r.next = t + rand(4, 8);
      return; // the CEO waits where it stands and turns to it
    } else a.steps = [{ clip: kind, dur: 6, yaw: r.yaw0 }];
    r.act = a;
  }
  function runAct(r, t) { // -> { clip, yaw } while it stands; null while it walks (r.path) or once it is done
    const a = r.act, st = a.steps[a.i];
    if (!st) { endAct(r, t); return null; }
    if (st.go) {
      if (!a.routed) { a.routed = true; r.path = route(r, st.go); if (!r.path) endAct(r, t); return null; } // walled in: later
      if (r.path) return null;
      a.i++; a.routed = false; return runAct(r, t);
    }
    if (st.lines && !st.said) { st.said = true; tellAll(r, st.chat, st.lines, t + 0.3); } // arrived: now they speak
    a.until ||= t + st.dur;
    if (t > a.until) { a.i++; a.until = 0; return runAct(r, t); }
    if (st.chat) { // facing the other one: talking while its hologram is up, nodding while the other one's is
      const b = st.chat.root.position;
      return { clip: r.speech.on ? 'talk' : 'nod', yaw: Math.atan2(b.x - r.root.position.x, b.z - r.root.position.z) };
    }
    return { clip: st.clip, yaw: st.yaw ?? r.yaw };
  }
  function endAct(r, t) {
    const a = r.act; if (!a) return;
    if (a.with?.act?.with === r) { a.with.act = null; a.with.last = a.kind; a.with.next = t + rand(2, 5); }
    r.last = a.kind; r.act = null; r.next = t + rand(2, 6);
    if (!team) r.path = null; // routed to where it belongs next frame
  }
  function greetings(t) { // a walking agent waves once at a free agent it passes, and gets a wave back
    for (const a of robots.values()) {
      if (!a.path || busy(a) || a.hi > t || t - a.greetAt < 25) continue;
      for (const b of robots.values()) {
        if (b === a || busy(b) || b.queue.length || b.hi > t || t - b.greetAt < 25 || b.act?.kind === 'chat' || gap(a, b) > 1.3) continue;
        a.hi = b.hi = t + 1.6; a.greetAt = b.greetAt = t; a.hiTo = b; b.hiTo = a; break;
      }
    }
  }
  // team line (SAMS "team" chapter): every agent walks to the front of the island, faces the room, waves and presents.
  // Blender (x, y) -> three (x, -y); the pairs' far agents step out sideways and take the aisles, clear of the desks.
  // null z = the robot's own z. The line forms in the middle aisle between the two rows (three z -0.3); each agent
  // steps sideways into the gap beside its desk and walks up/down it, so no walk crosses a desk or another walk.
  const LINE = {
    Cyan_Code: [[-3.8, null], [-3.8, 0.0], [-3.5, -0.3]], Green_Chart: [[-1.9, null], [-1.9, 0.0], [-1.5, -0.3]],
    Purple_Card: [[0.0, null], [0.0, 0.0], [0.5, -0.3]], Orange_Database: [[1.9, null], [1.9, 0.0], [2.5, -0.3]],
    Red_Shield: [[-1.9, null], [-1.9, -0.6], [-2.5, -0.3]], Gold_Team: [[0.0, null], [0.0, -0.6], [-0.5, -0.3]],
    Green_Gear: [[1.9, null], [1.9, -0.6], [1.5, -0.3]], Pink_Headset: [[3.8, null], [3.8, -0.6], [3.5, -0.3]] };
  const WALK = 0.45; // m/s, matches the walk clip's stride
  let team = false;
  const Y = new THREE.Vector3(0, 1, 0);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  function greet(r) { // click: wave -> present -> bow (SAMS click cycle), then back to its status
    const t = clock.getElapsedTime();
    r.queue = [['raise', t + 1.6], ['present', t + 4.2], ['bow', t + 6.4]];
  }
  function setTeam(on) {
    team = on;
    for (const r of robots.values()) {
      endAct(r, clock.getElapsedTime());
      const pts = LINE[r.tag]; if (!pts) continue;
      const line = pts.map(([x, z]) => new THREE.Vector3(x, r.home.y, z ?? r.home.z));
      // out: a nav.js route to the line's first point (the agent may be anywhere on its activities), then the line;
      // back: the line reversed, and from there idle life routes it to its desk / rest spot
      r.path = on ? [...(route(r, line[0]) || [line[0]]), ...line.slice(1)] : line.slice(0, -1).reverse();
      r.atLine = 0;
      if (!anim) { r.root.position.copy(on ? line.at(-1) : spot(r)); r.path = null; r.atLine = on ? clock.getElapsedTime() : 0; }
    }
  }
  // the nearest free robot points at a teammate that needs you, 4 s out of every 14 (SAMS: Blue joins "needs")
  function pointers(t) {
    const out = new Map();
    for (const a of robots.values()) {
      if (!NEEDS.has(a.session?.status)) continue;
      let best = null, bd = Infinity;
      for (const b of robots.values()) {
        if (b === a || busy(b) || b.queue.length || b.path || b.act?.away || b.act?.kind === 'chat' || out.has(b)) continue; // by its desk only
        const d = b.root.position.distanceTo(a.root.position);
        if (d < bd) { bd = d; best = b; }
      }
      if (best && (t + ROBOTS.indexOf(a.tag) * 3) % 14 < 4) out.set(best, a);
    }
    return out;
  }
  function play(r, name) {
    const next = r.acts[name] || r.acts.idle;
    if (!next || r.clip === next) return;
    next.reset().setEffectiveWeight(1).play();
    if (r.clip) r.clip.crossFadeTo(next, 0.45, false); else next.fadeIn(0.01);
    r.clip = next;
  }
  // the line a robot says now: the next one queued for it once due - unless the agent it was for has moved on - shown
  // for sayFor(text) seconds, shorter (3 s at least) while more wait, so a wave of briefs keeps pace with the work
  const sayAt = new THREE.Vector3(), SAY_UP = 0.36;
  function speak(r, t) {
    if (r.speech.on && t < r.sayUntil) return;
    while (r.sayQ.length && r.sayQ[0].at <= t && r.sayQ[0].to.session?.id !== r.sayQ[0].toKey) r.sayQ.shift();
    const l = r.sayQ.length && r.sayQ[0].at <= t ? r.sayQ.shift() : null;
    if (!l) { if (r.speech.on) r.speech.hush(); return; }
    r.speech.say({ from: LOOK[r.tag][0], to: LOOK[l.to.tag][0], color: LOOK[r.tag][1], kind: l.kind, text: l.text }, performance.now());
    r.sayUntil = t + Math.max(3, sayFor(l.text) / (1 + 0.5 * r.sayQ.filter((x) => x.at <= t).length));
  }
  let lastT = 0;
  function animate() {
    // nothing on screen (another page, the 2D view, a hidden tab): no frame; the clock kept so dt stays small on return
    if (document.hidden || container.offsetParent === null) { lastT = clock.getElapsedTime(); return; }
    const t = clock.getElapsedTime(), dt = t - lastT, now = performance.now(); lastT = t;
    if (zoomed && !WORKING.has(zoomed.session?.status)) unzoom(); // its work ended: the glass goes back and fades out
    let popped = 0;
    const pointing = anim && !team ? pointers(t) : new Map();
    if (anim && !team) greetings(t);
    const level = glassLevels();
    nextReport(t);
    for (const r of robots.values()) {
      const s = r.session?.status;
      while (r.queue.length && r.queue[0][1] < t) r.queue.shift();
      if (r.act && (busy(r) || !anim)) endAct(r, t); // work, waiting on you or the team line come first
      if (!anim && !team) { r.path = null; r.root.position.copy(spot(r)); }
      let st = null;
      if (anim && !team && !r.path && !r.queue.length && r.hi <= t) {
        const rep = r.tag === CEO ? reporting(r) : null; // an agent on its way to report: the CEO waits for it
        if (!r.act && !busy(r) && t > r.next && near(r, r.rest) && !rep) startAct(r, t);
        if (r.act) st = runAct(r, t);
        else if (!near(r, spot(r)) && t > (r.retry || 0)) { r.path = route(r, spot(r)); if (!r.path) r.retry = t + 1; } // back to its desk / rest spot
        else if (rep && !busy(r)) { // turned to it; nodding while it reports, talking while its own brief is replayed
          const p = rep.root.position;
          st = { clip: r.speech.on ? 'talk' : rep.act.steps[rep.act.i]?.chat ? 'nod' : 'idle', yaw: Math.atan2(p.x - r.root.position.x, p.z - r.root.position.z) };
        }
      }
      // its status clip only where it belongs: typing at the desk, raise / error / nod just behind it
      let clip = near(r, spot(r), 0.12) ? CLIP_OF[s] || 'idle' : 'idle', yaw = r.yaw0;
      const moving = !!r.path && r.hi <= t && !r.queue.length;
      if (moving) { // walking the route, facing where it goes: turns on the spot first, stops for whoever is in the way
        const step = walkTo.copy(r.path[0]).sub(r.root.position).setY(0), d = step.length();
        if (d < 0.02) { r.root.position.copy(r.path.shift()); clip = 'walk'; yaw = r.yaw; if (!r.path.length) { r.path = null; r.atLine = team ? t : 0; } }
        else {
          yaw = Math.atan2(step.x, step.z);
          if (Math.abs(wrap(yaw - r.yaw)) > 0.7) clip = 'turn';
          else {
            const k = Math.min(1, (WALK * dt) / d), nx = r.root.position.x + step.x * k, nz = r.root.position.z + step.z * k;
            if (blocker(r, nx, nz)) { // held up: stand, and after a moment look for a way round
              clip = 'idle';
              if ((r.blocked += dt) > 0.6 + Math.random() * 0.6) { r.blocked = 0; r.path = route(r, r.path.at(-1)) || r.path; }
            } else { r.root.position.x = nx; r.root.position.z = nz; r.blocked = 0; clip = 'walk'; }
          }
        }
      } else {
        const stay = !LINE[r.tag]; // a robot without a route waves from where it stands
        if (team && (r.atLine || stay)) { // in line
          yaw = Math.atan2(camera.position.x - r.root.position.x, camera.position.z - r.root.position.z) + (r.turned ? Math.PI : 0);
          clip = stay || t - r.atLine < 3 ? 'raise' : 'present';
        } else if (r.queue.length) clip = r.queue[0][0];
        else if (r.hi > t) { const b = r.hiTo.root.position; yaw = Math.atan2(b.x - r.root.position.x, b.z - r.root.position.z); clip = 'wave'; }
        else if (pointing.has(r)) {
          const a = pointing.get(r).root.position;
          yaw = Math.atan2(a.x - r.root.position.x, a.z - r.root.position.z); clip = 'point';
        } else if (st) { clip = st.clip; yaw = st.yaw; }
      }
      // turning: on the spot with small steps ('turn') when it is more than a nudge, eased otherwise
      const dy = wrap(yaw - r.yaw);
      if (!anim) r.yaw = yaw;
      else if (clip !== 'walk' && Math.abs(dy) > (moving ? 0.7 : 0.35)) { clip = 'turn'; r.yaw += Math.sign(dy) * Math.min(Math.abs(dy), TURN * dt); }
      else r.yaw += dy * Math.min(1, dt * 6);
      r.root.quaternion.setFromAxisAngle(Y, r.yaw);
      play(r, clip);
      r.mixer.update(anim ? dt : 0);
      const fs_ = faceState(r.session, clip);
      r.face?.update(fs_, anim ? t : 1);
      r.chest?.update(fs_, r.session?.status, anim ? t : 1, anim ? dt : 1);
      // readable from both sides, like SAMS (owner, 2026-10-18: "kok holonya satu arah doang? gabisa depan belakang"):
      // the glass shows its front to whichever side the camera is on, turning over as the camera crosses its plane
      // (edge-on then, so the turn doesn't show)
      const behind = (camera.position.x - r.anchor.x) * Math.sin(r.glassYaw) + (camera.position.z - r.anchor.z) * Math.cos(r.glassYaw) < 0;
      (r.head || r.root).getWorldPosition(r.over).y += r.head ? 0.45 : 1.5; // the neck pivot -> over the helmet
      r.holo.tick(now, dt, r.anchor, camera, anim, level.get(r) ?? 1, r === zoomed ? free : 0, r.glassYaw + (behind ? Math.PI : 0), r.over);
      speak(r, t); r.speech.tick(now, dt, camera, sayAt.copy(r.over).setY(r.over.y + SAY_UP), anim); // its real words over its status pill
      popped = Math.max(popped, r.holo.pop);
      r.root.getWorldPosition(r.shadow.position).setY(floorY + 0.0025);
    }
    boards?.tick(now, anim, dt, camera, zoomedBoard, free, zoomedBoard ? null : level.panels);
    popped = Math.max(popped, boards?.pop || 0);
    scrim.material.opacity = popped * 0.82; scrim.visible = popped > 0.005;
    rings(now, level);
    controls.update();
    renderer.render(scene, camera);
    if (content) sonar.draw(camera); // none until the office is in
    if (clampMips.size) { // WebGL2 TEXTURE_MAX_LEVEL; three.js doesn't expose it, so set it on its GL texture once uploaded
      const gl = renderer.getContext();
      for (const t of clampMips) { const p = renderer.properties.get(t); if (!p.__webglTexture) continue; gl.bindTexture(gl.TEXTURE_2D, p.__webglTexture); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 2); clampMips.delete(t); }
    }
    frames++;
  }

  // SAMS's sonar (samsai.co, see sonar.js): a ring every 3.2 s from the helmet of an agent at work (else from a spot in
  // the middle of the view), one from the agent whose glass opens (at most every 4.5 s), one where you click; none with
  // the animations off or reduced motion. SAMS's dots blink as the rings sweep over them
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let ringNext = 0, ringGlass = -1e9, ringFull = null;
  const ringAt = new THREE.Vector3();
  function ringFrom(world, now) {
    ringAt.copy(world).project(camera); if (ringAt.z > 1 || Math.abs(ringAt.x) > 1.1 || Math.abs(ringAt.y) > 1.1) return false;
    const el = renderer.domElement; sonar.ping((ringAt.x + 1) / 2 * el.clientWidth, (1 - ringAt.y) / 2 * el.clientHeight, now); return true;
  }
  function rings(now, level) {
    if (!anim || calm.matches) { sonar.clear(); sonar.update(now); return; }
    const full = [...level].find(([, v]) => v === 2)?.[0] || null;
    if (full !== ringFull) { ringFull = full; if (full && now - ringGlass > SONAR.gap * 1e3 && ringFrom(full.over, now)) ringGlass = now; }
    if (now >= ringNext) {
      ringNext = now + SONAR.every * 1e3;
      const busyNow = [...robots.values()].filter((r) => WORKING.has(r.session?.status)), r = busyNow[Math.floor(Math.random() * busyNow.length)];
      if (!r || !ringFrom(r.over, now)) { const el = renderer.domElement; sonar.ping(el.clientWidth * (0.2 + Math.random() * 0.6), el.clientHeight * (0.25 + Math.random() * 0.5), now); }
    }
    sonar.update(now);
  }

  // How much of each working agent's glass shows (owner, 2026-10-18: "kukira setiap holo itu akan muncul ketika
  // dibutuhkan ... misal semua agen sedang membuka monitor, apa ga tabrakan"): 2 = the full glass for one agent at a
  // time - the zoomed / selected one, else the one nearest the middle of the screen within 6.5 m; 1 = its status
  // pills over the desk for every other working agent (and for all of them from afar); 0 = none for one standing
  // between the camera and the full glass on screen
  const LV = { full: [new THREE.Vector3(-0.95, -0.95, 0), new THREE.Vector3(1.7, 1.0, 0)], pills: [new THREE.Vector3(-0.32, 0, 0), new THREE.Vector3(0.32, 0.1, 0)] };
  const lvP = new THREE.Vector3(), lvA = new THREE.Vector3(), lvB = new THREE.Vector3();
  const screenBox = (r, [a, b]) => { // the glass-local box (cluster units) as a rectangle in NDC
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const x of [a.x, b.x]) for (const y of [a.y, b.y]) { r.holo.mesh.localToWorld(lvP.set(x, y, 0)).project(camera); x0 = Math.min(x0, lvP.x); x1 = Math.max(x1, lvP.x); y0 = Math.min(y0, lvP.y); y1 = Math.max(y1, lvP.y); }
    return { x0, x1, y0, y1 };
  };
  function glassLevels() {
    const out = new Map(), on = [...robots.values()].filter((r) => r.session);
    let full = zoomed;
    if (!full) {
      const sel = on.find((r) => r.session.id === selectedId && camera.position.distanceTo(r.anchor) < 9.5);
      let best = 1.2;
      full = sel || null;
      if (!sel) for (const r of on) {
        if (camera.position.distanceTo(r.anchor) > 6.5) continue;
        lvP.copy(r.anchor).project(camera); const off = Math.hypot(lvP.x, lvP.y);
        if (lvP.z < 1 && off < best) { best = off; full = r; }
      }
    }
    const fb = full && screenBox(full, LV.full), fd = full && camera.position.distanceTo(full.anchor);
    const over = (b) => b.x0 < fb.x1 && b.x1 > fb.x0 && b.y0 < fb.y1 && b.y1 > fb.y0;
    for (const r of on) {
      if (r === full) { out.set(r, 2); continue; }
      const b = fb && camera.position.distanceTo(r.anchor) < fd && screenBox(r, LV.pills);
      out.set(r, b && over(b) ? 0 : 1);
    }
    // the furniture's floating panels (the gate's requests, the vault's cards) give way too while a glass is open
    out.panels = new Set(fb ? (boards?.extras || []).filter((p) => over(screenBox({ holo: { mesh: p.mesh } },
      [lvA.set(-p.w / 2, -p.h / 2, 0), lvB.set(p.w / 2, p.h / 2, 0)]))).map((p) => p.key) : []);
    return out;
  }

  // ---------- picking ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), down = { x: 0, y: 0 };
  // the browser sends a click after every press and release on the canvas, a camera drag too: one that moved more than
  // a few px was a drag, not a click (owner, 2026-10-19: a drag started on a robot opened its panel)
  renderer.domElement.addEventListener('pointerdown', (e) => { down.x = e.clientX; down.y = e.clientY; });
  renderer.domElement.addEventListener('click', (e) => {
    if (e.detail && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (anim && !calm.matches && e.detail !== 0) sonar.ping(e.clientX - rect.left, e.clientY - rect.top); // SAMS: a ring where you click
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    // an enlarged board: a click on one of its cards opens that session (the robot of the card's agent); anywhere else
    // puts it back (owner: "jika di klik misal di bagian hook collector, nah itu bisa dibuka dan berfungsi")
    if (zoomedBoard) {
      const bh = ray.intersectObjects(boards.meshes.filter((m) => m.visible), false)[0], card = bh && boards.pick(bh.object, bh.point);
      if (card?.uri && /^obsidian:\/\/open\?path=/.test(card.uri)) location.href = card.uri; // a note of the vault's Obsidian card
      else if (card?.id) onSelect(card.id, card.tag); else unzoom();
      return;
    }
    if (zoomed) { unzoom(); return; } // any click puts the enlarged glass back
    const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const hit = ray.intersectObjects([...robots.values()].flatMap((r) => [r.root, r.holo.mesh]), true).find((h) => shown(h.object)); // off duty too
    // a hologram board in front of whatever else was hit: it pops out like the agents' glass
    const board = boards && ray.intersectObjects(boards.meshes.filter((m) => m.visible), false)[0];
    if (board && (!hit || board.distance < hit.distance)) { zoomedBoard = boards.keyOf(board.object); controls.enabled = false; return; }
    // the furniture does a job (owner): the vault opens its cards of project context, the gate's panel pops out
    const furn = boards && ray.intersectObjects([boards.vault, boards.gate].filter(Boolean), true)[0];
    if (furn && (!hit || furn.distance < hit.distance)) {
      let o = furn.object; while (o && o !== boards.vault && o !== boards.gate) o = o.parent;
      if (o === boards.vault) boards.toggleVault(); else { zoomedBoard = 'gate'; controls.enabled = false; }
      return;
    }
    if (!hit) return;
    const under = (x) => { for (let o = hit.object; o; o = o.parent) if (o === x) return true; return false; };
    const r = [...robots.values()].find((x) => under(x.root) || under(x.holo.mesh)); if (!r) return;
    if (!r.session) { greet(r); onSelect(null, r.tag); return; } // off duty: its role panel (app.js openRobot)
    if (under(r.holo.mesh)) { zoomMonitor(r); return; }
    greet(r); onSelect(r.session.parent || r.session.id, r.tag);
  });
  // owner: "monitor tiap agen jika di klik itu bisa memperbesar" / "langsung memperbesar gitu layarnya": the clicked
  // glass comes forward to fill the screen in full detail (cluster.js) over a frosted scrim, the view stays put and
  // can't orbit meanwhile; a click anywhere or Esc sends it back to its robot
  let zoomed = null, zoomedBoard = null; // owner: "papan jika di klik juga membesar seperti layar monitor"
  const scrim = new THREE.Mesh(new THREE.PlaneGeometry(12, 6), new THREE.MeshBasicMaterial({ color: '#eef1f6', transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }));
  scrim.position.z = -1.7; scrim.renderOrder = 10; scrim.visible = false; scrim.frustumCulled = false; scrim.userData.noShadow = true;
  camera.add(scrim); scene.add(camera);
  function zoomMonitor(r) { zoomed = r; controls.enabled = false; }
  function unzoom() { zoomed = zoomedBoard = null; controls.enabled = true; }
  const onKey = (e) => { if (e.key === 'Escape') unzoom(); };
  addEventListener('keydown', onKey);

  // ---------- sizing, perf guard, context loss ----------
  // inset = px covered by floating panels on the right: render as if the canvas were that much wider, so the
  // composition centres in the visible part (picking uses the same projection)
  let inset = 0, free = 1.6;
  function resize() {
    const w = container.clientWidth, h = container.clientHeight; if (!w || !h) return;
    free = Math.max(0.5, (w - inset) / h); // the part not under the right panels
    renderer.setSize(w, h);
    mirror?.getRenderTarget().setSize(Math.round(w * renderer.getPixelRatio() * 0.75), Math.round(h * renderer.getPixelRatio() * 0.75));
    camera.aspect = (w + inset) / h;
    if (inset) camera.setViewOffset(w + inset, h, inset, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    if (atHome && content) goHome();
  }
  const ro = new ResizeObserver(resize); ro.observe(container); resize();
  let frames = 0, lowStreak = 0, dead = false, warmup = 5; // first ~10 s: shader compile + uploading the model
  const fpsTimer = setInterval(() => {
    // an unfocused or covered window gets throttled rAF: that is the browser, not a slow GPU — don't judge then
    if (document.hidden || !document.hasFocus() || container.offsetParent === null) { frames = 0; lowStreak = 0; return; }
    if (warmup > 0) { warmup--; frames = 0; return; }
    const fps = frames / 2; frames = 0;
    if (fps === 0) return; // rAF paused (background/occluded pane), not a slow GPU
    if (fps < 30) {
      lowStreak++;
      if (lowStreak === 3 && quality_ === 'high') { quality_ = 'low'; applyQuality(); onQuality?.('low'); onMessage?.(i18n.t('FPS {0} — beralih ke kualitas rendah (tanpa bayangan).', fps.toFixed(0))); }
      else if (lowStreak >= 8) fail(i18n.tr('performa tidak stabil'));
    } else lowStreak = 0;
  }, 2000);
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail(i18n.tr('WebGL context hilang')); });
  function fail(why) { if (dead) return; dead = true; dispose(); onFail(why); }
  function dispose() { removeEventListener('keydown', onKey); renderer.setAnimationLoop(null); clearInterval(fpsTimer); ro.disconnect(); renderer.dispose(); container.replaceChildren(); }
  renderer.setAnimationLoop(animate);

  // ---------- camera ----------
  let tween = null;
  function flyTo(pos, target) {
    const p0 = camera.position.clone(), t0 = controls.target.clone(), start = performance.now();
    cancelAnimationFrame(tween);
    const step = () => {
      const k = anim ? Math.min(1, (performance.now() - start) / 600) : 1, e = 1 - (1 - k) ** 3;
      camera.position.lerpVectors(p0, pos, e); controls.target.lerpVectors(t0, target, e);
      if (k < 1) tween = requestAnimationFrame(step);
    };
    step();
  }
  const robotOf = (id) => id && id === active?.id ? robots.get(CEO) : [...robots.values()].find((r) => r.session?.id === id);
  function frameGlass(r) { // SAMS's desk camera rig scaled to our glass (samsai: target 0.109 beyond the desk origin at
    // eye height, camera 1.468 from it and 0.22 up, fov 26 - ours is 30): in front of the glass from its left, so the
    // agent's face shows beside the agent update, over the head of an agent whose back is to us
    const s = SAMS_SCALE * Math.tan(THREE.MathUtils.degToRad(13)) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), b = r.glassYaw - 1.0;
    const at = r.view.clone().addScaledVector(new THREE.Vector3(Math.sin(r.glassYaw), 0, Math.cos(r.glassYaw)), 0.109 * SAMS_SCALE);
    flyTo(at.clone().add(new THREE.Vector3(Math.sin(b) * 1.468 * s, (r.turned ? 0.5 : 0.22) * SAMS_SCALE, Math.cos(b) * 1.468 * s)), at);
  }

  // fly to a robot's glass from the home side (Agents page / CEO card "Lihat di 3D"). want: a robot tag, or an agent
  // { aid } (null = the main agent) when the caller knows no robot - the Agents page lists the session's agents before
  // the office has paired them with robots. Asked before the robot is there or has that agent (the office still loading,
  // the feed not in yet), it waits up to 10 s and is tried again on every assignment (owner, 2026-10-18: "Lihat di 3D"
  // did nothing for a sub-agent)
  function focusAgent(want) {
    const r = typeof want === 'string' ? robots.get(want) : want?.aid ? [...robots.values()].find((x) => x.session?.aid === want.aid) : robots.get(CEO);
    if (!r?.anchor || (typeof want !== 'string' && !r.session)) { wantFocus = { want, until: performance.now() + 10e3 }; return; }
    wantFocus = null; atHome = false;
    if (!WORKING.has(r.session?.status)) { // no glass up (idle, walking about): frame the robot itself, from the home side
      const c = r.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.62, 0)), d = new THREE.Vector3().subVectors(HOME.pos, c).setY(0).normalize();
      flyTo(c.clone().addScaledVector(d, 1.9).add(new THREE.Vector3(0, 0.45, 0)), c); return;
    }
    frameGlass(r);
  }

  return {
    update,
    feed(map) { feedMap = map; assign(); },
    setSession(id) { pinned = id || null; assign(); }, // toolbar: which session's team the office shows ('' = the latest)
    select(id) { selectedId = id; },
    team() { return lastTeam; },
    pop(key) { if (key === 'vault') { boards?.setVault(true); return; } zoomedBoard = key; controls.enabled = false; }, // rail / explorer
    focusAgent, // the shown session's agents (CEO + sub-agents with their robots) for the dock
    agentOf(id, tag) { // the robot of a click (tag) or of a session's main agent; sub = the sub-agent's name
      const r = tag ? robots.get(tag) : robotOf(id); if (!r?.session) return null;
      return { name: LOOK[r.tag][0], color: LOOK[r.tag][1], role: roleOf(r.tag)?.role || '', sub: r.session.aid ? r.session.title : null };
    },
    focus(id) { // fly in front of the robot's glass (cluster.js): the SAMS monitor readable up close
      const r = robotOf(id); if (!r?.anchor) return; atHome = false; frameGlass(r);
    },
    reset() { unzoom(); fitHome(); atHome = true; flyTo(HOME.pos.clone(), HOME.target.clone()); },
    setAnimations(v) { anim = v; },
    setTeam,
    setQuality(q) { quality_ = q; applyQuality(); },
    setFinish(kind, v) { if (kind === 'robot') METAL.value = v === 'metal' ? 1 : 0; else { floorFinish = v; applyFloor(); } },
    setInset(px) { inset = Math.max(0, px | 0); resize(); },
    dispose,
  };
}

// rounded rectangle centred on the origin (XY; laid flat by the caller)
function rrect(w, d, r) {
  const s = new THREE.Shape(), x = w / 2, y = d / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0);
  s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2);
  s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}

// SAMS soft contact shadow: an SDF rounded box (f x t, corner e, softness r) baked into an alpha map
function softShadow(f, t, e, r, a = 128) {
  const cv = Object.assign(document.createElement('canvas'), { width: a, height: a }), x = cv.getContext('2d'), img = x.createImageData(a, a);
  const o = Math.max(f, t), c = (f / o / 2) * (1 - r), b = (t / o / 2) * (1 - r), l = Math.min(c, b) * e;
  for (let u = 0; u < a; u++) for (let g = 0; g < a; g++) {
    const k = Math.abs((g + 0.5) / a - 0.5) - c + l, A = Math.abs((u + 0.5) / a - 0.5) - b + l;
    const h = Math.hypot(Math.max(k, 0), Math.max(A, 0)) + Math.min(Math.max(k, A), 0) - l;
    const p = Math.min(1, Math.max(0, (h + 0.02) / (r * 0.5))), v = Math.round((1 - p * p * (3 - 2 * p)) ** 1.6 * 255);
    img.data.set([v, v, v, 255], (u * a + g) * 4);
  }
  x.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.NoColorSpace;
  return tex;
}
const shadowMat = (map, opacity) => new THREE.MeshBasicMaterial({ alphaMap: map, color: 0x1b2230, transparent: true, opacity, depthWrite: false, toneMapped: false,
  side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
let bodyShadow = null;

// samsai.co island strip: 3.4 cm core, gaussian + exponential glow, ±0.34 m across the centre line
const STRIP = {
  vertexShader: `varying float vAcross; void main() { vAcross = uv.x * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform vec3 uCore, uGlow; varying float vAcross;
    void main() {
      float x = abs(vAcross) * 0.34, core = 1.0 - smoothstep(0.017, 0.034, x);
      float glow = exp(-x * x / (0.075 * 0.075)) * 0.62 + exp(-x / (0.075 * 2.4)) * 0.16;
      gl_FragColor = vec4(mix(uGlow, uCore, core), clamp(max(core, glow), 0.0, 1.0));
    }`,
  transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
};

// environment for reflections: a dim box lit by emissive softboxes (SAMS's own setup, not RoomEnvironment)
function softboxes() {
  const env = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), new THREE.MeshBasicMaterial({ color: '#474c55', side: THREE.BackSide }));
  box.position.y = 5; env.add(box); // y -2..12: the big top softbox (y 11) sits inside it, as on samsai.co
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ color: '#b9bdc4' }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.9; env.add(floor);
  for (const [w, h, color, k, pos, at] of [[12, 7, '#ffffff', 5.2, [-1, 11, 3], [0, 0, 0]], [4, 11, '#fff4e8', 4.2, [-11, 5, 7], [0, 2, 0]], [3, 10, '#eef4ff', 2.6, [12, 4, -1], [0, 2, 0]],
    [22, 2.2, '#ffffff', 3, [0, 3, -13], [0, 2, 0]], [14, 2.6, '#ffffff', 1.6, [0, 2.2, 14], [0, 1, 0]]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    p.position.set(...pos); p.lookAt(...at); env.add(p);
  }
  return env;
}

// blurred mirror, stronger at grazing angles: alpha = strength · (0.45 + 0.55 · (1 − view.y)²) · coverage (SAMS shader).
// SAMS uses 0.17 for its low hero camera, where its reflections fill the frame. From our high camera they are small,
// so at 0.17-0.3 the owner only saw the gloss when zoomed in: 0.55, a tighter blur (1.5 px) and a 75 % target keep the
// agents, desks and boards visibly mirrored at the normal zoom
const MIRROR = {
  name: 'IslandMirror',
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uStrength: { value: 0.55 } },
  vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
    void main() { vUv = textureMatrix * vec4(position, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uStrength; varying vec4 vUv; varying vec3 vW;
    void main() {
      vec2 uv = vUv.xy / vUv.w, px = 1.5 / vec2(textureSize(tDiffuse, 0));
      vec4 c = texture2D(tDiffuse, uv) * 0.2;
      for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; c += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * px * (i % 2 == 0 ? 1.0 : 2.0)) * 0.1; }
      float g = 1.0 - normalize(cameraPosition - vW).y;
      gl_FragColor = vec4(c.rgb / max(c.a, 1e-3), c.a * uStrength * (0.45 + 0.55 * g * g));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

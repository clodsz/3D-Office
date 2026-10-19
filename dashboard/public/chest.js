// The chest logo as a screen, like the visor (owner, 2026-10-19: "logo di dada disemua agan itu sistemnya seperti
// visor, jadi logonya itu berupa layar" ... "bisa berkedip ga itu?"). GEO_Chest_<tag> (Blender sams_chest) carries the
// robot's own logo as its emissive picture; here it is black glass like the visor, lit by the agent's state - bright
// at work, softer when idle, dim but readable off duty, a slow pulse while it waits on you - and it goes dark with every
// blink of the visor's eyes (face.js eyesClosed, same seed)
import * as THREE from 'three';
import { STATUS } from './status.js';
import { eyesClosed } from './face.js';

// off duty stays readable (the logo is the robot's identity), only dimmer than idle
const LEVEL = { active: 1.6, researching: 1.6, success: 1.4, idle: 0.8, error: 0.55, offline: 0.45 };

export function createChest(mesh, seed = 0) {
  const pic = mesh.material.emissiveMap || mesh.material.map || null;
  mesh.material = new THREE.MeshStandardMaterial({ color: 0x020304, roughness: 0.12, metalness: 0, emissive: 0xffffff, emissiveMap: pic, emissiveIntensity: LEVEL.idle });
  mesh.castShadow = false;
  let k = LEVEL.idle;
  // state: faceState() of the robot; status: its session's status (permission / input = waiting on you)
  function update(state, status, t, dt = 1 / 60) {
    const target = STATUS[status]?.action ? 1.05 + 0.55 * Math.sin(t * 2.6) : LEVEL[state] ?? LEVEL.idle;
    k += (target - k) * Math.min(1, dt * 6);
    mesh.material.emissiveIntensity = eyesClosed(state, t, seed) ? k * 0.08 : k;
  }
  return { update };
}

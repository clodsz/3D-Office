// Walking for the 3D office agents (owner, 2026-10-17: "agen juga jika bertabrakan bisa tembus"): a 0.15 m grid over the
// island with the furniture blocked (boxes grown by the agent's radius) and the edge kept clear, A* across it with the
// other agents as discs, then string-pulled into a few straight runs. Pure: office3d.js passes boxes and discs in.
const STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

export function createNav({ x0, x1, z0, z1, boxes, cell = 0.15, pad = 0.3 }) {
  const W = Math.ceil((x1 - x0) / cell), H = Math.ceil((z1 - z0) / cell), wall = new Uint8Array(W * H);
  const cx = (k) => x0 + ((k % W) + 0.5) * cell, cz = (k) => z0 + (((k / W) | 0) + 0.5) * cell;
  for (let k = 0; k < W * H; k++) {
    const x = cx(k), z = cz(k);
    wall[k] = x < x0 + pad || x > x1 - pad || z < z0 + pad || z > z1 - pad ||
      boxes.some(([a, b, c, d]) => x > a - pad && x < c + pad && z > b - pad && z < d + pad) ? 1 : 0;
  }
  const at = (x, z) => Math.min(H - 1, Math.max(0, Math.floor((z - z0) / cell))) * W + Math.min(W - 1, Math.max(0, Math.floor((x - x0) / cell)));
  function grid(discs) { // furniture + the other agents (disc r = both radii)
    const g = wall.slice();
    for (const { x, z, r } of discs) {
      const i0 = Math.max(0, Math.floor((x - r - x0) / cell)), i1 = Math.min(W - 1, Math.floor((x + r - x0) / cell));
      const j0 = Math.max(0, Math.floor((z - r - z0) / cell)), j1 = Math.min(H - 1, Math.floor((z + r - z0) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * W + i; if ((cx(k) - x) ** 2 + (cz(k) - z) ** 2 < r * r) g[k] = 1; }
    }
    return g;
  }
  const nearest = (g, x, z) => { // the free cell closest to a spot that sits in the padding (a desk, the vault's front)
    const k0 = at(x, z); if (!g[k0]) return k0;
    let best = -1, bd = Infinity;
    for (let k = 0; k < g.length; k++) if (!g[k]) { const d = (cx(k) - x) ** 2 + (cz(k) - z) ** 2; if (d < bd) { bd = d; best = k; } }
    return bd < 0.7 ** 2 ? best : -1;
  };
  const clear = (g, ax, az, bx, bz) => { // straight walk without touching a blocked cell
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (cell / 3));
    for (let s = 1; s < n; s++) if (g[at(ax + (bx - ax) * s / n, az + (bz - az) * s / n)]) return false;
    return true;
  };

  // from / to: {x, z}; discs: [{x, z, r}]. Returns [{x, z}, ...] ending exactly at `to`, or null when walled in.
  function plan(from, to, discs = []) {
    const g = grid(discs), s = nearest(g, from.x, from.z), e = nearest(g, to.x, to.z);
    if (s < 0 || e < 0) return null;
    const cost = new Float32Array(g.length).fill(Infinity), came = new Int32Array(g.length).fill(-1), done = new Uint8Array(g.length);
    const hx = cx(e), hz = cz(e), h = (k) => { const dx = Math.abs(cx(k) - hx) / cell, dz = Math.abs(cz(k) - hz) / cell; return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz); };
    const open = [[h(s), s]]; cost[s] = 0;
    while (open.length) {
      const k = pop(open); if (k === e) break; if (done[k]) continue; done[k] = 1;
      const i = k % W, j = (k / W) | 0;
      for (const [di, dj, c] of STEPS) {
        const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const n = nj * W + ni;
        if (done[n] || g[n] || (di && dj && (g[j * W + ni] || g[nj * W + i]))) continue; // no cutting corners
        if (cost[k] + c < cost[n]) { cost[n] = cost[k] + c; came[n] = k; push(open, [cost[n] + h(n), n]); }
      }
    }
    if (s !== e && came[e] < 0) return null;
    const cells = [e]; while (cells[0] !== s) cells.unshift(came[cells[0]]);
    // string-pull: from each corner go to the farthest cell still in straight sight
    const out = []; let ax = from.x, az = from.z, i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !clear(g, ax, az, cx(cells[j]), cz(cells[j]))) j--;
      ax = cx(cells[j]); az = cz(cells[j]); out.push({ x: ax, z: az }); i = j;
    }
    out.push({ x: to.x, z: to.z });
    return out;
  }
  return { plan, free: (x, z, discs = []) => !grid(discs)[at(x, z)] };
}

function push(a, v) { a.push(v); let i = a.length - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
function pop(a) {
  const top = a[0], last = a.pop();
  if (a.length) {
    a[0] = last;
    for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; }
  }
  return top[1];
}

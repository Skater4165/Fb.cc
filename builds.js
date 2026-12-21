// X and Z steps in clockwise order, starting at north.
export const DX = [0, 1, 0, -1],
  DZ = [-1, 0, 1, 0];
export const snap = (x) => Math.round(x / 4) * 4 || 0;
export const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
export const facing = (yaw) => ((Math.round(-yaw / (Math.PI / 2)) % 4) + 4) % 4;
export const reach = 8;
export const cell = (u, v) => +(u >= 0.5) + 2 * +(v >= 0.5);
export const tileCenter = (i) => [
  ((i % 2) + 0.5) / 2,
  (Math.floor(i / 2) + 0.5) / 2,
];
const direction = (a, b) => ({ "-2": 0, 1: 1, 2: 2, "-1": 3 })[b - a];

export function rampHeight(b, u, v, tile = cell(u, v)) {
  const rise = [1 - v, u, v, 1 - u];
  if (!b.path) return 3 * rise[b.dir];
  // Two half flights share a level landing. The tile is explicit when
  // generating vertices because adjacent flights can have a vertical step.
  const route = b.path;
  if (tile === route[0]) return 3 * rise[b.dir];
  if (tile === route.at(-1)) return 3 * rise[direction(route.at(-2), tile)];
  return 1.5;
}

export function reverseRamp(b) {
  const path = b.path?.slice().reverse();
  return {
    path,
    dir: path ? direction(path[0], path[1]) : (b.dir + 2) % 4,
    mask: b.mask,
  };
}
export function rotateRamp(b) {
  const rotate = [1, 3, 0, 2];
  const path = b.path?.map((i) => rotate[i]);
  const mask = rotate.reduce(
    (result, j, i) => result | (((b.mask >> i) & 1) << j),
    0,
  );
  return { dir: (b.dir + 1) % 4, path, mask };
}

// Start on a center rail to choose a full-width flight. Dragging through
// quadrants traces a narrow stair. Backtracking shortens the stroke.
export function rampStroke(stroke, u, v, dir) {
  const tile = cell(u, v);
  if (!stroke.tiles) {
    stroke.tiles = [tile];
    stroke.start = [u, v];
  }
  const [x, y] = stroke.start,
    tiles = stroke.tiles;
  const du = u - x,
    dv = v - y;
  if (Math.max(Math.abs(du), Math.abs(dv)) > 0.1 && !stroke.mode) {
    const central =
      Math.abs((Math.abs(du) > Math.abs(dv) ? y : x) - 0.5) < 0.16;
    stroke.mode = central ? "full" : "narrow";
  }
  if (stroke.mode === "full") {
    const heading =
      Math.abs(du) > Math.abs(dv) ? (du > 0 ? 1 : 3) : dv > 0 ? 2 : 0;
    return { dir: heading, mask: 0, path: undefined };
  }
  const last = tiles.at(-1);
  if (tile !== last && (tile ^ last) !== 3) {
    if (tiles.includes(tile)) tiles.length = tiles.indexOf(tile) + 1;
    else tiles.push(tile);
  }
  if (tiles.length === 1) {
    const lane = dir % 2 ? (tile < 2 ? 3 : 12) : tile % 2 ? 10 : 5;
    return { dir, mask: 15 ^ lane, path: undefined };
  }
  return {
    dir: direction(tiles[0], tiles[1]),
    mask: tiles.reduce((m, i) => m & ~(1 << i), 15),
    path: tiles.length > 2 ? tiles.slice() : undefined,
  };
}

export function targetPiece(p, yaw, pitch, tool, rotation) {
  const dx = -Math.sin(yaw),
    dz = -Math.cos(yaw),
    dir = (facing(yaw) + rotation) % 4;
  let x = snap(p.x),
    z = snap(p.z),
    axis = 0;
  const tier = Math.round(p.y / 3) * 3;
  let y = tier;
  // Looking level extends reach. Steep angles keep the target close to
  // the player so that looking down catches falls and looking up boxes in.
  const level = clamp((0.21 - Math.abs(pitch)) / 0.16, 0, 1);
  if (tool === 0) {
    // Traverse the grid in aim order so diagonal flicks pick the correct edge.
    let tx = dx ? (x + Math.sign(dx) * 2 - p.x) / dx : Infinity;
    let tz = dz ? (z + Math.sign(dz) * 2 - p.z) / dz : Infinity;
    const first = Math.min(tx, tz);
    const limit = Math.min(reach, first + level * 4.15);
    if (tx < tz && Math.min(tx + 4 / Math.abs(dx), tz) <= limit) {
      x += 4 * Math.sign(dx);
      tx += 4 / Math.abs(dx);
    } else if (tz <= tx && Math.min(tz + 4 / Math.abs(dz), tx) <= limit) {
      z += 4 * Math.sign(dz);
      tz += 4 / Math.abs(dz);
    }
    axis = +(tx < tz);
    if (axis) x += 2 * Math.sign(dx);
    else z += 2 * Math.sign(dz);
    if (pitch < -0.86) y -= 3;
  } else {
    let distance = clamp(
      4.1 - 4.6 * Math.max(0, -pitch - 0.22) + 2.45 * level,
      0,
      6.55,
    );
    if (pitch > 0.35) distance = clamp(4.6 - 4 * (pitch - 0.35), 0, 4.6);
    if (tool === 2) {
      // Successive ramps need to meet at their edges regardless of when
      // the player crosses the midpoint on the previous slope.
      distance = pitch < -0.65 ? 0 : 3.6;
    }
    x = snap(p.x + dx * distance);
    z = snap(p.z + dz * distance);
    // Measure reach at the snapped center, including off-axis placements.
    if (Math.hypot(x - p.x, z - p.z) > reach) {
      x = snap(p.x + dx * 4.9);
      z = snap(p.z + dz * 4.9);
    }
    if (tool === 2 && rotation === 0) {
      const ahead = (x - p.x) * DX[dir] + (z - p.z) * DZ[dir];
      // At the midpoint of a floor, the edge of the next ramp is exactly
      // half a level ahead. Keep it on the floor until we begin ascending.
      if (ahead > 2.01 && p.y - tier > 0.2) y = tier + 3;
      if (ahead < 1.99 && p.y - tier < -0.2) y = tier - 3;
    }
  }
  if (pitch > 0.39 && tool !== 2) y += 3;
  return { t: tool, x, y: Math.max(0, y), z, axis, dir };
}

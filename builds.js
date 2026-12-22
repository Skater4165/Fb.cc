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

export const bit = (u, v, n) =>
  1 <<
  (clamp(Math.floor(u * n), 0, n - 1) + n * clamp(Math.floor(v * n), 0, n - 1));
// Each corner belongs to one quadrant. The high corner and its opposite
// define the fold for one- and three-corner edits. Two opposite high
// corners make two wings meeting along the low diagonal.
export function coneHeight(mask = 0, u, v) {
  switch (mask) {
    case 0:
      return 3 * Math.min(u, v, 1 - u, 1 - v);
    case 1:
      return 3 * (1 - Math.max(u, v));
    case 2:
      return 3 * Math.min(u, 1 - v);
    case 4:
      return 3 * Math.min(1 - u, v);
    case 8:
      return 3 * Math.min(u, v);
    case 3:
      return 3 * (1 - v);
    case 5:
      return 3 * (1 - u);
    case 10:
      return 3 * u;
    case 12:
      return 3 * v;
    case 6:
      return 3 * Math.abs(u - v);
    case 9:
      return 3 * Math.abs(1 - u - v);
    case 7:
    case 11:
    case 13:
    case 14:
      return 3 - coneHeight(15 ^ mask, u, v);
    default:
      throw new RangeError("A cone must have at least one low corner");
  }
}
export function height(b, u, v, tile) {
  if (b.t === 1) return 0;
  if (b.t === 2) return rampHeight(b, u, v, tile);
  return coneHeight(b.mask, u, v);
}
// Three- and six-tile corner selections produce a single slanted edge.
// The same plane clips the triangles and the player's collision samples.
export function cornerPlane(b) {
  if (b.t !== 0) return;
  return cornerCuts.get(b.mask);
}
const cornerCuts = new Map();
for (const sx of [1, -1])
  for (const sy of [1, -1])
    for (const length of [2, 3]) {
      let bits = 0;
      for (let y = 0; y < length; y++)
        for (let x = 0; x < length - y; x++) {
          bits |= 1 << ((sx === 1 ? x : 2 - x) + 3 * (sy === 1 ? y : 2 - y));
        }
      cornerCuts.set(
        bits,
        (u, v) => (sx === 1 ? u : 1 - u) + (sy === 1 ? v : 1 - v) - length / 3,
      );
    }
export function hole(b, u, v) {
  const plane = cornerPlane(b);
  if (plane) return plane(u, v) < 0;
  return b.t < 3 && b.mask & bit(u, v, b.t ? 2 : 3);
}
export function uv(b, q) {
  return [
    (!b.t && b.axis ? q.z - b.z : q.x - b.x) / 4 + 0.5,
    b.t ? (q.z - b.z) / 4 + 0.5 : (q.y - b.y) / 3,
  ];
}

// Wall bits run left to right, starting at the bottom. Restrict final
// edits to known templates, while allowing any intermediate drag shape.
const wallEdits = new Set([
  0,
  8,
  16,
  32,
  40, // window, double window
  9,
  18,
  36,
  41,
  44, // door, outer door with opposite window
  27,
  54, // left and right arch
  448,
  504, // low walls
  ...cornerCuts.keys(), // three- and six-panel diagonal cuts
]);
export function validEdit(type, mask, ramp) {
  if (!Number.isInteger(mask) || mask < 0) return false;
  if (type === 0) return wallEdits.has(mask);
  if (mask >= 15) return false;
  if (type === 1) return mask !== 6 && mask !== 9;
  if (type === 3) return true;
  if (
    type !== 2 ||
    !ramp ||
    ramp.mask !== mask ||
    !Number.isInteger(ramp.dir) ||
    ramp.dir < 0 ||
    ramp.dir > 3
  )
    return false;
  const { dir, path } = ramp;
  if (!path)
    return (
      mask === 0 ||
      (dir % 2 ? mask === 3 || mask === 12 : mask === 5 || mask === 10)
    );
  if (!Array.isArray(path) || (path.length !== 3 && path.length !== 4))
    return false;
  let remaining = 15;
  for (let i = 0; i < path.length; i++) {
    const tile = path[i];
    if (
      !Number.isInteger(tile) ||
      tile < 0 ||
      tile > 3 ||
      !(remaining & (1 << tile))
    )
      return false;
    if (i && (tile ^ path[i - 1]) === 3) return false;
    remaining ^= 1 << tile;
  }
  return remaining === mask && dir === direction(path[0], path[1]);
}

export function pointAt(b, u, v, tile) {
  if (b.t === 0)
    return [
      b.x + (b.axis ? 0 : u - 0.5) * 4,
      b.y + 3 * v,
      b.z + (b.axis ? u - 0.5 : 0) * 4,
    ];
  return [b.x + 4 * u - 2, b.y + height(b, u, v, tile), b.z + 4 * v - 2];
}

// The support graph, the visible mesh and the editable footprint all
// consume this subdivision. An editing overlay never replaces solid faces.
export function* panels(b, intact = false) {
  const n = b.t ? 2 : 3;
  const plane = !intact && cornerPlane(b);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = i / n,
        v = j / n,
        s = 1 / n;
      if (!intact && !plane && hole(b, u + s / 2, v + s / 2)) continue;
      const corners = [
        [u, v],
        [u + s, v],
        [u + s, v + s],
        [u, v + s],
      ];
      const boundary = [0, 1, 2, 3].filter(
        (k) => !plane || plane(...corners[k]) >= -1e-6,
      );
      if (boundary.length < 3) continue;
      const points = corners.map(([x, y]) => pointAt(b, x, y, i + j * n));
      const diagonal = b.t === 3 && i !== j ? 1 : 0;
      const indices =
        boundary.length === 3
          ? boundary
          : diagonal
            ? [0, 1, 3, 1, 2, 3]
            : [0, 1, 2, 0, 2, 3];
      yield { corners, points, boundary, indices, diagonal };
    }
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
  // A click on the center strip should keep a full flight. Avoid flashing
  // a half stair while the first few pixels of a drag decide its direction.
  if (!stroke.mode && Math.abs((dir % 2 ? y : x) - 0.5) < 0.16)
    return { dir, mask: 0, path: undefined };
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

// Exit direction for a straight stair, turned stair or sloped roof.
const roofDirection = { 3: 0, 10: 1, 12: 2, 5: 3 };
export function uphill(support) {
  if (support?.t === 3) return roofDirection[support.mask];
  if (support?.t !== 2) return;
  return support.path
    ? direction(support.path.at(-2), support.path.at(-1))
    : support.dir;
}

// The bottom of the torso is the contact limit for a phased surface.
// Use the same threshold for aiming a catch floor and resolving the body.
export const liftLimit = (body) => body * 0.52;

export function targetPiece(
  p,
  yaw,
  pitch,
  tool,
  rotation,
  support,
  falling = false,
  { shoulder = 0.57, eye = 1.5, body = 1.68 * 0.84, get } = {},
) {
  const dx = -Math.sin(yaw),
    dz = -Math.cos(yaw);
  const dir = (facing(yaw) + rotation) % 4;
  const cx = snap(p.x),
    cz = snap(p.z);
  // Project the crosshair from the shoulder, keeping the first wall
  // boundary in the player's own cell even when leaning around a corner.
  const ox = clamp(p.x - dz * shoulder, cx - 1.999, cx + 1.999);
  const oz = clamp(p.z + dx * shoulder, cz - 1.999, cz + 1.999);
  const tier = Math.round(p.y / 3) * 3;
  const up = uphill(support);
  const steep = pitch < -0.72;
  const high = pitch > 0.39;
  const tangent = Math.tan(pitch);
  const level = clamp((0.21 - Math.abs(pitch)) / 0.16, 0, 1);
  const floorY =
    falling && steep && tool === 1
      ? Math.floor((p.y + liftLimit(body)) / 3) * 3
      : tier;
  let y = Math.max(0, floorY + (high && tool !== 2 ? 3 : 0));
  // Aim through the floor or ceiling plane. Limit shallow angles to
  // two cells. A steep downward flick catches the tile under the feet.
  const plane = (y - p.y - eye) / tangent;
  let distance = Math.min(4.85 + 1.7 * level, plane > 0 ? plane : Infinity);
  if (tool === 2) {
    distance = 3.6 * clamp((pitch + 0.75) / 0.27, 0, 1);
  }
  const local = steep && (falling || pitch < -0.9) && tool !== 0;
  let x = cx,
    z = cz;
  const stepX = Math.sign(dx) * 4,
    stepZ = Math.sign(dz) * 4;
  let tx = dx ? (cx + stepX / 2 - ox) / dx : Infinity;
  let tz = dz ? (cz + stepZ / 2 - oz) / dz : Infinity;
  const first = Math.min(tx, tz);
  // Walk boundaries in ray order. A solid wall stops a placement ray,
  // but an open tile in that same wall allows the build on the other side.
  for (let i = 0; i < 5 && !local; i++) {
    const crossX = tx < tz;
    const d = Math.min(tx, tz);
    if (tool !== 0 && d > distance) break;
    const wx = x + (crossX ? stepX / 2 : 0),
      wz = z + (crossX ? 0 : stepZ / 2);
    const hitY = p.y + eye + d * tangent;
    const wall = {
      t: 0,
      x: wx,
      y: Math.max(0, Math.floor(hitY / 3) * 3),
      z: wz,
      axis: +crossX,
      dir,
    };
    const item = get?.(wall);
    const solid =
      item &&
      !item.phased &&
      hitY >= 0 &&
      !hole(item, ...uv(item, { x: ox + dx * d, y: hitY, z: oz + dz * d }));
    if (tool === 0) {
      const next = crossX
        ? Math.min(tx + 4 / Math.abs(dx), tz)
        : Math.min(tz + 4 / Math.abs(dz), tx);
      if (solid || i >= 1 || next > Math.min(reach, first + level * 4.15)) {
        // A steep look still targets the boundary at the player's feet.
        wall.y = Math.max(0, tier + (high ? 3 : pitch < -0.86 ? -3 : 0));
        return wall;
      }
    }
    if (solid) break;
    const nx = x + (crossX ? stepX : 0),
      nz = z + (crossX ? 0 : stepZ);
    if (Math.hypot(nx - p.x, nz - p.z) > reach) break;
    // When extending a raised floor, fill the missing span before placing
    // a second tile at long range. Holding build then continues outward.
    if (
      get &&
      tool === 1 &&
      !high &&
      support?.t === 1 &&
      support.y === y &&
      (Math.abs(nx - cx) >= 8 || Math.abs(nz - cz) >= 8) &&
      !get({ t: 1, x, y, z }) &&
      !get({ t: 2, x, y, z })
    )
      break;
    x = nx;
    z = nz;
    if (crossX) tx += 4 / Math.abs(dx);
    else tz += 4 / Math.abs(dz);
  }
  if (up !== undefined && !(steep && falling && tool === 1)) {
    const exit = (x - support.x) * DX[up] + (z - support.z) * DZ[up];
    if (exit >= 4) y = support.y + 3;
    else if (exit <= -4 || (x === support.x && z === support.z))
      y = support.y + (high && tool !== 2 ? 3 : 0);
  }
  return { t: tool, x, y, z, axis: 0, dir };
}

import { clamp, cornerPlane, height, hole, liftLimit, uv } from "./builds.js";

const radius = 0.22;
const stepUp = 0.23;
const skin = 0.002;

// Distance along the wall to the nearest solid interval spanned by the body.
// A diagonal has one interval, with its widest extent at the head or feet.
function wallOffset(b, p, body) {
  const low = Math.max(0, p.y - b.y + skin);
  const high = Math.min(3, p.y + body - b.y - skin);
  if (low >= high) return Infinity;
  const along = b.axis ? p.z - b.z : p.x - b.x;
  const plane = cornerPlane(b);
  if (plane) {
    const left = Math.max(plane(0, low / 3), plane(0, high / 3));
    const right = Math.max(plane(1, low / 3), plane(1, high / 3));
    if (Math.max(left, right) < 0) return Infinity;
    return (
      along -
      clamp(along, -2 + 4 * Math.max(0, -left), 2 - 4 * Math.max(0, -right))
    );
  }
  let best = Infinity;
  for (let col = 0; col < 3; col++) {
    for (let row = Math.floor(low); row < high; row++) {
      if (b.mask & (1 << (col + 3 * row))) continue;
      const start = (col * 4) / 3 - 2;
      const offset = along - clamp(along, start, start + 4 / 3);
      if (Math.abs(offset) < Math.abs(best)) best = offset;
      break;
    }
  }
  return best;
}
function wallContact(b, p, body) {
  const across = b.axis ? p.x - b.x : p.z - b.z;
  if (Math.abs(across) >= radius) return;
  const along = wallOffset(b, p, body);
  const distance = Math.hypot(across, along);
  if (distance >= radius - 1e-7) return;
  return { x: b.axis ? across : along, z: b.axis ? along : across, distance };
}

function surface(b, p) {
  const [u, v] = uv(b, p);
  if (u < 0 || v < 0 || u > 1 || v > 1 || hole(b, u, v)) return -Infinity;
  return b.y + height(b, u, v);
}

// Check the body as well as the center of the feet. A cone peak can sit
// above the head with both of its sides still crossing the shoulders.
function overlaps(b, p, body) {
  if (!b.t) return !!wallContact(b, p, body);
  const center = surface(b, p);
  // The feet are already above the contact point. A slope brushing the
  // ankles must still catch the player when they land.
  if (center !== -Infinity && center <= p.y + skin) return false;
  for (const [x, z] of probes) {
    const y = surface(b, { x: p.x + x, z: p.z + z });
    if (y > p.y + skin && y < p.y + body - skin) return true;
  }
  return false;
}
const probes = [
  [0, 0],
  [radius, 0],
  [-radius, 0],
  [0, radius],
  [0, -radius],
];

export function createMotion(p, pieces, standingHeight) {
  let body, crouched, posture, slideTime;
  let vx, vz, vy, grace, buffer, support, ground;
  function reset() {
    body = standingHeight;
    crouched = false;
    posture = slideTime = 0;
    vx = vz = vy = buffer = ground = 0;
    grace = 0.085;
    support = null;
    for (const b of pieces.values()) changed(b);
  }
  reset();
  // Only new geometry can begin phasing. Walking into an existing piece
  // never turns its collision off. Each overlapping build clears separately.
  function changed(b) {
    if (support === b) support = null;
    b.phased = overlaps(b, p, body);
  }
  function slide(walls) {
    // Resolve against a round footprint so the player can skim jambs and
    // wall ends. Preserve the tangential motion on diagonal approaches.
    for (let pass = 0; pass < 2; pass++) {
      let touched = false;
      for (const wall of walls) {
        // At a ramp crest the leading edge of the round body reaches
        // the wall below before the feet reach the next floor.
        if (p.y >= wall.y + 3 - stepUp) continue;
        const contact = wallContact(wall, p, body);
        if (!contact || !contact.distance) continue;
        const nx = contact.x / contact.distance;
        const nz = contact.z / contact.distance;
        p.x += nx * (radius - contact.distance);
        p.z += nz * (radius - contact.distance);
        const inward = Math.min(0, vx * nx + vz * nz);
        vx -= nx * inward;
        vz -= nz * inward;
        touched = true;
      }
      if (!touched) break;
    }
  }
  function step(dt, wish, automatic = false, duck = false) {
    const phased = [];
    const walls = [],
      surfaces = [];
    for (const b of pieces.values()) {
      if (b.phased) {
        if (overlaps(b, p, body)) {
          if (b.t) phased.push(b);
          continue;
        }
        b.phased = false;
      }
      if (
        Math.abs(b.x - p.x) > 2.6 ||
        Math.abs(b.z - p.z) > 2.6 ||
        b.y - p.y > standingHeight + liftLimit(standingHeight) + 0.25 ||
        p.y - b.y > 4.5
      )
        continue;
      (b.t ? surfaces : walls).push(b);
    }
    // Stay low if standing would intersect the underside of a ramp or the
    // lintel of a wall opening. Raising the camera follows the same check.
    const blocked =
      crouched &&
      !duck &&
      (walls.some((b) => wallContact(b, p, standingHeight)) ||
        surfaces.some((b) => {
          const h = surface(b, p) - p.y;
          return h >= body - skin && h < standingHeight - skin;
        }));
    const wasLow = crouched;
    crouched = duck || blocked;
    body = crouched ? 0.94 : standingHeight;
    // Lift only onto a real, intact surface under the player's center.
    // Check the swept head space, including overhanging wall edits.
    let landing,
      top = p.y;
    for (const b of phased) {
      const h = surface(b, p);
      if (h > top && h - p.y <= liftLimit(body)) {
        landing = b;
        top = h;
      }
    }
    if (
      landing &&
      !walls.some((b) => wallContact(b, p, body + top - p.y)) &&
      !surfaces.some((b) => {
        const h = surface(b, p);
        return h > p.y + skin && h < top + body - skin;
      })
    ) {
      landing.phased = false;
      surfaces.push(landing);
      p.y = ground = top;
      vy = 0;
    }
    const grounded = vy === 0 && Math.abs(p.y - ground) < skin;
    if (duck && !wasLow && grounded && Math.hypot(vx, vz) > 7) slideTime = 0.72;
    posture += (Number(crouched) - posture) * (1 - Math.exp(-dt * 23));
    if (!duck || !grounded || buffer > 0) slideTime = 0;
    else slideTime = Math.max(0, slideTime - dt);
    if (grounded) grace = 0.085;
    else grace = Math.max(0, grace - dt);
    if (buffer > 0 && grace > 0) {
      vy = automatic ? 7.6 : 8.9;
      grace = buffer = 0;
    }
    buffer = Math.max(0, buffer - dt);
    // The pilot already eases its movement inputs. Manual changes are
    // quick on the ground and preserve more momentum through a jump.
    const braking = !wish.x && !wish.z;
    const accel = grounded ? (braking ? 98 : 78) : braking ? 11 : 30;
    const speed = Math.hypot(wish.x, wish.z);
    const scale = crouched && speed > 3.1 ? 3.1 / speed : 1;
    const dx = wish.x * scale - vx,
      dz = wish.z * scale - vz;
    const delta = Math.hypot(dx, dz);
    const k =
      automatic || delta === 0
        ? 1
        : Math.min(1, ((slideTime > 0 ? 6.6 : accel) * dt) / delta);
    vx += dx * k;
    vz += dz * k;
    if (Math.hypot(vx, vz) < 3.2) slideTime = 0;

    // Reject just the blocked axis when entering a high step from the
    // side. A low slope is walkable provided the head fits above it.
    for (const axis of ["x", "z"]) {
      const old = p[axis];
      p[axis] += dt * (axis === "x" ? vx : vz);
      let foot = p.y,
        ceiling = Infinity;
      for (const b of surfaces) {
        const h = surface(b, p);
        if (h <= p.y + stepUp) foot = Math.max(foot, h);
        else ceiling = Math.min(ceiling, h);
      }
      if (foot + body > ceiling + skin) {
        p[axis] = old;
        if (axis === "x") vx = 0;
        else vz = 0;
      }
    }
    slide(walls);

    ground = Math.max(Math.abs(p.x), Math.abs(p.z)) <= 26 ? 0 : -100;
    support = null;
    let ceiling = Infinity;
    for (const b of surfaces) {
      const h = surface(b, p);
      if (h <= p.y + stepUp) {
        if (h >= ground) {
          ground = h;
          support = b;
        }
      } else if (h >= p.y + body - skin) ceiling = Math.min(ceiling, h);
    }
    vy -= 23 * dt;
    let next = p.y + vy * dt;
    // Jumping under a wall cut must not pop the body through its sill.
    if (next > p.y && walls.some((b) => wallContact(b, p, body + next - p.y))) {
      next = p.y;
      vy = 0;
    }
    if (next + body > ceiling) {
      next = ceiling - body;
      vy = Math.min(0, vy);
    }
    // Follow descending slopes, while allowing a real hole to drop away.
    const follow =
      grounded &&
      vy <= 0 &&
      p.y - ground <= Math.hypot(vx, vz) * dt * 1.1 + skin;
    if (next <= ground || follow) {
      next = ground;
      vy = 0;
    }
    p.y = next;
  }
  return {
    reset,
    changed,
    step,
    jump() {
      buffer = 0.115;
    },
    get ground() {
      return ground;
    },
    get bodyHeight() {
      return body;
    },
    get falling() {
      return vy < 0;
    },
    get crouch() {
      return posture;
    },
    get sliding() {
      return slideTime > 0;
    },
    get support() {
      return support && !support.phased && p.y - ground < 1.9 ? support : null;
    },
  };
}

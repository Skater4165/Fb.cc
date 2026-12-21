// Re-evaluate the next grid edge whenever the player enters a tile. The
// controller issues movement intent and build actions. Physics owns position.
export default function pilot({
  p,
  yaw,
  pitch,
  facing,
  DX,
  DZ,
  snap,
  get,
  height,
  uv,
  hole,
  place,
  edit,
}) {
  let heading = facing(yaw),
    current,
    next,
    entrance,
    actionDelay = 0,
    focus,
    gaze = 0;
  let vx = 0,
    vz = 0,
    speed = 5,
    clock = 0,
    stalled = 0,
    lateral = 0,
    climb = 0;
  const recent = [];
  const random = (low, high) => low + Math.random() * (high - low);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const at = (x, y, z, t, dir = heading) => ({
    x,
    y,
    z,
    t,
    dir,
    axis: +!!DX[dir],
  });
  const edge = (tile, dir) =>
    at(tile.x + 2 * DX[dir], tile.y, tile.z + 2 * DZ[dir], 0, dir);
  const neighbor = (tile, dir) =>
    at(tile.x + 4 * DX[dir], tile.y, tile.z + 4 * DZ[dir], 1, dir);

  function support(x, z) {
    // Prefer the slope actually supporting the player, including when
    // engaging midway through a climb or dropping onto a lower level.
    for (
      let y = Math.floor((p.y + 0.28) / 3) * 3;
      y >= Math.max(0, p.y - 3.3);
      y -= 3
    ) {
      const b = get(at(x, y, z, 2));
      if (!b) continue;
      const [u, v] = uv(b, p);
      if (!hole(b, u, v) && Math.abs(y + height(b, u, v) - p.y) < 0.32)
        return b;
    }
  }

  function chooseExit(tile, avoid) {
    let best = -Infinity,
      choice = heading;
    for (let d = 0; d < 4; d++) {
      const cell = neighbor(tile, d),
        wall = get(edge(tile, d)),
        slope = get({ ...cell, t: 2 });
      const overhead = get({ ...cell, y: cell.y + 3 });
      let score = random(0, 1);
      if (d === heading) score += climb >= 3 ? -0.35 : 0.65;
      if (d === (heading + 2) % 4) score -= 1.5;
      if (wall && (wall.mask & 18) !== 18) score -= 0.55;
      if (slope && (slope.dir !== d || slope.t === 3 || slope.path)) score -= 4;
      if (overhead && !overhead.mask) score -= 0.9;
      if (
        recent.some((r) => r.x === cell.x && r.z === cell.z && r.y === cell.y)
      )
        score -= 3;
      if (d === avoid) score -= 8;
      if (score > best) {
        best = score;
        choice = d;
      }
    }
    return choice;
  }

  function plan(x, z, avoid) {
    const slope = support(x, z);
    const y =
      slope?.t === 2
        ? slope.y + 3
        : (entrance ?? Math.max(0, Math.floor((p.y + 0.3) / 3) * 3));
    current = at(x, y, z, 1);
    recent.push(current);
    if (recent.length > 8) recent.shift();
    if (slope?.t === 2 && avoid === undefined) {
      heading = slope.dir;
      climb++;
      if (slope.mask || slope.path) edit(slope, 0, heading);
    } else {
      heading = chooseExit(current, avoid);
      climb = 0;
    }
    const floor = neighbor(current, heading);
    const existing = get({ ...floor, t: 2 });
    const overhead = get({ ...floor, y: y + 3 });
    const buildRamp = existing
      ? existing.t === 2
      : !overhead && climb < Math.floor(random(3, 7)) && Math.random() < 0.79;
    const shelter = buildRamp && !overhead && Math.random() < 0.42;
    next = {
      floor,
      wall: edge(current, heading),
      ramp: buildRamp ? { ...floor, t: 2 } : null,
      cover: shelter || Math.random() < 0.72,
      shelter,
      side: (heading + (Math.random() < 0.5 ? 3 : 1)) % 4,
      sideCover: Math.random() < 0.61,
      jump: !slope && !buildRamp && Math.random() < 0.38,
    };
    entrance = y;
    speed = random(4.6, 6.15);
    // The uncut corner sits to the left on approach. Line up before
    // reaching the seam, then keep the shoulders clear through the climb.
    const underCover = slope?.t === 2 && get(current)?.mask;
    lateral = underCover || shelter ? random(0.25, 0.35) : random(-0.2, 0.2);
    stalled = 0;
  }

  function act(b, mask) {
    focus = b;
    gaze = random(0.085, 0.18);
    actionDelay = next.shelter ? random(0.055, 0.092) : random(0.083, 0.169);
    if (mask === undefined) place(b);
    else edit(b, mask, heading);
  }

  function build(distance) {
    const { floor, wall, ramp } = next;
    const gate = get(wall);
    if (gate && (gate.mask & 18) !== 18)
      return act(gate, (gate.mask | 18) === 511 ? 18 : gate.mask | 18);
    const existing = get(floor);
    if (!existing) return act(floor);
    if (existing.mask) return act(existing, 0);
    const slope = get({ ...floor, t: 2 });
    if (ramp && !slope) return act(ramp);
    if (slope?.t === 2 && (slope.dir !== heading || slope.mask || slope.path))
      return act(slope, 0);
    // On a clear climb, occasionally cover the next flight, then open it
    // as we approach. Drop optional builds if the player is already close.
    const top = { ...floor, y: floor.y + 3 };
    const ceiling = get(top),
      roof = get({ ...top, t: 3 });
    if (next.shelter && distance > 1.2 && !ceiling) return act(top);
    if (next.shelter && distance > 0.85 && ceiling && !roof)
      return act({ ...top, t: 3 });
    if (ramp) {
      const corner = [4, 1, 2, 8][heading];
      if (ceiling && ceiling.mask !== 15 - corner)
        return act(ceiling, 15 - corner);
      const raisedEdge = [3, 10, 12, 5][heading];
      if (roof?.t === 3 && roof.mask !== raisedEdge)
        return act(roof, raisedEdge);
    }
    if (next.cover && distance > 0.85 && !gate) {
      next.cover = false;
      return act(wall);
    }
    if (next.sideCover && distance > 0.55) {
      next.sideCover = false;
      const side = edge(floor, next.side);
      if (!get(side)) return act(side);
    }
  }

  return (dt, ground) => {
    clock += dt;
    actionDelay -= dt;
    gaze -= dt;
    const x = snap(p.x),
      z = snap(p.z);
    if (!current || x !== current.x || z !== current.z) plan(x, z);
    const dx = DX[heading],
      dz = DZ[heading];
    const distance = (next.wall.x - p.x) * dx + (next.wall.z - p.z) * dz;
    if (actionDelay <= 0 || distance < 0.46) build(distance);
    const gate = get(next.wall);
    const closed = gate && (gate.mask & 18) !== 18;
    const offset = (p.x - x) * -dz + (p.z - z) * dx;
    const correction = Math.max(-5, Math.min(5, (lateral - offset) * 7));
    const forward =
      (closed && distance < 0.7) || Math.abs(offset) > 1.25 ? 1.3 : speed;
    const response = 1 - Math.exp(-dt * 16);
    vx += (dx * forward - dz * correction - vx) * response;
    vz += (dz * forward + dx * correction - vz) * response;
    // Aim toward the next placement, briefly glance at each edit, and
    // ease through turns with bounded camera speed.
    let desired = (-heading * Math.PI) / 2;
    let tilt = next.ramp ? 0.13 : -0.29;
    if (gaze > 0 && focus) {
      const bearing = Math.atan2(p.x - focus.x, p.z - focus.z);
      desired += wrap(bearing - desired) * 0.76;
      const aimHeight =
        focus.y + (focus.t === 0 ? 1.3 : focus.t === 1 ? 0 : 1.5);
      tilt = Math.max(
        -0.66,
        Math.min(
          0.72,
          Math.atan2(
            aimHeight - p.y - 1.52,
            Math.hypot(focus.x - p.x, focus.z - p.z),
          ),
        ),
      );
    }
    const turn = wrap(desired + 0.033 * Math.sin(3.7 * clock) - yaw);
    yaw += Math.max(-8 * dt, Math.min(8 * dt, turn * (1 - Math.exp(-dt * 12))));
    pitch +=
      (tilt + 0.052 * Math.sin(5 * clock) - pitch) * (1 - Math.exp(-dt * 10));
    const jump =
      next.jump && !closed && distance < 1.65 && p.y <= ground + 0.05;
    if (jump) next.jump = false;
    const progress = (p.x - current.x) * dx + (p.z - current.z) * dz;
    if (next.progress === undefined || progress > next.progress + 0.08) {
      next.progress = progress;
      stalled = 0;
    } else stalled += dt;
    if (stalled > 0.58) {
      entrance = null;
      plan(x, z, heading);
    }
    return { yaw, pitch, x: vx, z: vz, jump };
  };
}

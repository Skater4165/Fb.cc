// The pilot picks one grid crossing at a time. World position and gravity
// belong to the player's movement controller, even during drops and jumps.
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
  cursor,
  shoulder,
  eye,
  coord,
}) {
  const random = (min, max) => min + Math.random() * (max - min);
  const pick = (items) => items[Math.floor(Math.random() * items.length)];
  const limit = (x, max) => Math.min(max, Math.max(-max, x));
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const recent = [];
  let heading = facing(yaw),
    current,
    next,
    climb = 0,
    gains = 0,
    drops = 0;
  let vx = 0,
    vz = 0,
    clock = 0,
    stalled = 0,
    action,
    rest = 0;
  let targetHeight = pick([4, 5, 6]);
  const at = (x, y, z, t, dir = heading) => ({
    x,
    y,
    z,
    t,
    dir,
    axis: +!!DX[dir],
  });
  const edge = (tile, d) =>
    at(tile.x + 2 * DX[d], tile.y, tile.z + 2 * DZ[d], 0, d);
  const neighbor = (tile, d) =>
    at(tile.x + 4 * DX[d], tile.y, tile.z + 4 * DZ[d], 1, d);
  const along = () =>
    (p.x - current.x) * DX[heading] + (p.z - current.z) * DZ[heading];
  const across = () =>
    (p.z - current.z) * DX[heading] - (p.x - current.x) * DZ[heading];
  const inReach = (b) => Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) <= 8;

  function support(x, z) {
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
  function chooseExit(tile, turn, avoid) {
    let best = -Infinity,
      choice = heading;
    for (let d = 0; d < 4; d++) {
      const floor = neighbor(tile, d),
        gate = get(edge(tile, d));
      const slope = get({ ...floor, t: 2 });
      let score = random(0, 1);
      if (d === heading) score += turn ? -1.5 : 0.75;
      if (d === (heading + 2) % 4) score -= 2;
      if (gate && (gate.mask & 18) !== 18) score -= 0.55;
      if (slope && (slope.dir !== d || slope.t === 3 || slope.path)) score -= 5;
      if (get({ ...floor, y: tile.y + 3 })) score -= 1;
      if (
        recent.some(
          (r) => r.x === floor.x && r.z === floor.z && r.y === floor.y,
        )
      )
        score -= 3;
      if (d === avoid) score -= 10;
      if (score > best) {
        best = score;
        choice = d;
      }
    }
    return choice;
  }

  // Invert the shoulder offset so the center of the camera, not the
  // character's feet, tracks a world-space point. Limit angular speed on
  // big flicks and taper it near a target.
  function look(point, dt, precision = false) {
    const x = point.x - p.x,
      z = point.z - p.z;
    const range = Math.hypot(x, z);
    const goal =
      Math.atan2(-x, -z) +
      Math.asin(Math.min(0.98, shoulder / Math.max(range, 0.01)));
    const forward = Math.sqrt(
      Math.max(0.02, range * range - shoulder * shoulder),
    );
    const tilt = limit(Math.atan2(point.y - p.y - eye, forward), 1.43);
    const blend = 1 - Math.exp(-dt * (precision ? 32 : 19));
    yaw += limit(wrap(goal - yaw) * blend, dt * 12);
    pitch += limit((tilt - pitch) * blend, dt * 10);
    return Math.abs(wrap(goal - yaw)) + Math.abs(tilt - pitch);
  }
  function tilePoint(b, index, grid) {
    const n = b.t ? 2 : 3;
    const u = ((index % n) + 0.5) / n,
      v = (Math.floor(index / n) + 0.5) / n;
    // Cone editing uses the flat footprint, unlike its solid hit surface.
    return coord(grid && b.t === 3 ? { ...b, t: 1 } : b, u, v);
  }
  function build(b) {
    if (!get(b) && inReach(b)) {
      next.preview = { ...b };
      rest = random(0.062, 0.111);
    }
  }

  // A stroke has to acquire the visible piece, hover each tile and then
  // release. A missed target cancels cleanly without altering the piece.
  function edit(piece, tiles, after = () => {}) {
    if (!piece || !inReach(piece)) {
      after(false);
      return;
    }
    const candidates = [];
    for (let i = 0; i < (piece.t ? 4 : 9); i++) {
      if (piece.t === 3 || !(piece.mask & (1 << i))) candidates.push(i);
    }
    const start = candidates.indexOf(tiles?.[0]);
    if (start > 0) candidates.unshift(candidates.splice(start, 1)[0]);
    action = {
      piece,
      candidates,
      tiles,
      after,
      stage: "aim",
      age: 0,
      step: 0,
      wait: 0,
    };
  }
  function endAction(success) {
    const done = action;
    if (!success) cursor.cancel();
    action = null;
    rest = random(0.025, 0.07);
    done.after(success);
  }
  function followCursor(dt) {
    const a = action;
    a.age += dt;
    if (a.age > 1.18 || !inReach(a.piece)) return endAction(false);
    if (a.stage === "release") {
      if ((a.wait -= dt) > 0) return;
      if (a.tiles) cursor.confirm();
      else cursor.reset();
      endAction(true);
      return;
    }
    const entering = a.stage === "aim";
    const index = entering ? a.candidates[0] : a.tiles[a.step];
    if (index === undefined) return endAction(false);
    const error = look(tilePoint(a.piece, index, !entering), dt, true);
    cursor.aimAt(yaw, pitch);
    if (error > 0.065 && a.age < 0.42) return;
    if (entering) {
      if (!cursor.acquire(a.piece)) {
        if (error < 0.025 || a.age > 0.5) a.candidates.shift();
        return;
      }
      a.stage = a.tiles ? "draw" : "release";
      a.wait = random(0.05, 0.08);
      return;
    }
    if ((a.wait -= dt) > 0 || !cursor.paintTile(index)) return;
    a.wait = random(0.045, 0.077);
    if (++a.step === a.tiles.length) a.stage = "release";
  }

  function plan(x, z, avoid, afterDrop = false) {
    if (action) {
      cursor.cancel();
      action = null;
    }
    // On a side jump the feet can be above the entry edge for part of
    // the next flight. Track the ramp we just built until touchdown.
    const landingRamp = next?.ramp;
    const jumpingIn =
      landingRamp &&
      landingRamp.x === x &&
      landingRamp.z === z &&
      p.y >= landingRamp.y &&
      p.y < landingRamp.y + 1.8;
    const slope = jumpingIn ? get(landingRamp) : support(x, z);
    const ascending = slope?.t === 2 && avoid === undefined;
    const base = Math.max(0, Math.floor((p.y + 0.3) / 3) * 3);
    const y = ascending ? slope.y + 3 : base;
    current = at(x, y, z, 1);
    recent.push(current);
    if (recent.length > 8) recent.shift();
    const arrived = heading;
    const retake =
      !ascending &&
      (afterDrop || climb >= 2 || drops > 0 || Math.random() < 0.28);
    if (ascending) {
      heading = slope.dir;
      climb++;
      gains++;
    } else {
      heading = chooseExit(current, retake, avoid);
      climb = 0;
    }
    const floor = neighbor(current, heading);
    const existing = get({ ...floor, t: 2 });
    const overhead = get({ ...floor, y: y + 3 });
    const landing =
      ascending && (climb >= pick([3, 4, 5]) || gains >= targetHeight);
    const ramp = existing
      ? existing.t === 2
      : !overhead && !landing && (retake || Math.random() < 0.89);
    const cover =
      ascending &&
      p.y - slope.y < 0.45 &&
      !slope.path &&
      along() < -0.84 &&
      !get({ ...current, t: 2 }) &&
      !get(current) &&
      Math.random() < 0.52;
    const canDrop =
      !ascending &&
      y >= 6 &&
      gains >= targetHeight &&
      get(current) &&
      !get({ ...current, y: y - 3, t: 2 }) &&
      !get({ ...current, t: 2 }) &&
      avoid === undefined;
    if (canDrop && !drops) drops = y >= 9 && Math.random() < 0.32 ? 2 : 1;

    const gate = edge(current, heading);
    const turn = arrived !== heading;
    next = {
      floor,
      gate,
      ramp: ramp ? { ...floor, t: 2 } : null,
      side: (heading + pick([1, 3])) % 4,
      cover,
      cone: Math.random() < 0.78,
      through: Math.random() < 0.78,
      peek: Math.random() < 0.36,
      jump: turn && Math.random() < 0.8,
      sideWall: turn || Math.random() < 0.48,
      backWall: turn ? arrived : null,
      speed: random(5.35, 6.75),
      lane: random(0.22, 0.34),
      progress: along(),
      failures: 0,
      drop: canDrop && drops > 0 ? "approach" : null,
    };
    if (!next.drop) drops = 0;
    stalled = 0;
  }

  // The right-hand lane is kept clear as the player crests the ramp.
  // Index pairs are ordered from the near tile to the far tile.
  const lanes = [
    [3, 1],
    [2, 3],
    [0, 2],
    [1, 0],
  ];
  const frontEdges = [
    [1, 0],
    [3, 1],
    [2, 3],
    [0, 2],
  ];
  function overheadEdits() {
    const ceiling = get(current),
      roof = { ...current, t: 3 };
    if (!ceiling) return build(current);
    if (next.cone && !get(roof)) return build(roof);
    const [near, far] = lanes[heading];
    if (!ceiling.mask) {
      const tiles =
        Math.random() < 0.55
          ? [near, far]
          : [near, far, frontEdges[heading][1]];
      return edit(ceiling, tiles, (ok) => {
        if (!ok) next.failures++;
      });
    }
    const cap = get(roof);
    if (cap?.t === 3 && !cap.mask) {
      return edit(cap, frontEdges[heading], (ok) => {
        if (!ok) next.failures++;
      });
    }
    next.cover = false;
  }
  function passGate(gate) {
    if (gate.mask) {
      return edit(gate, null, (ok) => {
        if (!ok) next.failures++;
      });
    }
    if (next.peek) {
      next.peek = false;
      return edit(gate, [4]);
    }
    // Center doorway, left/right wide opening, or full-width low cut.
    const corner = heading < 2 ? [0, 1, 2, 5, 4, 8] : [2, 1, 0, 3, 4, 6];
    const pattern = pick([
      [4, 1],
      [4, 3, 0, 1],
      [4, 5, 2, 1],
      [3, 0, 1, 2, 5, 4],
      corner,
    ]);
    edit(gate, pattern, (ok) => {
      if (!ok) next.failures++;
    });
  }

  function descend(ground) {
    const landing = { ...current, y: current.y - 3 };
    const floor = get(current);
    if (next.drop === "approach") {
      if (!get(landing)) return build(landing);
      if (
        Math.abs(along() + 0.65) > 0.14 ||
        Math.abs(across() - 0.32) > 0.1 ||
        p.y > ground + 0.05
      )
        return;
      const [near, far] = lanes[heading];
      next.drop = "opening";
      edit(floor, Math.random() < 0.5 ? [near] : [far, near], (ok) => {
        next.drop = ok ? "falling" : null;
        if (!ok) drops = 0;
      });
    } else if (next.drop === "falling" && p.y <= landing.y + 0.03) {
      next.drop = "closing";
      edit(floor, null, () => {
        drops--;
        if (!drops || landing.y < 6) {
          drops = 0;
          gains = 0;
          targetHeight = pick([4, 5, 6]);
        }
        plan(landing.x, landing.z, undefined, true);
      });
    }
  }

  function prepare(progress) {
    const { floor, ramp, gate } = next;
    if (next.cover) return overheadEdits();
    if (!get(floor)) return build(floor);
    if (get(floor).mask)
      return edit(get(floor), null, (ok) => {
        if (!ok) next.failures++;
      });
    if (ramp && !get(ramp)) return build(ramp);
    // Shield the exposed side before turning onto the return ramp.
    if (next.backWall !== null) {
      const wall = edge(current, next.backWall);
      next.backWall = null;
      if (!get(wall)) return build(wall);
    }
    if (next.sideWall) {
      next.sideWall = false;
      const wall = edge(current, next.side);
      if (!get(wall)) return build(wall);
    }
    if (progress < -0.82) return;
    const wall = get(gate);
    if (wall && (wall.mask & 18) !== 18) return passGate(wall);
    if (next.through && !wall && progress < 0.84) return build(gate);
    next.through = false;
    next.ready = true;
  }

  return (dt, ground) => {
    clock += dt;
    rest -= dt;
    const x = snap(p.x),
      z = snap(p.z);
    if (!current || x !== current.x || z !== current.z) plan(x, z);
    const progress = along();
    if (next.preview && rest <= 0) {
      place(next.preview);
      next.preview = null;
      rest = 0.016;
    }
    if (!action && rest <= 0) {
      if (next.drop) descend(ground);
      else if (!next.ready) prepare(progress);
    }
    if (action) followCursor(dt);
    else {
      const focus = next.preview;
      const target =
        rest > 0 && focus
          ? { x: focus.x, y: focus.y + (focus.t === 0 ? 1.4 : 0.6), z: focus.z }
          : {
              x: p.x + 4 * DX[heading],
              z: p.z + 4 * DZ[heading],
              y: p.y + (next.ramp ? 2.1 : 0.7) + 0.18 * Math.sin(clock * 4),
            };
      look(target, dt);
    }
    const dx = DX[heading],
      dz = DZ[heading];
    const lane = next.drop ? 0.32 : next.lane;
    const correction = limit((lane - across()) * 10, 5.5);
    const hold = next.drop ? -0.65 : next.cover ? -0.93 : next.ready ? 4 : 0.25;
    const approachingEdit =
      next.cover || (!next.ready && !next.drop && progress > -0.8);
    const pace = approachingEdit
      ? Math.min(next.speed, Math.max(0.95, (hold - progress) * 3.3))
      : next.speed;
    const forward = limit((hold - progress) * 5.6, pace);
    const blend = 1 - Math.exp(-dt * 19);
    vx += (dx * forward - dz * correction - vx) * blend;
    vz += (dz * forward + dx * correction - vz) * blend;
    const jump =
      next.jump &&
      next.ready &&
      progress > 0.15 &&
      progress < 1.3 &&
      p.y <= ground + 0.05;
    if (jump) next.jump = false;
    if (progress > next.progress + 0.09 || action) {
      next.progress = progress;
      stalled = 0;
    } else stalled += dt;
    if (next.failures > 1 || stalled > 1.45) plan(x, z, heading);
    return { yaw, pitch, x: vx, z: vz, jump, preview: next.preview };
  };
}

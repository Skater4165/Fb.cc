// Find a short connected stroke inside the requested mask. A corner cut
// can require crossing a selected tile twice. Repainting with the same
// held brush is safe, so allow a short detour instead of cutting across a gap.
export function strokeRoute(tiles, n, entryCost) {
  const target = tiles.reduce((m, i) => m | (1 << i), 0);
  const neighbors = new Map(
    tiles.map((i) => [
      i,
      tiles.filter(
        (j) =>
          Math.abs((i % n) - (j % n)) +
            Math.abs(Math.floor(i / n) - Math.floor(j / n)) ===
          1,
      ),
    ]),
  );
  let best,
    score = Infinity;
  function visit(path, seen, cost) {
    if (cost >= score) return;
    if (seen === target) {
      best = path;
      score = cost;
      return;
    }
    if (path.length >= tiles.length + 2) return;
    const last = path.at(-1);
    for (const tile of neighbors.get(last)) {
      const bend = path.length > 1 && tile - last !== last - path.at(-2);
      const repeat = !!(seen & (1 << tile));
      visit(
        [...path, tile],
        seen | (1 << tile),
        cost + 1 + (bend ? 0.22 : 0) + (repeat ? 0.6 : 0),
      );
    }
  }
  for (const i of tiles) visit([i], 1 << i, entryCost(i));
  return best;
}

// A single quadratic curve around each bend, with shared tangents at
// midpoints. Straight runs do not stop on the intermediate tile centers.
export function strokeCurve(path, n) {
  const points = path.map((i) => {
    const inset = n === 3 ? 0.74 : 1.12;
    return [i % n, Math.floor(i / n)].map(
      (v) => 0.5 + ((v - (n - 1) / 2) * inset) / n,
    );
  });
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
  return (t) => {
    const progress = Math.min(1, t) * points.length;
    const i = Math.min(points.length - 1, Math.floor(progress));
    const f = progress - i;
    const a = at(i - 1),
      b = at(i),
      c = at(i + 1);
    return b.map(
      (v, k) => v + 0.5 * ((a[k] - v) * (1 - f) ** 2 + (c[k] - v) * f * f),
    );
  };
}

// Scout the next flight before committing. Physics still owns every step,
// including the jump onto a new flight and the landing after an edit down.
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
  uphill,
  supported,
  retainsContact,
  validEdit,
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
  let flight = pick([2, 3, 4]),
    previousMove,
    preferredExit;
  let turnSpeed = 0,
    tiltSpeed = 0;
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
      if (!b || b.phased) continue;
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
      let score = random(0, 0.4);
      if (!get(floor) && !supported(floor)) score -= 20;
      // Inspect two more cells above the proposed exit, including a
      // ceiling that would block a landing or a jump on the next ramp.
      let route = floor;
      for (let step = 0; step < 2; step++) {
        route = neighbor({ ...route, y: route.y + 3 }, d);
        const incline = get({ ...route, t: 2 });
        if (incline && (uphill(incline) !== d || incline.path))
          score -= 2 / (step + 1);
        if (get({ ...route, y: route.y + 3 })) score -= 0.8 / (step + 1);
      }
      if (d === preferredExit) score += 0.65;
      if (d === heading) score += turn ? -1.5 : 0.75;
      if (d === (heading + 2) % 4) score -= 2;
      if (gate && (gate.mask & 18) !== 18) score -= 0.55;
      if (
        slope &&
        (uphill(slope) !== d || slope.path || (slope.t === 2 && slope.mask))
      )
        score -= 7;
      if (get({ ...floor, y: tile.y + 3 })) score -= 3;
      if (get(edge(floor, d))) score -= 2.5;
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
  function angles(point) {
    const x = point.x - p.x,
      z = point.z - p.z;
    const range = Math.hypot(x, z);
    const goal =
      Math.atan2(-x, -z) +
      Math.asin(Math.min(0.995, shoulder / Math.max(range, 0.01)));
    const forward = Math.sqrt(
      Math.max(0.005, range * range - shoulder * shoulder),
    );
    return [
      wrap(goal - yaw),
      limit(Math.atan2(point.y - p.y - eye, forward), 1.43) - pitch,
    ];
  }
  function look(point, dt, precision = false) {
    const [dx, dy] = angles(point);
    // Critically damped aim carries angular velocity through changes of
    // target. Bound the speed of long flicks as well as their final settle.
    const w = precision ? 49 : 31;
    const decay = Math.exp(-w * dt);
    const ax = w * dx - turnSpeed,
      ay = w * dy - tiltSpeed;
    const x = dx - (dx + ax * dt) * decay,
      y = dy - (dy + ay * dt) * decay;
    const k = Math.min(
      1,
      ((precision ? 12 : 10.5) * dt) / Math.max(1e-8, Math.hypot(x, y)),
    );
    turnSpeed = k < 1 ? (x * k) / dt : (turnSpeed + ax * w * dt) * decay;
    tiltSpeed = k < 1 ? (y * k) / dt : (tiltSpeed + ay * w * dt) * decay;
    yaw += x * k;
    pitch = limit(pitch + y * k, 1.43);
    return Math.hypot(dx - x * k, dy - y * k);
  }
  function tilePoint(b, index) {
    const n = b.t ? 2 : 3;
    return coord(b, ((index % n) + 0.5) / n, (Math.floor(index / n) + 0.5) / n);
  }
  function build(b) {
    if (get(b)) return;
    if (!inReach(b) || !supported(b)) {
      next.failures++;
      return;
    }
    next.preview = { ...b };
    rest = random(0.045, 0.068);
  }

  function edit(piece, tiles, after = () => {}) {
    if (!piece || !inReach(piece)) return after(false);
    const target = tiles?.reduce((m, i) => m | (1 << i), 0);
    if (tiles && !validEdit(piece.t, target)) return after(false);
    const n = piece.t ? 2 : 3;
    const cost = (i) => Math.hypot(...angles(tilePoint(piece, i)));
    const candidates = [];
    for (let i = 0; i < n * n; i++) {
      if (piece.t === 3 || !(piece.mask & (1 << i))) candidates.push(i);
    }
    candidates.sort((a, b) => cost(a) - cost(b));
    const path = tiles && strokeRoute(tiles, n, cost);
    if (tiles && !path) return after(false);
    if (path) {
      const i = candidates.indexOf(path[0]);
      if (i > 0) candidates.unshift(candidates.splice(i, 1)[0]);
    }
    const plane = piece.t === 3 ? { ...piece, t: 1 } : piece;
    const curve = path && strokeCurve(path, n);
    action = {
      piece,
      candidates,
      after,
      age: 0,
      stage: "aim",
      elapsed: 0,
      point: curve && ((t) => coord(plane, ...curve(t))),
      target,
      duration: path && 0.042 + (path.length - 1) * random(0.039, 0.047),
    };
  }
  function endAction(success) {
    const done = action;
    if (!success) cursor.cancel();
    action = null;
    turnSpeed = tiltSpeed = 0;
    rest = random(0.012, 0.032);
    done.after(success);
  }
  function followCursor(dt) {
    const a = action;
    a.age += dt;
    if (a.age > 1.35 || !inReach(a.piece)) return endAction(false);
    if (a.stage === "aim") {
      if (!a.candidates.length) return endAction(false);
      const error = look(tilePoint(a.piece, a.candidates[0]), dt, true);
      cursor.aimAt(yaw, pitch);
      if (error > 0.16) return;
      if (!cursor.acquire(a.piece)) {
        if (error < 0.075) a.candidates.shift();
        return;
      }
      a.stage = a.point ? "align" : "reset";
      return;
    }
    if (a.stage === "reset") {
      if ((a.elapsed += dt) < 0.048) return;
      cursor.reset();
      return endAction(true);
    }
    if (a.stage === "align") {
      const [dx, dy] = angles(a.point(0));
      const fraction = Math.min(
        1,
        (dt * 12) / Math.max(0.0001, Math.hypot(dx, dy)),
      );
      yaw += dx * fraction;
      pitch += dy * fraction;
      cursor.aimAt(yaw, pitch);
      if (fraction < 1) return;
      const mask = cursor.drag(true);
      if (!mask || mask & ~a.target) return endAction(false);
      a.stage = "sweep";
      return;
    }
    // Track the continuous stroke as the player moves. Slow the stroke
    // at steep viewing angles to respect the camera's angular speed.
    const elapsed = Math.min(a.duration, a.elapsed + dt);
    const [dx, dy] = angles(a.point(elapsed / a.duration));
    const k = Math.min(1, (dt * 12) / Math.max(0.0001, Math.hypot(dx, dy)));
    yaw += dx * k;
    pitch += dy * k;
    a.elapsed += (elapsed - a.elapsed) * k;
    const mask = cursor.drag(false, yaw, pitch);
    if (mask & ~a.target) return endAction(false);
    if (a.elapsed < a.duration - 1e-6) return;
    // Only release a stroke the actual reticle painted successfully.
    if (mask !== a.target) return endAction(false);
    endAction(cursor.confirm());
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
    const up = uphill(slope);
    let ascending = up !== undefined && avoid === undefined;
    if (ascending) {
      const exit = neighbor(at(x, slope.y + 3, z, 1), up);
      const obstacle = get({ ...exit, t: 2 });
      if (
        obstacle &&
        (uphill(obstacle) !== up ||
          (obstacle.t === 2 && obstacle.mask) ||
          obstacle.path)
      ) {
        avoid = up;
        ascending = false;
      }
    }
    const base = Math.max(0, Math.floor((p.y + 0.3) / 3) * 3);
    const y = ascending ? slope.y + 3 : base;
    current = at(x, y, z, 1);
    recent.push(current);
    if (recent.length > 8) recent.shift();
    const arrived = heading;
    const retake =
      !ascending && (afterDrop || climb >= 2 || avoid !== undefined);
    if (ascending) {
      heading = up;
      climb++;
      gains++;
    } else {
      heading = chooseExit(current, retake, avoid);
      preferredExit = undefined;
      flight = Math.min(pick([2, 3, 4]), Math.max(1, targetHeight - gains));
      climb = 0;
    }
    const chain = afterDrop && drops > 0;
    const canDrop =
      !chain &&
      !afterDrop &&
      !ascending &&
      y >= 6 &&
      gains >= targetHeight &&
      get(current) &&
      !get(current).mask &&
      !get({ ...current, y: y - 3 })?.mask &&
      !get({ ...current, y: y - 3, t: 2 }) &&
      !get({ ...current, t: 2 }) &&
      avoid === undefined;
    if (canDrop) {
      // Enter on the original line so the edit and landing share momentum.
      heading = arrived;
      if (!drops) drops = y >= 9 && Math.random() < 0.4 ? 2 : 1;
    } else if (!chain) drops = 0;
    const floor = neighbor(current, heading);
    const existing = get({ ...floor, t: 2 });
    const overhead = get({ ...floor, y: y + 3 });
    const landing = ascending && (climb >= flight || gains >= targetHeight);
    const ramp = existing
      ? uphill(existing) === heading
      : !overhead && !landing && !chain;
    if (landing && !ramp) preferredExit = chooseExit(floor, true);
    // Choose compatible actions as a unit. Give long double edits an open
    // run-out and keep protection on the exposed side during a retake.
    const turn = arrived !== heading;
    const canCover =
      ascending &&
      p.y - slope.y < 0.45 &&
      !slope.path &&
      along() < -0.84 &&
      !get({ ...current, t: 2 }) &&
      !get(current);
    const choices = canCover
      ? ["double", "triple", "gate", "rush"]
      : ["gate", "peek", "rush"];
    const move = turn
      ? "turn"
      : pick(choices.filter((m) => m !== previousMove));
    previousMove = move;
    const cover = move === "double" || move === "triple";
    const sideSign =
      across() > 0.35 ? 1 : across() < -0.35 ? -1 : pick([-1, 1]);
    const laneSign =
      canDrop || cover ? sideSign : Math.random() < 0.7 ? -sideSign : sideSign;
    const width = random(0.78, 1.23);
    const gate = edge(current, heading);
    const side = turn ? arrived : (heading + pick([1, 3])) % 4;
    // During a turn, sometimes catch the side jump on a cone and
    // pull up its far edge with the reticle to start the new flight.
    const coneTurn =
      turn && ramp && !existing && !get(gate) && Math.random() < 0.44;
    next = {
      floor,
      gate,
      ramp: ramp ? { ...floor, t: coneTurn ? 3 : 2 } : null,
      side,
      cover,
      turn,
      move,
      laneSign,
      shield: landing && !ramp && gains < targetHeight,
      wrap: turn && ramp,
      opening: 0,
      through: ["gate", "peek", "triple"].includes(move),
      peek: move === "peek",
      jump:
        (turn || (!ascending && move === "rush")) &&
        !!ramp &&
        !get({ ...current, y: y + 3 }),
      sideWall: turn || move === "gate",
      speed: move === "rush" ? 7.5 : random(5.8, 6.6),
      lane: laneSign * width,
      progress: along(),
      failures: 0,
      drop: canDrop && drops > 0 ? "approach" : null,
    };

    stalled = 0;
  }

  // Index pairs run from near to far on either side of the ramp.
  const rightLanes = [
    [3, 1],
    [2, 3],
    [0, 2],
    [1, 0],
  ];
  const leftLanes = [
    [2, 0],
    [0, 1],
    [1, 3],
    [3, 2],
  ];
  const runningLane = () =>
    (next.laneSign === 1 ? rightLanes : leftLanes)[heading];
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
    if (!get(roof)) return build(roof);
    const lane = runningLane();
    if (!ceiling.mask) {
      // Keep the opposite half attached to the crest of the ramp.
      return edit(ceiling, lane, (ok) => {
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
  // The grid uses fixed world axes. The lane sign for the right column
  // reverses when the player approaches the wall from the other side.
  const rightColumnLane = () => (heading < 2 ? 1 : -1);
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
    const right = next.laneSign === rightColumnLane();
    const arch = right ? [4, 5, 2, 1] : [4, 3, 0, 1];
    const corner = right ? [2, 1, 0, 5, 4, 8] : [0, 1, 2, 3, 4, 6];
    const cuts = [[4, 1], arch];
    if (retainsContact(gate, right ? 311 : 95)) cuts.push(corner);
    const pattern = next.failures ? [4, 1] : pick(cuts);
    next.opening = pattern.length;
    edit(gate, pattern, (ok) => {
      if (ok) next.through = false;
      else next.failures++;
    });
  }

  function descend(ground) {
    const landing = { ...current, y: current.y - 3 };
    const floor = get(current);
    if (next.drop === "approach") {
      // Hang a wall from the uncut side. This keeps the catch floor
      // connected to the tower even after the running lane opens.
      const brace = edge(landing, (heading + 4 - next.laneSign) % 4);
      if (!get(landing) && !get(brace)) return build(brace);
      if (!get(landing)) return build(landing);
      if (next.laneSign * across() < 0.15 || p.y > ground + 0.06) return;
      next.drop = "opening";
      edit(floor, runningLane(), (ok) => {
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
    if (!get(floor)) return build(floor);
    if (next.cover) return overheadEdits();
    if (get(floor).mask)
      return edit(get(floor), null, (ok) => {
        if (!ok) next.failures++;
      });
    if (next.shield) {
      next.shield = false;
      const high = edge(floor, heading);
      if (!get(high) && supported(high)) return build(high);
    }
    if (ramp && !get(ramp)) return build(ramp);
    if (ramp?.t === 3 && !get(ramp).mask) {
      return edit(get(ramp), frontEdges[heading], (ok) => {
        if (!ok) next.failures++;
      });
    }
    if (next.wrap) {
      next.wrap = false;
      const flank = edge(floor, next.side);
      if (!get(flank) && supported(flank)) return build(flank);
    }
    // Shield the exposed side before turning onto the return ramp.
    if (next.sideWall) {
      const wall = edge(current, next.side);
      if (!get(wall) && !supported(wall)) {
        const below = { ...wall, y: wall.y - 3 };
        if (below.y >= 0 && !get(below) && supported(below))
          return build(below);
      }
      next.sideWall = false;
      if (!get(wall) && supported(wall)) return build(wall);
    }
    if (progress < -1.55) return;
    const wall = get(gate);
    if (wall && (wall.mask & 18) !== 18) return passGate(wall);
    if (wall && !next.opening) {
      // Follow a pre-existing diagonal cut on its open side.
      if (wall.mask === 95 || wall.mask === 311) {
        next.laneSign =
          wall.mask === 311 ? rightColumnLane() : -rightColumnLane();
        next.opening = 6;
      } else next.opening = 2;
    }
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
    if (!action && !next.preview && rest <= 0) {
      if (next.drop) descend(ground);
      else if (!next.ready) prepare(progress);
    }
    if (action) followCursor(dt);
    else if (next.preview) {
      const b = next.preview;
      const offset = b.t === 0 && b.dir !== heading ? 1.32 : 0;
      const target = {
        x: b.x + DX[heading] * offset,
        y: b.y + (b.t === 0 ? 1.22 : b.t === 2 ? 0.97 : 0),
        z: b.z + DZ[heading] * offset,
      };
      const error = look(target, dt);
      if (rest <= 0 && error < 0.28) {
        if (!place(b)) next.failures++;
        next.preview = null;
        rest = 0.012;
      }
    } else if (rest <= 0 && next.drop !== "falling") {
      const turn =
        next.ready && preferredExit !== undefined && progress > 0.55
          ? Math.min(1, (progress - 0.55) / 1.6)
          : 0;
      const d = preferredExit ?? heading;
      look(
        {
          x: p.x + 4 * DX[heading] + turn * 3 * DX[d],
          z: p.z + 4 * DZ[heading] + turn * 3 * DZ[d],
          y: p.y + (next.ramp ? 2.1 : 0.7) + 0.11 * Math.sin(clock * 4),
        },
        dt,
      );
    }
    const dx = DX[heading],
      dz = DZ[heading];
    // Allocate the available run-up to the remaining gesture instead
    // of steering to a stop. Strafe across open ramps, line up with a
    // door, and carry the movement through the entire falling stroke.
    let lane = next.lane;
    let forward = next.speed;
    if (next.drop) {
      lane = next.laneSign * (next.drop === "falling" ? 0.77 : 0.32);
      forward = next.drop === "closing" ? 1.65 : 1.35;
    } else if (next.cover) {
      lane = next.laneSign * 0.3;
      forward = 1.2;
    } else {
      if (next.opening === 2) lane = 0;
      else if (next.opening === 6) lane = next.laneSign * 1.05;
      else if (next.turn) lane = next.laneSign * 0.68;
      if (!next.ready) {
        const remaining = next.move === "peek" ? 1.12 : next.turn ? 0.86 : 0.76;
        forward = Math.min(
          next.speed,
          Math.max(1.03, (1.78 - progress) / remaining),
        );
      } else if (
        !next.opening &&
        preferredExit !== undefined &&
        progress > 0.1
      ) {
        lane = ((preferredExit - heading + 4) % 4 === 1 ? 1 : -1) * 0.62;
      }
    }
    const correction = limit((lane - across()) * 6, 4.9);
    const scale = Math.min(1, 7.8 / Math.hypot(forward, correction));
    const blend = 1 - Math.exp(-dt * 16);
    vx += ((dx * forward - dz * correction) * scale - vx) * blend;
    vz += ((dz * forward + dx * correction) * scale - vz) * blend;
    const jump =
      next.jump &&
      !get(next.gate) &&
      (next.ready || (next.turn && uphill(get(next.ramp)) === heading)) &&
      progress > 0.12 &&
      progress < 1.7 &&
      p.y <= ground + 0.05;
    if (jump) next.jump = false;
    if (progress > next.progress + 0.09 || (action && next.failures < 2)) {
      next.progress = progress;
      stalled = 0;
    } else stalled += dt;
    if (next.failures > 1 || stalled > 0.22) plan(x, z, heading);
    return { yaw, pitch, x: vx, z: vz, jump, preview: next.preview, heading };
  };
}

import assert from "node:assert/strict";
import { createMotion } from "./movement.js";
import { createStrokePlanner } from "./owner.js";
import { createStructure } from "./support.js";
import {
  validEdit,
  reverseRamp,
  rotateRamp,
  bit,
  coneHeight,
  targetPiece,
  rampHeight,
} from "./builds.js";

const close = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, a + " != " + b);
const wall = (mask = 0) => ({ t: 0, axis: 0, x: 0, y: 0, z: -2, mask });
function rig(builds = [], pos = {}) {
  const p = { x: 0, y: 0, z: 0, ...pos };
  const m = createMotion(p, builds, 1.68 * 0.84);
  function run(steps, z = 0, x = 0, duck = false) {
    for (let i = 0; i < steps; i++) m.step(0.008, { x, z }, false, duck);
  }
  return { p, m, run };
}

for (let mask = 0; mask < 15; mask++) {
  const turn = [1, 3, 0, 2].reduce(
    (n, j, i) => n | (((mask >> i) & 1) << j),
    0,
  );
  for (let i = 0; i < 4; i++)
    close(coneHeight(mask, i % 2, Math.floor(i / 2)), mask & (1 << i) ? 3 : 0);
  for (let u = 0; u <= 1; u += 0.125)
    for (let v = 0; v <= 1; v += 0.125)
      close(coneHeight(mask, u, v), coneHeight(turn, 1 - v, u));
}
close(coneHeight(0, 0.5, 0.5), 1.5);
close(coneHeight(1, 0.5, 0.5), 1.5);
close(coneHeight(6, 0.5, 0.5), 0);
close(coneHeight(9, 0.5, 0.5), 0);
for (const [dir, mask] of [3, 10, 12, 5].entries())
  close(coneHeight(mask, 0.25, 0.75), rampHeight({ dir }, 0.25, 0.75));
console.log("Cone corners, folds and rotation symmetry passed");

{
  // A glancing collision on the door frame should guide the player in.
  const { run, p } = rig([wall(18)], { x: 0.59 });
  run(75, -6);
  assert.ok(p.z < -2.5 && p.x < 0.46);
}
{
  const { run, p } = rig([wall()]);
  run(60, -8);
  close(p.z, -1.78);
  run(22, -4, 4);
  close(p.z, -1.78);
  assert.ok(p.x > 0.5);
}
{
  // Reset a doorway while straddling the wall. Only that wall phases.
  const gate = wall(18),
    stop = { ...wall(), z: -3 };
  const { m, p, run } = rig([gate, stop], { z: -1.95 });
  assert.ok(!gate.phased);
  gate.mask = 0;
  m.changed(gate);
  assert.ok(gate.phased && !stop.phased);
  run(45, -6);
  assert.equal(gate.phased, false);
  close(p.z, -2.78);
  run(45, 6);
  close(p.z, -2.22);
}
{
  // A floor placed through a jumping player must let the feet clear it,
  // then catch the landing on the return trip.
  const builds = [];
  const { m, p, run } = rig(builds);
  m.jump();
  run(8);
  const floor = { x: 0, z: 0, y: 1.4, t: 1, mask: 0 };
  builds.push(floor);
  m.changed(floor);
  assert.ok(floor.phased);
  run(110);
  assert.equal(floor.phased, false);
  close(p.y, 1.4);
}
for (const t of [2, 3]) {
  const builds = [];
  const { m, p, run } = rig(builds);
  const b = { t, x: 0, y: 0, z: 0, dir: 0, mask: 0 };
  builds.push(b);
  m.changed(b);
  assert.ok(b.phased);
  run(65, 6);
  assert.ok(!b.phased && p.z > 2);
  run(69, -6);
  assert.ok(p.y > 1.1);
}
{
  const ramp = { t: 2, x: 0, y: 0, z: -4, dir: 0, mask: 0 };
  const { m, p, run } = rig([ramp]);
  run(49, -8);
  assert.ok(p.y > 0.5 && p.y < 1.5);
  for (const tool of [1, 2, 3]) {
    const placement = targetPiece(p, 0, -0.22, tool, 0, m.support);
    assert.equal(placement.z, -8);
    assert.equal(placement.y, 3);
  }
  for (const tool of [1, 3]) {
    close(targetPiece(p, 0, 0.5, tool, 0, m.support).y, 3);
  }
  run(22, -8);
  for (let i = 0; i < 78; i++) {
    run(1, 8);
    close(p.y, m.ground);
  }
}
{
  // Walk off an open floor edge, jump within the grace period, and
  // verify that another press in midair cannot trigger a second jump.
  const { m, p, run } = rig([{ t: 1, x: 0, z: 0, y: 3, mask: 0 }], {
    z: -1.7,
    y: 3,
  });
  run(15, -6);
  assert.ok(p.z < -2 && p.y < 3);
  // A floor aimed just after stepping off can now catch the torso.
  assert.equal(targetPiece(p, 0, -1, 1, 0, m.support, m.falling).y, 3);
  assert.equal(targetPiece({ ...p, y: 2 }, 0, -1, 1, 0, null, true).y, 0);
  m.jump();
  run(22);
  assert.ok(p.y > 3.8);
  m.jump();
  run(42);
  assert.ok(p.y < 4.7);
}
{
  const { m, p, run } = rig();
  m.jump();
  run(90);
  m.jump();
  run(18);
  assert.ok(p.y > 0.45, "buffer a jump just before landing");
}
{
  const { m, p, run } = rig([{ ...wall(), y: 1 }]);
  run(60, -6);
  close(p.z, -1.78);
  run(9, -6, 0, true);
  assert.ok(Math.abs(p.z + 2) < 0.1);
  // Releasing crouch inside the gap waits for enough headroom.
  run(4, -6);
  assert.ok(m.crouch > 0.75);
  run(40, -6);
  assert.ok(p.z < -3 && m.crouch < 0.05);
}
{
  const { m, p, run } = rig([{ ...wall(), y: 1 }]);
  run(24, -8);
  run(25, -8, 0, true);
  assert.ok(m.sliding && p.z < -2.3);
  run(80, -8, 0, true);
  assert.ok(!m.sliding);
}
console.log(
  "Sliding contacts, phasing, ramp transitions, jump timing and low openings passed",
);

{
  const p = { x: 0, y: 0, z: 0 };
  const hit = (pitch, mask) =>
    targetPiece(p, 0, pitch, 1, 0, null, false, {
      get: (b) => (b.z === -2 ? wall(mask) : null),
    });
  assert.equal(hit(-0.22, 0).z, 0);
  assert.equal(hit(-0.22, 18).z, -4);
  assert.equal(hit(0, 18).z, -8);
  assert.equal(targetPiece(p, 0, 0.83, 3, 0).y, 3);
  assert.equal(targetPiece(p, 0, 0.83, 3, 0).z, 0);
  // Half a tile to the right, the reticle crosses the east boundary first.
  const corner = targetPiece(p, -Math.PI / 4, -0.24, 0, 0);
  assert.equal(corner.axis, 1);
  assert.equal(corner.x, 2);
  assert.equal(corner.z, 0);
}
for (const [t, z] of [
  [1, 0],
  [2, 1.2],
  [3, 1.2],
]) {
  const b = { x: 0, y: t === 1 ? 0.6 : 0, z: 0, t, dir: 0, mask: 0 };
  const { m, p, run } = rig([b], { z });
  assert.ok(b.phased);
  run(1);
  close(p.y, 0.6);
  assert.ok(!b.phased && m.support === b);
}
for (const [height, duck, ceiling] of [
  [0.77, false, 0],
  [0.55, true, 0],
  [0.6, false, 2],
]) {
  const floor = { x: 0, y: height, z: 0, t: 1, mask: 0 };
  const { p, run } = rig(ceiling ? [floor, { ...floor, y: ceiling }] : [floor]);
  run(3, 0, 0, duck);
  assert.ok(floor.phased);
  close(p.y, 0);
}
{
  const floor = { x: 0, y: 0.55, z: 0, t: 1, mask: 8 };
  const { p, run } = rig([floor], { x: 0.1, z: 0.1 });
  run(4);
  close(p.y, 0);
}
console.log("Crosshair placement, openings, phase lift and headroom passed");

{
  const p = { x: 0, y: 6, z: 0 };
  const support = { t: 1, ...p };
  const bridge = (get) => targetPiece(p, 0, 0, 1, 0, support, false, { get });
  assert.equal(bridge(() => null).z, -4);
  assert.equal(
    bridge((b) => (b.t === 1 && b.z === -4 ? { ...b, mask: 0 } : null)).z,
    -8,
  );
}
// Sweep from different approach angles using the same grid tests as the
// reticle. Repeated masks should have distinct lines in either direction.
{
  let seed = 89;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const plan = createStrokePlanner(random);
  const used = new Set();
  for (const [n, patterns] of [
    [3, [16, 18, 27, 54, 95, 311]],
    [2, [1, 2, 4, 8, 3, 5, 10, 12, 7, 11, 13, 14]],
  ]) {
    for (const target of patterns) {
      const tiles = Array.from({ length: n * n }, (_, i) => i).filter(
        (i) => target & (1 << i),
      );
      for (let attempt = 0; attempt < 24; attempt++) {
        const start = tiles[attempt % tiles.length];
        const x = ((start % n) + 0.5) / n,
          y = (Math.floor(start / n) + 0.5) / n;
        const project = ([u, v]) => [u - x, v - y];
        const stroke = plan(tiles, n, project, [0, 0], { cone: n === 2 });
        assert.ok(stroke);
        const line = [];
        let selection = 0,
          travel = 0,
          previous;
        for (let i = 0; i <= 120; i++) {
          const point = stroke.at(i / 120);
          selection |= bit(...point, n);
          if (i % 10 === 0) line.push(point.map((c) => c.toFixed(4)).join(","));
          if (previous)
            travel += Math.hypot(
              point[0] - previous[0],
              point[1] - previous[1],
            );
          previous = point;
        }
        assert.equal(selection, target);
        if (tiles.length === 2)
          assert.ok(travel < 0.45 / n, "clip the shared seam");
        if (n === 3 && tiles.length === 4)
          assert.ok(travel < 0.32, "stay near the arch junction");
        const key = line.join("/");
        assert.ok(!used.has(key), "route repeated");
        used.add(key);
        used.add(line.reverse().join("/"));
      }
    }
  }
  assert.equal(
    plan([0, 3], 2, (p) => p, [0, 0]),
    undefined,
  );
  // From just inside the opening, pick up a roof stroke at the point
  // where the floor drag ended, then sweep toward the exit.
  const entry = [0.58, 0.36];
  const roof = createStrokePlanner(random)(
    [0, 1],
    2,
    ([x, y]) => [x - entry[0], y - entry[1]],
    [-0.2, 0],
    { entry, cone: true },
  );
  assert.ok(Math.hypot(...roof.at(0).map((v, i) => v - entry[i])) < 0.04);
  assert.ok(roof.at(1)[0] < 0.5);
}
console.log(
  "Gap-free bridging, distinct compact edit strokes and stacked handoffs passed",
);

// Validate the final selection, including the holes left by a turned stair.
const wallMasks = [
  0, 8, 16, 32, 40, 9, 18, 36, 41, 44, 27, 54, 448, 504, 11, 38, 200, 416, 95,
  311, 473, 500,
];
for (let mask = 0; mask < 512; mask++) {
  assert.equal(validEdit(0, mask), wallMasks.includes(mask));
  assert.equal(validEdit(1, mask), mask < 15 && mask !== 6 && mask !== 9);
  assert.equal(validEdit(3, mask), mask < 15);
}
for (let ramp of [
  { dir: 0, mask: 0 },
  { dir: 0, mask: 5 },
  { dir: 0, mask: 10 },
  { dir: 0, mask: 8, path: [2, 0, 1] },
  { dir: 0, mask: 0, path: [2, 0, 1, 3] },
]) {
  for (let i = 0; i < 4; i++) {
    assert.ok(validEdit(2, ramp.mask, ramp));
    assert.ok(validEdit(2, ramp.mask, reverseRamp(ramp)));
    ramp = rotateRamp(ramp);
  }
}
for (const ramp of [
  { dir: 0, mask: 3 },
  { dir: 0, mask: 8, path: [2, 1, 0] },
  { dir: 0, mask: 9, path: [2, 0, 1] },
  { dir: 3, mask: 8, path: [2, 0, 1] },
  { dir: 0, mask: 0, path: [2, 0, 2, 3] },
])
  assert.ok(!validEdit(2, ramp.mask, ramp));
console.log("Edit templates, including rotated and reversed stairs, passed");

const floorAt = (x, z, y = 3) => ({ t: 1, x, y, z, mask: 0 });
{
  const graph = createStructure();
  const base = wall(),
    floor = floorAt(0, 0),
    extension = floorAt(0, 4);
  assert.ok(!graph.add(floorAt(32, 0, 0)));
  assert.ok(!graph.add(floor));
  assert.ok(graph.add(base) && graph.add(floor));
  assert.ok(!graph.add(floorAt(4, 4)), "single corner cannot support a floor");
  assert.ok(graph.add(extension));
  floor.mask = 1;
  assert.deepEqual(graph.change(floor), [], "half the shared edge is intact");
  floor.mask = 3;
  assert.deepEqual(new Set(graph.change(floor)), new Set([floor, extension]));
  assert.ok(!graph.supported(extension));
  assert.ok(graph.add(floorAt(0, 0)), "grounded wall still present");
  graph.clear();
  assert.ok(!graph.supported(floorAt(0, 0)));
}
{
  const graph = createStructure();
  const north = wall(),
    south = { ...wall(), z: 6 };
  const bridge = [floorAt(0, 0), floorAt(0, 4), floorAt(4, 4), floorAt(4, 0)];
  for (const b of [north, ...bridge, south]) assert.ok(graph.add(b));
  north.mask = 448;
  assert.deepEqual(
    graph.change(north),
    [],
    "other end of bridge carries the load",
  );
  assert.deepEqual(
    new Set(graph.change(south, true)),
    new Set(bridge),
    "detached loops collapse",
  );
}
{
  const graph = createStructure();
  const ramp = { t: 2, x: 0, z: 0, y: 0, dir: 0, mask: 0 },
    high = floorAt(0, -4);
  assert.ok(graph.add(ramp) && graph.add(high));
  ramp.dir = 2;
  assert.deepEqual(graph.change(ramp), [high]);
  // The leading edge of the player should clear a wall underneath the crest.
  const { run, p } = rig([ramp, { ...wall(), z: 2 }, floorAt(0, 4)], {
    y: 1.5,
  });
  run(65, 6);
  assert.ok(p.z > 2.5);
  close(p.y, 3);
}
{
  const graph = createStructure();
  const base = wall(),
    cap = { t: 3, x: 0, y: 3, z: 0, mask: 0 };
  assert.ok(graph.add(base) && graph.add(cap));
  cap.mask = 3;
  assert.deepEqual(
    graph.change(cap),
    [cap],
    "raised edge lost its only connection",
  );
  const panel = { ...wall(), y: 3 };
  assert.ok(graph.add(panel));
  // Removing an entire bottom edge leaves only a tip at its support.
  panel.mask = 95;
  assert.deepEqual(graph.change(panel), [panel]);
}
console.log(
  "Support edges, edits, flips, alternate anchors and cascading collapse passed",
);

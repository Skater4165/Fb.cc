import assert from "node:assert/strict";
import { createMotion } from "./movement.js";
import { coneHeight, targetPiece, rampHeight } from "./builds.js";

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
  assert.equal(targetPiece(p, 0, -1, 1, 0, m.support, m.falling).y, 0);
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
  const { m, p, run } = rig([wall(2)]);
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
  const { m, p, run } = rig([wall(2)]);
  run(24, -8);
  run(25, -8, 0, true);
  assert.ok(m.sliding && p.z < -2.3);
  run(80, -8, 0, true);
  assert.ok(!m.sliding);
}
console.log(
  "Sliding contacts, phasing, ramp transitions, jump timing and low openings passed",
);

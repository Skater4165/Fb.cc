import { chromium } from "playwright";
import fs from "node:fs";
import assert from "node:assert/strict";
import {
  rampStroke,
  rampHeight,
  reverseRamp,
  rotateRamp,
  targetPiece,
} from "./builds.js";
function trace(points) {
  const stroke = {};
  let result;
  for (const [u, v] of points) result = rampStroke(stroke, u, v, 0);
  return result;
}
const full = trace([
  [0.5, 0.1],
  [0.5, 0.9],
]);
assert.equal(full.dir, 2);
assert.equal(full.mask, 0);
const narrow = trace([
  [0.2, 0.9],
  [0.2, 0.1],
]);
assert.equal(narrow.mask, 10);
const bend = trace([
  [0.2, 0.9],
  [0.2, 0.1],
  [0.9, 0.1],
]);
assert.deepEqual(bend.path, [2, 0, 1]);
const turn = trace([
  [0.2, 0.9],
  [0.2, 0.1],
  [0.9, 0.1],
  [0.9, 0.9],
]);
assert.deepEqual(turn.path, [2, 0, 1, 3]);
assert.deepEqual(reverseRamp(reverseRamp(turn)), turn);
assert.deepEqual(rotateRamp(rotateRamp(rotateRamp(rotateRamp(bend)))), bend);
for (const [u, v, h] of [
  [0.2, 1, 0],
  [0.2, 0.75, 0.75],
  [0.2, 0.22, 1.5],
  [0.85, 0.1, 1.5],
  [0.8, 0.75, 2.25],
  [0.8, 1, 3],
])
  assert.equal(rampHeight(turn, u, v), h);
const spawn = { x: 0, y: 0, z: 0 };
assert.equal(targetPiece(spawn, 0, -0.22, 2, 0).y, 0);
assert.equal(targetPiece(spawn, 0, -0.22, 0, 0).z, -2);
assert.equal(targetPiece(spawn, 0, 0, 0, 0).z, -6);
assert.equal(targetPiece(spawn, 0, 0, 1, 0).z, -8);
assert.equal(targetPiece(spawn, 0, -1, 1, 0).z, 0);
console.log(
  "Directional stair routes, heights, reversals and aim range passed",
);

let browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  let page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  let errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/game.js", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      body:
        (await response.text()) +
        "\nwindow.state={p,pieces,clearArena,simulate,get auto(){return !!bot},get grid(){return editing?.obj.material.uniforms.size.value},get stats(){return [builds,edits,rate]}}",
    });
  });
  let base = "http://localhost:" + (process.env.PORT || 3000);
  assert.equal((await page.request.get(base + "/owner.js")).status(), 403);
  await page.goto(base);
  let press = (k) => page.keyboard.press(k),
    locked = () => page.waitForFunction(() => !!document.pointerLockElement);
  await page.mouse.click(420, 330);
  await locked();
  await press("q");
  await page.mouse.click(420, 330);
  await page.waitForFunction(() => state.stats[0] === 1);
  await press("f");
  assert.equal(await page.evaluate(() => state.grid), 3);
  await page.mouse.down();
  await page.evaluate(() =>
    window.dispatchEvent(new MouseEvent("mousemove", { movementY: 170 })),
  );
  await page.mouse.up();
  assert.equal(
    await page.evaluate(() => [...state.pieces.values()][0].mask),
    18,
  );
  await press("g");
  assert.equal(
    await page.evaluate(() => [...state.pieces.values()][0].mask),
    0,
  );
  await press("f");
  await page.mouse.down();
  await page.evaluate(() =>
    window.dispatchEvent(new MouseEvent("mousemove", { movementY: -170 })),
  );
  await page.mouse.up();
  await page.keyboard.down("w");
  await page.waitForFunction(() => state.p.z < -2.4);
  await page.keyboard.up("w");
  console.log("Wall drag edit and traversal passed");
  await page.evaluate(() => state.clearArena());
  await page.evaluate(
    () => (document.getElementById("release").checked = false),
  );
  for (let key of ["c", "v", "e"]) {
    await page.evaluate(() => state.clearArena());
    await press(key);
    await page.evaluate(() =>
      window.dispatchEvent(new MouseEvent("mousemove", { movementY: 330 })),
    );
    await page.mouse.click(420, 330);
    await press("f");
    assert.equal(await page.evaluate(() => state.grid), 2, key + " grid");
    await page.mouse.click(420, 330);
    assert.equal(await page.evaluate(() => state.stats[1]), 0);
    await press("f");
    assert.equal(
      await page.evaluate(() => state.stats[1]),
      1,
      key + " manual confirm",
    );
  }
  console.log("Floor, cone and ramp grid edits passed");
  await page.evaluate(() => {
    state.clearArena();
    document.getElementById("release").checked = true;
  });
  const session = await page.context().newCDPSession(page);
  async function thumb(button) {
    for (const type of ["mousePressed", "mouseReleased"]) {
      await session.send("Input.dispatchMouseEvent", {
        type,
        button,
        x: 420,
        y: 330,
        clickCount: 1,
      });
    }
  }
  await press("Tab");
  await page.click('[data-action="Flip"]');
  await thumb("back");
  await page.click('[data-action="Ramp"]');
  await thumb("forward");
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.binds).Flip),
    "Mouse4",
  );
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.binds).Ramp),
    "Mouse5",
  );
  await page.click("#resume");
  await locked();
  await page.evaluate(() => state.clearArena());
  await press("q");
  await thumb("forward");
  await page.mouse.down();
  await page.mouse.up();
  const rampState = () =>
    page.evaluate(() => {
      const b = [...state.pieces.values()][0];
      return [b.t, b.y, b.dir, b.mask];
    });
  assert.deepEqual(await rampState(), [2, 0, 0, 0]);
  await thumb("back");
  assert.deepEqual(await rampState(), [2, 0, 2, 0]);
  await press("g");
  assert.deepEqual(await rampState(), [2, 0, 0, 0]);
  await press("f");
  await page.mouse.down();
  await page.evaluate(() =>
    window.dispatchEvent(new MouseEvent("mousemove", { movementY: -175 })),
  );
  await page.mouse.up();
  assert.deepEqual(await rampState(), [2, 0, 0, 0]);
  await press("f");
  await page.mouse.down();
  await page.evaluate(() =>
    window.dispatchEvent(new MouseEvent("mousemove", { movementY: 175 })),
  );
  await page.mouse.up();
  assert.deepEqual(await rampState(), [2, 0, 2, 0]);
  console.log("Mouse 4/5, direct ramp flip, reset and drag reversal passed");
  await press("Tab");
  await page.click("#defaults");
  await page.click("#resume");
  await locked();
  await page.evaluate(() => state.clearArena());
  await press("e");
  await page.mouse.down();
  await page.keyboard.down("w");
  await page.waitForFunction(() => state.p.y > 6);
  await page.keyboard.up("w");
  await page.mouse.up();
  assert.ok(await page.evaluate(() => state.stats[0] >= 3));
  console.log("Turbo ramps passed");
  await press("Tab");
  await page.fill("#token", fs.readFileSync(".owner-key", "utf8"));
  await page.click("#auth button");
  await page.locator("#speed").waitFor({ state: "visible" });
  await page.locator("#speed").press("Home");
  assert.equal(await page.evaluate(() => state.stats[2]), 0.1);
  await page.locator("#speed").press("End");
  const before = await page.evaluate(() => [state.p.y, ...state.pieces.keys()]);
  // Exercise a repeatable route while retaining live player physics.
  await page.evaluate(() => {
    let seed = 17;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  });
  await page.click("#auto");
  await locked();
  await page.waitForFunction((height) => state.p.y > height + 0.3, before[0]);
  assert.ok(
    await page.evaluate(
      (keys) => keys.every((k) => state.pieces.has(k)),
      before.slice(1),
    ),
  );
  // Exercise the same physics substeps independently of the test machine's GPU speed.
  const run = await page.evaluate(() => {
    let peak = state.p.y,
      descent = 0,
      gridFrames = 0;
    const wallEdits = new Set();
    for (let i = 0; i < 3750; i++) {
      state.simulate(0.008);
      if (state.grid) gridFrames++;
      peak = Math.max(peak, state.p.y);
      descent = Math.max(descent, peak - state.p.y);
    }
    for (const piece of state.pieces.values()) {
      if (piece.t === 0 && piece.mask) wallEdits.add(piece.mask);
    }
    return {
      height: state.p.y,
      edits: state.stats[1],
      running: state.auto,
      descent,
      gridFrames,
      variations: wallEdits.size,
    };
  });
  assert.ok(
    run.running && run.edits >= 10 && run.height > before[0] + 6,
    JSON.stringify(run),
  );
  assert.ok(
    run.descent >= 2.9 && run.gridFrames > 0 && run.variations > 1,
    JSON.stringify(run),
  );
  await press("w");
  assert.equal(await page.evaluate(() => state.auto), false);
  assert.deepEqual(errors, []);
  console.log("Owner access, speed and automatic builds passed");
} finally {
  await browser.close();
}

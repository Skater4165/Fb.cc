import { chromium } from "playwright";
import fs from "node:fs";
import assert from "node:assert/strict";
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
        "\nwindow.state={p,pieces,clearArena,get grid(){return editing?.obj.material.uniforms.size.value},get stats(){return [builds,edits,rate]}}",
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
  await page.locator("#speed").press("Home");
  assert.equal(await page.evaluate(() => state.stats[2]), 0.1);
  await page.locator("#speed").press("End");
  page.once("dialog", (d) => d.accept());
  await page.click("#auto");
  await locked();
  await page.waitForFunction(() => state.stats[1] >= 10);
  assert.deepEqual(errors, []);
  console.log("Owner access, speed and automatic builds passed");
} finally {
  await browser.close();
}

import http from "node:http";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
if (!fs.existsSync(".owner-key"))
  fs.writeFileSync(".owner-key", randomBytes(24).toString("hex"), {
    mode: 0o600,
    flag: "wx",
  });
const key = fs.readFileSync(".owner-key", "utf8").trim();
http
  .createServer((req, res) => {
    const path = req.url.split("?")[0];
    const file = new Map([
      ["/", "index.html"],
      ["/game.js", "game.js"],
      ["/builds.js", "builds.js"],
      ["/movement.js", "movement.js"],
      ["/support.js", "support.js"],
      ["/scene.js", "scene.js"],
      ["/equipment.js", "equipment.js"],
      ["/three.module.js", "node_modules/three/build/three.module.js"],
      ["/three.core.js", "node_modules/three/build/three.core.js"],
      ["/owner.js", "owner.js"],
    ]).get(path);
    if (
      !file ||
      (file === "owner.js" &&
        (!key || req.headers.authorization !== "Bearer " + key))
    ) {
      res.writeHead(file ? 403 : 404);
      return res.end();
    }
    res.writeHead(200, {
      "Content-Type": file.endsWith("html") ? "text/html" : "text/javascript",
      "Cache-Control": "no-store",
    });
    fs.createReadStream(file).pipe(res);
  })
  .listen(process.env.PORT || 3000, () =>
    console.log("Ascent running. Owner key stored in .owner-key"),
  );

import * as T from "./three.module.js";
import { hero, cam, draw, scene, renderer } from "./scene.js";
const $ = (id) => document.getElementById(id),
  V = T.Vector3,
  p = hero.position,
  ray = new T.Raycaster(),
  pieces = new Map(),
  pressed = new Set();
const types = ["Wall", "Floor", "Ramp", "Cone"],
  defaults = {
    Wall: "KeyQ",
    Floor: "KeyC",
    Ramp: "KeyE",
    Cone: "KeyV",
    Edit: "KeyF",
    Rotate: "KeyR",
    Delete: "KeyX",
    Jump: "Space",
    Forward: "KeyW",
    Left: "KeyA",
    Back: "KeyS",
    Right: "KeyD",
    Sprint: "ShiftLeft",
    Reset: "KeyG",
  };
let binds = { ...defaults, ...JSON.parse(localStorage.binds || "{}") },
  binding,
  tool = 2,
  yaw = 0,
  pitch = -0.26,
  rot = 0,
  vy = 0,
  ground = 0,
  walk = 0,
  elapsed = 0,
  builds = 0,
  edits = 0,
  held = false,
  editing,
  mask = 0,
  brush,
  ghost,
  previewKey,
  bot,
  owner,
  rate = 1;
const panel = $("panel"),
  canvas = renderer.domElement,
  live = () => document.pointerLockElement === canvas;
const label = (k) =>
  binds[k].replace(/^Key|^Digit/, "").replace("ShiftLeft", "Shift");
const icons = [
  "M6 8H42V40H6Z M18 8V40M30 8V40M6 19H42M6 30H42",
  "M2 25L22 14 46 23 26 35Z M12 20L36 29M14 30L34 19",
  "M4 36L22 12 45 12 27 36Z M10 28H33M16 20H39M15 36L33 12",
  "M3 29L24 8 45 28 24 38Z M24 8V38M3 29L24 19 45 28",
];
function ui() {
  localStorage.binds = JSON.stringify(binds);
  $("keys").replaceChildren();
  for (let k in binds) {
    let b = document.createElement("button");
    b.textContent = binding === k ? "…" : label(k);
    b.onclick = () => {
      binding = k;
      ui();
    };
    $("keys").append(k, b);
  }
  $("bar").innerHTML = types
    .map(
      (k, i) =>
        `<div class="slot ${i === tool ? "on" : ""}"><kbd>${label(k)}</kbd><svg viewBox="0 0 48 48"><path d="${icons[i]}" stroke="white" stroke-width="2" stroke-linejoin="round" fill="#95d8ff44"/></svg><small>${k}</small></div>`,
    )
    .join("");
  $("tips").innerHTML = ["Edit", "Rotate", "Delete"]
    .map((k) => k + " &nbsp; <kbd>" + label(k) + "</kbd>")
    .join("<br>");
  $("mode").textContent = [
    bot ? "AUTO-FREEBUILD" : "",
    rate !== 1 ? rate.toFixed(1) + "×" : "",
  ].join(" ");
  $("auto").textContent = bot ? "Stop auto-freebuild" : "Start auto-freebuild";
}
$("sense").value = localStorage.sensitivity || 10;
$("sense").oninput = (e) => (localStorage.sensitivity = e.target.value);
$("defaults").onclick = () => {
  binding = null;
  binds = { ...defaults };
  ui();
};
function menu() {
  if (live()) document.exitPointerLock();
  binding = null;
  ui();
  panel.showModal();
}
let audio;
function tone(freq) {
  if (!audio || audio.state !== "running") return;
  let osc = audio.createOscillator(),
    gain = audio.createGain(),
    now = audio.currentTime;
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.42, now + 0.08);
  gain.gain.setValueAtTime(0.065, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(now + 0.12);
}
function play() {
  audio ??= new AudioContext();
  audio.resume();
  panel.close();
  canvas.requestPointerLock();
}
$("settings").onclick = menu;
$("resume").onclick = play;
canvas.onclick = () => {
  if (!live()) play();
};
document.onpointerlockchange = () => {
  pressed.clear();
  held = false;
  brush = null;
};
window.onblur = () => {
  pressed.clear();
  held = false;
};
const id = (b) =>
  [b.t === 0 ? "w" + b.axis : b.t === 1 ? "f" : "s", b.x, b.y, b.z].join(":");
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const bit = (u, v, n) =>
  1 <<
  (clamp(Math.floor(u * n), 0, n - 1) + n * clamp(Math.floor(v * n), 0, n - 1));
function height(b, u, v) {
  if (b.t === 1) return 0;
  if (b.t === 3 && !b.mask) return 3 * Math.min(u, v, 1 - u, 1 - v);
  if (b.t === 2) return 3 * [1 - v, u, v, 1 - u][b.dir];
  let [a, c, d, e] = [1, 2, 4, 8].map((i) => (b.mask & i ? 3 : 0));
  return v < u
    ? a * (1 - u) + c * (u - v) + e * v
    : a * (1 - v) + d * (v - u) + e * u;
}
function hole(b, u, v) {
  return b.t < 3 && b.mask & bit(u, v, b.t ? 2 : 3);
}
function coord(b, u, v) {
  if (!b.t)
    return new V(
      b.x + (b.axis ? 0 : u - 0.5) * 4,
      b.y + 3 * v,
      b.z + (b.axis ? u - 0.5 : 0) * 4,
    );
  return new V(b.x + 4 * u - 2, b.y + height(b, u, v), b.z + 4 * v - 2);
}
function uv(b, q) {
  return [
    (!b.t && b.axis ? q.z - b.z : q.x - b.x) / 4 + 0.5,
    b.t ? (q.z - b.z) / 4 + 0.5 : (q.y - b.y) / 3,
  ];
}
// The edit surface stays intact while dragging, including over existing holes.
// UV coordinates use the same world-space axes as collision and tile selection.
function editMaterial(n) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      size: { value: n },
      selection: { value: mask },
      hover: { value: 0 },
    },
    vertexShader: `varying vec2 tileUV;
void main(){tileUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 tileUV;
uniform float size,selection,hover;
void main(){
vec2 grid=min(tileUV*size,vec2(size-.0001));
vec2 tile=floor(grid), local=fract(grid), dist=abs(local-.5);
float index=exp2(tile.x+size*tile.y);
bool marked=mod(floor(selection/index),2.)>0.;
bool focus=abs(hover-index)<.1;
float edge=.5-max(dist.x,dist.y);
float aa=max(.001,fwidth(edge));
vec3 color=mix(vec3(.015,.27,.78),vec3(.04,.62,1.),.25+.6*local.y);
if(marked)color=vec3(.18,.24,.33);
if(focus)color+=vec3(.02,.16,.18);
float diagonal=abs(dist.x-dist.y);
if(marked)color=mix(color,vec3(.83,.9,1.),1.-smoothstep(.004,.009+aa,diagonal));
float line=focus?.022:.008;
color=mix(focus?vec3(1.,.81,.29):vec3(.92,1.,1.),color,smoothstep(line,line+aa,edge));
gl_FragColor=vec4(color,edge<line?1.:marked?.60:.87);
}`,
  });
}
function tileUnderAim() {
  let h = ray.intersectObject(editing.obj, false)[0];
  return h ? bit(...uv(editing, h.point), editing.t ? 2 : 3) : 0;
}
function buildTexture(preview) {
  let canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  let c = canvas.getContext("2d");
  let gradient = c.createLinearGradient(0, 0, 512, 512);
  gradient.addColorStop(0, preview ? "#11cdff" : "#aec8db");
  gradient.addColorStop(1, preview ? "#0072fa" : "#5c83a3");
  c.fillStyle = gradient;
  c.fillRect(0, 0, 512, 512);
  c.fillStyle = preview ? "#e0ffff44" : "#27466744";
  for (let i = 0; i < 512; i += 32) {
    c.fillRect(i, 0, 1, 512);
    c.fillRect(0, i, 512, 1);
  }
  if (!preview) {
    for (let y = 0; y < 512; y += 128) {
      c.fillStyle = "#233d57";
      c.fillRect(0, y, 512, 6);
      c.fillStyle = "#d7edfc";
      c.fillRect(0, y + 6, 512, 3);
      for (let x of [37, 475]) {
        c.fillStyle = "#24354a";
        c.beginPath();
        c.arc(x, y + 64, 6, 0, 7);
        c.fill();
      }
    }
    c.strokeStyle = "#1e354c";
    c.lineWidth = 32;
    c.strokeRect(0, 0, 512, 512);
  }
  c.strokeStyle = preview ? "#efffff" : "#93c7e1";
  c.lineWidth = preview ? 8 : 4;
  c.strokeRect(0, 0, 512, 512);
  c.strokeStyle = preview ? "#ffffff" : "#62f9ff";
  c.lineWidth = 7;
  c.setLineDash([42, 396, 42]);
  c.strokeRect(16, 16, 480, 480);
  let map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
const panelTexture = buildTexture(false),
  blueprint = buildTexture(true);
let editDir = 0;
const release = $("release");
release.checked = localStorage.release !== "false";
release.onchange = () => (localStorage.release = release.checked);
function mesh(b, style = "solid") {
  let n = b.t ? 2 : 3,
    verts = [],
    uvs = [],
    lines = [],
    grid = style === "edit",
    solid = style === "solid";
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let u = i / n,
        v = j / n,
        s = 1 / n,
        cut = hole(b, u, v);
      if (solid && cut) continue;
      let corners = [
        [u, v],
        [u + s, v],
        [u + s, v + s],
        [u, v + s],
      ];
      let surface =
        grid && b.t === 3
          ? { ...b, t: 1 }
          : grid && b.t === 2
            ? { ...b, dir: editDir }
            : b;
      let points = corners.map(([x, y]) => coord(surface, x, y));
      for (let k of b.t === 3 && !b.mask && i !== j
        ? [0, 1, 3, 1, 2, 3]
        : [0, 1, 2, 0, 2, 3]) {
        verts.push(...points[k]);
        uvs.push(
          ...(grid
            ? corners[k]
            : [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ][k]),
        );
      }
      for (let k = 0; k < 4; k++)
        lines.push(...points[k], ...points[(k + 1) % 4]);
    }
  function geom(a) {
    return new T.BufferGeometry().setAttribute(
      "position",
      new T.Float32BufferAttribute(a, 3),
    );
  }
  let obj = new T.Mesh(
    geom(verts).setAttribute("uv", new T.Float32BufferAttribute(uvs, 2)),
    grid
      ? editMaterial(n)
      : new T.MeshBasicMaterial({
          map: solid ? panelTexture : blueprint,
          side: T.DoubleSide,
          transparent: true,
          opacity: solid ? 0.94 : 0.58,
          depthWrite: solid,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        }),
  );
  if (grid) obj.renderOrder = 100;
  else
    obj.add(
      new T.LineSegments(
        geom(lines),
        new T.LineBasicMaterial({ color: solid ? 0x315776 : 0xc4ffff }),
      ),
    );
  obj.receiveShadow = solid;
  obj.castShadow = solid;
  obj.userData.b = b;
  scene.add(obj);
  return obj;
}
function dispose(m) {
  if (!m) return;
  scene.remove(m);
  m.traverse((o) => {
    o.geometry.dispose();
    o.material.dispose();
  });
}
function replace(b) {
  dispose(b.obj);
  b.obj = mesh(b, editing === b ? "edit" : "solid");
}
function put(b) {
  let k = id(b);
  if (pieces.has(k)) return pieces.get(k);
  b.originalDir = b.dir;
  b.mask = 0;
  pieces.set(k, b);
  replace(b);
  builds++;
  tone(310 + b.t * 45);
  return b;
}
function remove(b) {
  dispose(b.obj);
  pieces.delete(id(b));
}
const snap = (x) => Math.round(x / 4) * 4;
function candidate() {
  let dx = -Math.sin(yaw),
    dz = -Math.cos(yaw),
    axis = +(Math.abs(dx) > Math.abs(dz)),
    x = snap(p.x),
    z = snap(p.z),
    y = Math.max(0, Math.round(p.y / 3) * 3),
    dir = (Math.round(-yaw / (Math.PI / 2)) + rot + 40000) % 4;
  if (tool === 0) {
    let tx = !dx ? Infinity : (x + Math.sign(dx) * 2 - p.x) / dx,
      tz = !dz ? Infinity : (z + Math.sign(dz) * 2 - p.z) / dz;
    axis = +(tx < tz);
    if (axis) x += 2 * Math.sign(dx);
    else z += 2 * Math.sign(dz);
  } else {
    let dist = clamp(2.25 + pitch * 2.6, 0, 3.9);
    if (tool === 2 && p.y < 0.2 && pitch < 0) dist = Math.min(dist, 1.4);
    x = snap(p.x + dx * dist);
    z = snap(p.z + dz * dist);
    if (tool === 2) {
      let ahead =
        (x - p.x) * [0, 1, 0, -1][dir] + (z - p.z) * [-1, 0, 1, 0][dir];
      y = Math.max(0, Math.round((p.y + (ahead - 2) * 0.75) / 3) * 3);
      if (ahead < 1.6 && p.y < 0.15 && pitch > -0.65) {
        x += 4 * [0, 1, 0, -1][dir];
        z += 4 * [-1, 0, 1, 0][dir];
      }
    }
  }
  if (pitch > 0.39 && tool !== 2) y += 3;
  return { t: tool, x, y, z, axis, dir };
}
function aim() {
  cam.rotation.set(pitch, yaw, 0, "YXZ");
  let focus = p
    .clone()
    .add(new V(0.49, 1.61, 0).applyAxisAngle(new V(0, 1, 0), yaw));
  cam.position
    .copy(focus)
    .add(new V(0, 0, 3.05).applyQuaternion(cam.quaternion));
  cam.updateMatrixWorld();
  ray.setFromCamera({ x: 0, y: 0 }, cam);
}
function hit() {
  aim();
  let nearby = [];
  for (let b of pieces.values())
    if (b.obj.visible && Math.hypot(b.x - p.x, b.z - p.z, b.y - p.y) < 9)
      nearby.push(b.obj);
  return ray.intersectObjects(nearby, false).find((h) => h.distance > 2.45)
    ?.object.userData.b;
}
function finish(m) {
  if (!editing) return;
  let b = editing;
  editing = null;
  brush = null;
  if (
    m !== undefined &&
    m !== (b.t ? 15 : 511) &&
    (m !== b.mask || (b.t === 2 && editDir !== b.dir))
  ) {
    if (b.t === 2) b.dir = editDir;
    b.mask = m;
    edits++;
    tone(880);
  }
  replace(b);
}
function paint(start) {
  aim();
  let i = tileUnderAim();
  if (!i) return;
  if (start || brush === null) brush = !(mask & i);
  let next = brush ? mask | i : mask & ~i;
  if (mask !== next) {
    mask = next;
    editing.obj.material.uniforms.selection.value = mask;
  }
}
// Reset can target the gap left by an edit, even with a second piece behind it.
function reset() {
  aim();
  let b = editing,
    dist = 10;
  if (!b)
    for (let item of pieces.values()) {
      if (!item.mask || Math.abs(item.y - p.y) > 7) continue;
      let axis = item.t ? "y" : item.axis ? "x" : "z";
      let normal = new V();
      normal[axis] = 1;
      if (item.t === 2)
        normal
          .set([0, -0.75, 0, 0.75][item.dir], 1, [0.75, 0, -0.75, 0][item.dir])
          .normalize();
      let plane = new T.Plane().setFromNormalAndCoplanarPoint(
        normal,
        coord(item, 0.5, 0.5),
      );
      let q = ray.ray.intersectPlane(plane, new V());
      if (!q) continue;
      let d = q.distanceTo(cam.position);
      if (d > 2.45 && d < dist && uv(item, q).every((f) => f >= 0 && f <= 1)) {
        dist = d;
        b = item;
      }
    }
  b ??= hit();
  if (b) {
    editing = b;
    editDir = editing.originalDir;
    finish(0);
  }
}
function place() {
  put(candidate());
}
oncontextmenu = (e) => e.preventDefault();
onmousedown = (e) => {
  if (!live() || bot) return;
  if (e.button === 2 && editing) {
    editDir = editing.originalDir;
    finish(0);
    return;
  }
  if (e.button === 0) {
    held = true;
    if (editing) paint(true);
    else place();
  }
};
onmouseup = (e) => {
  if (e.button === 0) {
    if (held && editing && release.checked) finish(mask);
    held = false;
  }
};
onwheel = (e) => {
  if (live() && !bot && e.deltaY > 0) reset();
};
onmousemove = (e) => {
  if (!live() || bot) return;
  let f = $("sense").value * 0.00024;
  let steps =
    editing && held
      ? clamp(
          Math.ceil((Math.hypot(e.movementX, e.movementY) * f) / 0.045),
          1,
          32,
        )
      : 1;
  for (let i = 0; i < steps; i++) {
    yaw -= (e.movementX * f) / steps;
    pitch = clamp(pitch - (e.movementY * f) / steps, -1.46, 1.39);
    if (editing && held) paint(false);
  }
};
onkeyup = (e) => pressed.delete(e.code);
onkeydown = (e) => {
  if (e.target.tagName === "INPUT" && e.code !== "Tab" && !binding) return;
  if (e.code === "Tab") {
    e.preventDefault();
    if (!e.repeat) panel.open ? play() : menu();
    return;
  }
  if (binding) {
    e.preventDefault();
    let old = Object.keys(binds).find((k) => binds[k] === e.code);
    if (e.code !== "Escape") {
      if (old) binds[old] = binds[binding];
      binds[binding] = e.code;
    }
    binding = null;
    ui();
    return;
  }
  if (!live() || bot || e.repeat) return;
  pressed.add(e.code);
  let k = Object.keys(binds).find((k) => binds[k] === e.code);
  if (types.includes(k)) {
    finish();
    tool = types.indexOf(k);
    ui();
    if (held) place();
  }
  if (k === "Rotate") {
    if (editing?.t === 2) {
      editDir = (editDir + 1) % 4;
      replace(editing);
    } else rot = (rot + 1) % 4;
  }
  if (k === "Edit") {
    if (editing) finish(mask);
    else if ((editing = hit())) {
      editDir = editing.dir;
      mask = editing.mask;
      replace(editing);
      held = false;
    }
  }
  if (k === "Reset") reset();
  if (k === "Delete") {
    let b = editing || hit();
    finish();
    if (b) remove(b);
  }
  if (k === "Jump" && Math.abs(p.y - ground) < 0.08) vy = 8.9;
};
function respawn() {
  bot = null;
  finish();
  p.set(0, 0, 0);
  yaw = vy = ground = rot = 0;
  pitch = -0.22;
  ui();
}
function clearArena() {
  respawn();
  for (let b of pieces.values()) remove(b);
  elapsed = edits = builds = 0;
}
$("spawn").onclick = respawn;
$("clear").onclick = clearArena;
function move(dt) {
  let down = (k) => +pressed.has(binds[k]),
    step = new V(
      down("Right") - down("Left"),
      0,
      down("Back") - down("Forward"),
    )
      .normalize()
      .applyAxisAngle(new V(0, 1, 0), yaw)
      .multiplyScalar(dt * (down("Sprint") ? 8 : 6));
  walk = step.length() ? walk + dt * 13 : 0;
  let near = [];
  for (let b of pieces.values())
    if (
      Math.abs(b.x - p.x) < 3 &&
      Math.abs(b.z - p.z) < 3 &&
      Math.abs(b.y - p.y) < 4.5
    )
      near.push(b);
  for (let axis of ["x", "z"]) {
    let old = p[axis];
    p[axis] += step[axis];
    for (let b of near) {
      if (!b.t) {
        let dist = Math.abs(p[axis] - b[axis]);
        if (
          (axis === "x") !== !!b.axis ||
          dist >= 0.25 ||
          dist >= Math.abs(old - b[axis])
        )
          continue;
        let [u, v] = uv(b, p);
        for (let du of [-0.055, 0, 0.055])
          for (let dv of [0.04, 0.34, 0.62]) {
            if (
              u + du >= 0 &&
              u + du < 1 &&
              v + dv >= 0 &&
              v + dv < 1 &&
              !hole(b, u + du, v + dv)
            )
              p[axis] = old;
          }
      } else {
        let [u, v] = uv(b, p);
        if (u < 0 || v < 0 || u > 1 || v > 1 || hole(b, u, v)) continue;
        let h = b.y + height(b, u, v);
        if (h > p.y + 0.28 && h < p.y + 1.88) p[axis] = old;
      }
    }
  }
  ground = Math.max(Math.abs(p.x), Math.abs(p.z)) <= 26 ? 0 : -100;
  vy -= 23 * dt;
  let next = p.y + vy * dt;
  for (let b of near)
    if (b.t) {
      let [u, v] = uv(b, p);
      if (u < 0 || v < 0 || u > 1 || v > 1 || hole(b, u, v)) continue;
      let h = b.y + height(b, u, v);
      if (h <= p.y + 0.28) ground = Math.max(h, ground);
      else if (p.y + 1.88 <= h && next + 1.88 >= h) {
        next = h - 1.88;
        vy = 0;
      }
    }
  if (next <= ground) {
    next = ground;
    vy = 0;
  }
  p.y = next;
  if (p.y < -10) respawn();
}
$("auth").onsubmit = async (e) => {
  e.preventDefault();
  let r = await fetch("owner.js", {
    headers: { Authorization: "Bearer " + $("token").value },
  });
  $("token").value = "";
  if (!r.ok) {
    $("token").placeholder = "Invalid owner key";
    return;
  }
  let url = URL.createObjectURL(await r.blob());
  owner = (await import(url)).default;
  URL.revokeObjectURL(url);
  $("auth").hidden = true;
  $("auth").style.display = "none";
  $("owner").hidden = false;
};
$("speed").oninput = (e) => {
  if (owner) {
    rate = e.target.value / 10;
    $("scale").textContent = rate.toFixed(1) + "×";
    ui();
  }
};
$("auto").onclick = () => {
  if (!owner) return;
  if (
    !bot &&
    pieces.size &&
    !confirm(
      "Start auto-freebuild in a fresh arena? Current builds will be cleared.",
    )
  )
    return;
  if (bot) bot = null;
  else {
    clearArena();
    bot = owner({
      p,
      put,
      cut(b, m) {
        b.mask = m;
        replace(b);
        edits++;
      },
      select(i) {
        tool = i;
        ui();
      },
    });
  }
  ui();
  play();
};
let last = performance.now();
function frame(now) {
  if (!live() && now - last < 200) {
    requestAnimationFrame(frame);
    return;
  }
  let dt = Math.min(0.1, (now - last) / 1000) * rate;
  last = now;
  if (live()) {
    elapsed += dt;
    if (bot) {
      [yaw, pitch] = bot(dt);
      walk += dt * 13;
      ground = p.y;
    } else {
      for (let t = dt; t > 0; t -= 0.008) move(Math.min(t, 0.008));
      if (held && !editing) place();
    }
  }
  hero.rotation.y = yaw;
  aim();
  let b = candidate(),
    key = editing || bot || pieces.has(id(b)) ? null : id(b) + b.dir;
  if (key !== previewKey) {
    dispose(ghost);
    ghost = key ? mesh({ ...b, mask: 0 }, "preview") : null;
    previewKey = key;
  }
  // Fade panels between the third-person camera and its focus.
  for (let piece of pieces.values()) {
    let obj = piece.obj;
    obj.visible = Math.hypot(piece.x - p.x, piece.z - p.z, piece.y - p.y) < 110;
    if (!obj.visible || editing === piece) continue;
    let close =
      Math.abs(piece.x - p.x) < 6 &&
      Math.abs(piece.z - p.z) < 6 &&
      Math.abs(piece.y - p.y) < 6;
    let fade = close && ray.intersectObject(obj, false)[0]?.distance < 2.7;
    obj.material.opacity = fade ? 0.09 : 0.94;
    obj.material.depthWrite = !fade;
    obj.children[0].visible = !fade;
  }
  if (editing) {
    let uniforms = editing.obj.material.uniforms;
    uniforms.hover.value = tileUnderAim();
    if (held && uniforms.hover.value) paint(false);
  }
  let aimed = live() && !editing && !bot && hit();
  $("target").textContent = aimed
    ? label("Edit") + "   EDIT " + types[aimed.t].toUpperCase()
    : "";
  let tip = !live()
    ? "Click to play   •   WASD to move"
    : editing
      ? types[editing.t] +
        "   •   " +
        (editing.t === 3 ? "Raise corners" : "Drag tiles") +
        (editing.t === 2 ? "   •   " + label("Rotate") + " rotate" : "") +
        "   •   " +
        (release.checked ? "Release" : label("Edit")) +
        " to confirm   •   RMB reset"
      : bot
        ? "Tab   •   Auto controls"
        : "";
  $("tip").hidden = !tip;
  $("tip").textContent = tip;
  $("count").textContent = builds;
  $("edits").textContent = edits;
  $("timer").textContent =
    Math.floor(elapsed / 60) +
    ":" +
    String(Math.floor(elapsed % 60)).padStart(2, "0");
  let dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"],
    d = Math.round((-yaw * 4) / Math.PI);
  $("bearing").textContent = [-2, -1, 0, 1, 2]
    .map((i) => dirs[(((d + i) % 8) + 8) % 8])
    .join("   ·   ");
  draw(walk, ground);
  requestAnimationFrame(frame);
}
respawn();
requestAnimationFrame(frame);

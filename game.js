import {
  facing,
  snap,
  clamp,
  rampHeight,
  rampStroke,
  rotateRamp,
  reverseRamp,
  targetPiece,
  tileCenter,
  DX,
  DZ,
  reach,
} from "./builds.js";
import * as T from "./three.module.js";
import {
  hero,
  cam,
  draw,
  scene,
  renderer,
  gesture,
  playerHeight,
} from "./scene.js";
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
    Flip: "KeyB",
    Delete: "KeyX",
    Jump: "Space",
    Forward: "KeyW",
    Left: "KeyA",
    Back: "KeyS",
    Right: "KeyD",
    Sprint: "ShiftLeft",
    Reset: "KeyG",
  };
const savedBinds = JSON.parse(localStorage.binds || "{}");
let binds = { ...defaults, ...savedBinds },
  binding,
  tool = 2,
  yaw = 0,
  pitch = -0.26,
  rot = 0,
  vy = 0,
  ground = 0,
  elapsed = 0,
  builds = 0,
  edits = 0,
  held = false,
  editing,
  mask = 0,
  brush,
  ghost,
  previewKey,
  pilotPreview,
  bot,
  owner,
  rate = 1;
// Older profiles may already use B for another action.
if (!savedBinds.Flip && Object.values(savedBinds).includes(defaults.Flip)) {
  binds.Flip =
    Object.values(defaults).find(
      (code) => !Object.values(savedBinds).includes(code),
    ) ?? "KeyT";
}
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
  $("bindHint").textContent = binding
    ? "Press a key or mouse button for " + binding + ". Esc cancels."
    : "Click a bind, then press a key, middle, right or side button.";
  $("keys").replaceChildren();
  for (let k in binds) {
    let b = document.createElement("button");
    b.dataset.action = k;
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
  $("tips").innerHTML = ["Edit", "Rotate", "Flip", "Delete"]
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
  binding = null;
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
  // The lock event can arrive after the first inputs on resume.
  if (live()) return;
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

const bit = (u, v, n) =>
  1 <<
  (clamp(Math.floor(u * n), 0, n - 1) + n * clamp(Math.floor(v * n), 0, n - 1));
function height(b, u, v, tile) {
  if (b.t === 1) return 0;
  if (b.t === 3 && !b.mask) return 3 * Math.min(u, v, 1 - u, 1 - v);
  if (b.t === 2) return rampHeight(b, u, v, tile);
  let [a, c, d, e] = [1, 2, 4, 8].map((i) => (b.mask & i ? 3 : 0));
  return v < u
    ? a * (1 - u) + c * (u - v) + e * v
    : a * (1 - v) + d * (v - u) + e * u;
}
// Three- and six-tile corner selections produce a single slanted edge.
// The same plane clips the triangles and the player's collision samples.
function cornerPlane(b) {
  if (b.t !== 0) return;
  return cornerCuts.get(b.mask);
}
const cornerCuts = new Map();
for (const sx of [1, -1])
  for (const sy of [1, -1])
    for (const length of [2, 3]) {
      let bits = 0;
      for (let y = 0; y < length; y++)
        for (let x = 0; x < length - y; x++) {
          bits |= 1 << ((sx === 1 ? x : 2 - x) + 3 * (sy === 1 ? y : 2 - y));
        }
      cornerCuts.set(
        bits,
        (u, v) => (sx === 1 ? u : 1 - u) + (sy === 1 ? v : 1 - v) - length / 3,
      );
    }
function hole(b, u, v) {
  const plane = cornerPlane(b);
  if (plane) return plane(u, v) < 0;
  return b.t < 3 && b.mask & bit(u, v, b.t ? 2 : 3);
}
function coord(b, u, v, tile) {
  if (!b.t)
    return new V(
      b.x + (b.axis ? 0 : u - 0.5) * 4,
      b.y + 3 * v,
      b.z + (b.axis ? u - 0.5 : 0) * 4,
    );
  return new V(b.x + 4 * u - 2, b.y + height(b, u, v, tile), b.z + 4 * v - 2);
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
      arrow: {
        value: [
          new T.Vector2(),
          new T.Vector2(),
          new T.Vector2(),
          new T.Vector2(),
        ],
      },
      segments: { value: 0 },
    },
    vertexShader: `varying vec2 tileUV;
void main(){tileUV=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 tileUV;
uniform float size,selection,hover;
uniform vec2 arrow[4];
uniform int segments;
float arrowDistance(vec2 a,vec2 b){
  vec2 d=b-a;
  return length(tileUV-a-d*clamp(dot(tileUV-a,d)/dot(d,d),0.,1.));
}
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
// The cross marks the two full-width drag zones.
if(segments>0 && min(abs(tileUV.x-.5),abs(tileUV.y-.5))<.16)
  color=mix(color,vec3(.38,.85,1.),.22);
float diagonal=abs(dist.x-dist.y);
if(marked && segments==0)color=mix(color,vec3(.83,.9,1.),1.-smoothstep(.004,.009+aa,diagonal));
float line=focus?.022:.008;
color=mix(focus?vec3(1.,.81,.29):vec3(.92,1.,1.),color,smoothstep(line,line+aa,edge));
gl_FragColor=vec4(color,edge<line?1.:marked?.60:.87);
for(int i=0;i<3;i++){
  if(i>=segments)break;
  vec2 a=arrow[i], b=arrow[i+1];
  float distanceToPath=arrowDistance(a,b);
  if(i==segments-1){
    vec2 back=normalize(a-b)*.08,wing=vec2(-back.y,back.x)*.85;
    distanceToPath=min(distanceToPath,min(arrowDistance(b,b+back+wing),arrowDistance(b,b+back-wing)));
  }
  if(distanceToPath<.017)gl_FragColor=vec4(1.,.86,.29,1.);
}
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
let rampDraft, stroke;
function showRampDraft(draft) {
  rampDraft = draft;
  mask = draft.mask;
  const uniforms = editing.obj.material.uniforms;
  uniforms.selection.value = mask;
  let points;
  if (draft.path) points = draft.path.map(tileCenter);
  else {
    const lane = [0, 1, 2, 3].filter((i) => !(mask & (1 << i)));
    const center = lane
      .map(tileCenter)
      .reduce(
        ([x, y], [u, v]) => [x + u / lane.length, y + v / lane.length],
        [0, 0],
      );
    points = [-0.33, 0.33].map((t) => [
      center[0] + t * DX[draft.dir],
      center[1] + t * DZ[draft.dir],
    ]);
  }
  points.forEach(([u, v], i) => uniforms.arrow.value[i].set(u, v));
  uniforms.segments.value = points.length - 1;
}
function startEdit(b) {
  editing = b;
  mask = b.mask;
  held = false;
  replace(b);
  if (b.t === 2) showRampDraft({ dir: b.dir, mask: b.mask, path: b.path });
}
function resetEdit(b) {
  if (!b) return;
  editing = b;
  if (b.t === 2) rampDraft = { dir: b.originalDir, mask: 0, path: undefined };
  finish(0);
}

const release = $("release");
release.checked = localStorage.release !== "false";
release.onchange = () => (localStorage.release = release.checked);
// Only the surface shading animates. The mesh and collision are ready instantly.
function animate(b, kind) {
  gesture(kind);
  b.effect = { progress: { value: 0 }, kind };
}
function buildShading(material, effect) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.progress = effect.progress;
    shader.uniforms.recut = { value: effect.kind === "edit" ? 1 : 0 };
    shader.vertexShader =
      "attribute vec2 panelUV; varying vec2 buildUV;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nbuildUV=panelUV;",
      );
    shader.fragmentShader =
      "varying vec2 buildUV; uniform float progress, recut;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      #include <map_fragment>
      float band = (buildUV.y*.80 + buildUV.x*.20);
      float delta = progress*1.24-band;
      vec3 energy=mix(vec3(.025,.56,1.),vec3(.05,1.,.77),recut);
      diffuseColor.rgb=mix(energy,diffuseColor.rgb,smoothstep(.0,.22,delta));
      diffuseColor.rgb+=vec3(.72)*(1.-smoothstep(.0,.05,abs(delta)));
      diffuseColor.a*=mix(.42,1.,smoothstep(-.03,.10,delta));`,
      );
  };
}
function mesh(b, style = "solid") {
  let n = b.t ? 2 : 3,
    verts = [],
    panelUV = [],
    uvs = [],
    lines = [],
    grid = style === "edit",
    solid = style === "solid";
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let u = i / n,
        v = j / n,
        s = 1 / n,
        cut = hole(b, u + s / 2, v + s / 2);
      const plane = solid && cornerPlane(b);
      if (solid && cut && !plane) continue;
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
            ? { ...b, path: undefined }
            : b;
      let points = corners.map(([x, y]) => coord(surface, x, y, i + j * n));
      const boundary = [0, 1, 2, 3].filter(
        (k) => !plane || plane(...corners[k]) >= -1e-6,
      );
      if (boundary.length < 3) continue;
      const indices =
        boundary.length === 3
          ? boundary
          : b.t === 3 && !b.mask && i !== j
            ? [0, 1, 3, 1, 2, 3]
            : [0, 1, 2, 0, 2, 3];
      for (const k of indices) {
        verts.push(...points[k]);
        panelUV.push(...corners[k]);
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
      boundary.forEach((k, i) =>
        lines.push(
          ...points[k],
          ...points[boundary[(i + 1) % boundary.length]],
        ),
      );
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
  if (solid) {
    obj.geometry.setAttribute(
      "panelUV",
      new T.Float32BufferAttribute(panelUV, 2),
    );
    if (b.effect) buildShading(obj.material, b.effect);
  }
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
  animate(b, "place");
  replace(b);
  builds++;
  tone(310 + b.t * 45);
  return b;
}
function remove(b) {
  dispose(b.obj);
  pieces.delete(id(b));
}
function candidate() {
  return targetPiece(p, yaw, pitch, tool, rot);
}
const shoulder = 0.57,
  eye = 1.5,
  boom = 3.44;
function aim() {
  cam.rotation.set(pitch, yaw, 0, "YXZ");
  let focus = p
    .clone()
    .add(new V(shoulder, eye, 0).applyAxisAngle(new V(0, 1, 0), yaw));
  cam.position
    .copy(focus)
    .add(new V(0, 0, boom).applyQuaternion(cam.quaternion));
  cam.updateMatrixWorld();
  ray.setFromCamera({ x: 0, y: 0 }, cam);
}
function hit() {
  aim();
  let nearby = [];
  for (let b of pieces.values())
    if (b.obj.visible && Math.hypot(b.x - p.x, b.z - p.z, b.y - p.y) < 9)
      nearby.push(b.obj);
  return ray
    .intersectObjects(nearby, false)
    .find((h) => h.distance > boom - 0.6 && h.distance <= reach + boom)?.object
    .userData.b;
}
function applyEdit(b, m, ramp) {
  if (m === (b.t ? 15 : 511)) return false;
  const changedRamp =
    b.t === 2 && (b.dir !== ramp.dir || String(b.path) !== String(ramp.path));
  if (m === b.mask && !changedRamp) return false;
  if (b.t === 2) {
    const [u, v] = uv(b, p);
    const onSlope =
      u >= 0 &&
      u <= 1 &&
      v >= 0 &&
      v <= 1 &&
      !hole(b, u, v) &&
      Math.abs(p.y - b.y - height(b, u, v)) < 0.08;
    Object.assign(b, ramp);
    // A flip through the player's legs must leave the feet on the new
    // surface. A newly opened lane or a slope above the head allows a drop.
    if (onSlope && !hole(b, u, v)) {
      const top = b.y + height(b, u, v);
      if (top > p.y && top < p.y + playerHeight) {
        p.y = ground = top;
        vy = 0;
      }
    }
  }
  b.mask = m;
  edits++;
  tone(880);
  animate(b, "edit");
  return true;
}
function finish(m) {
  if (!editing) return;
  const b = editing;
  editing = null;
  brush = null;
  stroke = null;
  if (m !== undefined) applyEdit(b, m, rampDraft);
  replace(b);
}
function paint(start) {
  aim();
  if (editing.t === 2) {
    const point = ray.intersectObject(editing.obj, false)[0]?.point;
    if (!point) return;
    if (start || !stroke) stroke = { initialDir: rampDraft.dir };
    showRampDraft(rampStroke(stroke, ...uv(editing, point), stroke.initialDir));
    return;
  }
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
    dist = reach + boom;
  if (!b)
    for (let item of pieces.values()) {
      if (
        (!item.mask && !item.path && item.dir === item.originalDir) ||
        Math.abs(item.y - p.y) > 7
      )
        continue;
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
      if (
        d > boom - 0.6 &&
        d < dist &&
        uv(item, q).every((f) => f >= 0 && f <= 1)
      ) {
        dist = d;
        b = item;
      }
    }
  b ??= hit();
  resetEdit(b);
}
function place() {
  put(candidate());
}
function assignBinding(code) {
  if (code !== "Escape") {
    const conflict = Object.keys(binds).find(
      (action) => binds[action] === code,
    );
    if (conflict) binds[conflict] = binds[binding];
    binds[binding] = code;
  }
  binding = null;
  ui();
}
function selectPiece(index) {
  if (tool === index) return;
  tool = index;
  gesture("equip");
  for (const [i, slot] of [...$("bar").children].entries())
    slot.classList.toggle("on", i === tool);
}
function actionDown(code) {
  if (!live() || pressed.has(code)) return;
  if (bot && Object.values(binds).includes(code)) stopPilot();
  if (bot) return;
  pressed.add(code);
  const action = Object.keys(binds).find((k) => binds[k] === code);
  if (types.includes(action)) {
    finish();
    selectPiece(types.indexOf(action));
    if (held) place();
  }
  if (action === "Rotate") {
    if (editing?.t === 2) showRampDraft(rotateRamp(rampDraft));
    else rot = (rot + 1) % 4;
  }
  if (action === "Flip") {
    const b = editing || hit();
    if (editing?.t === 2) showRampDraft(reverseRamp(rampDraft));
    else if (b?.t === 2) {
      applyEdit(b, b.mask, reverseRamp(b));
      replace(b);
    } else if (!editing) {
      selectPiece(2);
      rot = (rot + 2) % 4;
    }
  }
  if (action === "Edit") {
    if (editing) finish(mask);
    else {
      const b = hit();
      if (b) startEdit(b);
    }
  }
  if (action === "Reset") reset();
  if (action === "Delete") {
    const b = editing || hit();
    finish();
    if (b) {
      remove(b);
      gesture("edit");
      tone(185);
    }
  }
  if (action === "Jump" && Math.abs(p.y - ground) < 0.08 && vy <= 0) vy = 8.9;
}
oncontextmenu = (e) => e.preventDefault();
const mouseCodes = ["", "Mouse3", "Mouse2", "Mouse4", "Mouse5"];
onmousedown = (e) => {
  const code = mouseCodes[e.button];
  if (binding && code) {
    e.preventDefault();
    assignBinding(code);
    return;
  }
  if (!live()) return;
  if (bot) stopPilot();
  e.preventDefault();
  if (e.button === 2 && editing) {
    held = false;
    resetEdit(editing);
  } else if (e.button === 0) {
    held = true;
    if (editing) paint(true);
    else place();
  } else if (code) actionDown(code);
};
onmouseup = (e) => {
  if (e.button === 0) {
    if (held && editing && release.checked) finish(mask);
    held = false;
  } else {
    if (live() || panel.open) e.preventDefault();
    pressed.delete(mouseCodes[e.button]);
  }
};
onauxclick = (e) => {
  if (live() || panel.open) e.preventDefault();
};
onwheel = (e) => {
  if (live() && e.deltaY > 0) {
    if (bot) stopPilot();
    reset();
  }
};
onmousemove = (e) => {
  if (!live() || bot) return;
  let f = $("sense").value * 0.00024;
  let steps = held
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
    else if (held) place();
  }
};
onkeyup = (e) => pressed.delete(e.code);
onkeydown = (e) => {
  if (binding) {
    e.preventDefault();
    if (!e.repeat && e.code !== "Tab") assignBinding(e.code);
    return;
  }
  if (e.code === "Tab") {
    e.preventDefault();
    if (!e.repeat) panel.open ? play() : menu();
    return;
  }
  if (live() && !e.repeat) {
    if (Object.values(binds).includes(e.code)) e.preventDefault();
    actionDown(e.code);
  }
};
function respawn() {
  bot = null;
  finish();
  p.set(0, 0, 0);
  hero.rotation.y = yaw = vy = ground = rot = 0;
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
function move(dt, step) {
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
          for (let dv of [0.04, 0.34, (playerHeight - 0.04) / 3]) {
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
        if (h > p.y + 0.28 && h < p.y + playerHeight) p[axis] = old;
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
      else if (p.y + playerHeight <= h && next + playerHeight >= h) {
        next = h - playerHeight;
        vy = 0;
      }
    }
  if (next <= ground || (vy < 0 && p.y - ground < 0.06 && p.y >= ground)) {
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
function stopPilot() {
  if (bot && editing) finish();
  bot = null;
  pressed.clear();
  held = false;
  ui();
}
function startPilot() {
  finish();
  held = false;
  pressed.clear();
  pilotPreview = null;
  bot = owner({
    p,
    yaw,
    pitch,
    facing,
    shoulder,
    eye,
    coord,
    cursor: {
      aimAt(horizontal, vertical) {
        yaw = horizontal;
        pitch = vertical;
        aim();
      },
      acquire(b) {
        if (hit() !== b) return false;
        selectPiece(b.t);
        startEdit(b);
        return true;
      },
      paintTile(index) {
        if (!editing || tileUnderAim() !== 1 << index) return false;
        paint(true);
        return true;
      },
      confirm() {
        finish(mask);
      },
      reset() {
        if (editing) resetEdit(editing);
      },
      cancel() {
        finish();
      },
    },
    DX,
    DZ,
    snap,
    get: (b) => pieces.get(id(b)),
    height,
    uv,
    hole,
    place(b) {
      if (
        pieces.has(id(b)) ||
        Math.hypot(b.x - p.x, b.z - p.z, b.y - p.y) > reach
      )
        return;
      selectPiece(b.t);
      put(b);
    },
  });
  ui();
}
$("auto").onclick = () => {
  if (!owner) return;
  if (bot) stopPilot();
  else startPilot();
  play();
};
function simulate(dt) {
  const down = (k) => +pressed.has(binds[k]);
  let velocity;
  if (bot) {
    const decision = bot(dt, ground);
    pilotPreview = decision.preview;
    if (pilotPreview) selectPiece(pilotPreview.t);
    yaw = decision.yaw;
    pitch = decision.pitch;
    if (decision.jump && vy === 0 && p.y <= ground + 0.05) vy = 7.6;
    velocity = new V(decision.x, 0, decision.z);
  } else {
    velocity = new V(
      down("Right") - down("Left"),
      0,
      down("Back") - down("Forward"),
    )
      .normalize()
      .applyAxisAngle(new V(0, 1, 0), yaw)
      .multiplyScalar(down("Sprint") ? 8 : 6);
  }
  move(dt, velocity.multiplyScalar(dt));
  if (held && !editing && !bot) place();
}
let last = performance.now();
function frame(now) {
  if (!live() && now - last < 200) {
    requestAnimationFrame(frame);
    return;
  }
  let dt = Math.min(0.1, (now - last) / 1000) * rate;
  last = now;
  const previous = p.clone();
  if (!live()) dt = 0;
  elapsed += dt;
  for (let t = dt; t > 0; t -= 0.008) simulate(Math.min(t, 0.008));
  const velocity = p
    .clone()
    .sub(previous)
    .multiplyScalar(dt ? 1 / dt : 0);
  velocity.y = 0;
  velocity.applyAxisAngle(new V(0, 1, 0), -yaw);
  // Follow the reticle with the body, keeping fast edit flicks in the upper body.
  const turn = yaw - hero.rotation.y;
  hero.rotation.y +=
    Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 16));
  aim();
  const b = bot ? pilotPreview : candidate();
  const key =
    !b || editing || pieces.has(id(b)) ? null : id(b) + ":" + b.t + ":" + b.dir;
  if (key !== previewKey) {
    dispose(ghost);
    ghost = key ? mesh({ ...b, mask: 0 }, "preview") : null;
    previewKey = key;
  }
  // Fade panels between the third-person camera and its focus.
  for (let piece of pieces.values()) {
    let obj = piece.obj;
    obj.visible = Math.hypot(piece.x - p.x, piece.z - p.z, piece.y - p.y) < 110;
    if (piece.effect) {
      const effect = piece.effect;
      if (live())
        effect.progress.value = Math.min(
          1,
          effect.progress.value + dt * (effect.kind === "edit" ? 6 : 3.7),
        );
      if (effect.progress.value === 1) piece.effect = null;
    }
    if (!obj.visible || editing === piece) continue;
    let close =
      Math.abs(piece.x - p.x) < 6 &&
      Math.abs(piece.z - p.z) < 6 &&
      Math.abs(piece.y - p.y) < 6;
    let fade =
      close && ray.intersectObject(obj, false)[0]?.distance < boom - 0.29;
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
  $("cross").classList.toggle("editing", !!editing);
  let tip = !live()
    ? "Click to play   •   WASD to move"
    : bot
      ? ""
      : editing
        ? types[editing.t] +
          "   •   " +
          (editing.t === 2
            ? "Drag uphill  •  " +
              label("Flip") +
              " flip  •  " +
              label("Rotate") +
              " rotate"
            : editing.t === 3
              ? "Raise corners"
              : "Drag tiles") +
          "   •   " +
          (release.checked ? "Release" : label("Edit")) +
          " to confirm   •   RMB reset"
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
  draw({
    dt,
    ground,
    speed: velocity.length(),
    sideways: velocity.x / 8,
    forward: -velocity.z,
    pitch,
    editing: !!editing,
  });
  requestAnimationFrame(frame);
}
respawn();
requestAnimationFrame(frame);

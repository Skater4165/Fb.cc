import {
  facing,
  snap,
  clamp,
  bit,
  panels,
  pointAt,
  validEdit,
  height,
  hole,
  uv,
  uphill,
  rampStroke,
  rotateRamp,
  reverseRamp,
  targetPiece,
  tileCenter,
  DX,
  DZ,
  reach,
} from "./builds.js";
import { createStructure } from "./support.js";
import { createMotion } from "./movement.js";
import * as T from "./three.module.js";
import {
  hero,
  cam,
  draw,
  scene,
  renderer,
  equipment,
  playerHeight,
} from "./scene.js";
const $ = (id) => document.getElementById(id),
  V = T.Vector3,
  p = hero.position,
  ray = new T.Raycaster(),
  pieces = new Map(),
  structure = createStructure(),
  motion = createMotion(p, pieces, playerHeight),
  pressed = new Set();
const pickaxe = 4,
  types = ["Wall", "Floor", "Ramp", "Cone", "Pickaxe"],
  defaults = {
    Wall: "KeyQ",
    Floor: "KeyC",
    Ramp: "KeyE",
    Cone: "KeyV",
    Pickaxe: "Digit1",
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
    Crouch: "KeyZ",
    Reset: "KeyG",
  };
const savedBinds = JSON.parse(localStorage.binds || "{}");
let binds = { ...defaults, ...savedBinds },
  binding,
  tool = 2,
  yaw = 0,
  pitch = -0.26,
  rot = 0,
  elapsed = 0,
  builds = 0,
  edits = 0,
  held = false,
  editing,
  mask = 0,
  brush,
  ghost,
  previewKey,
  notice = "",
  noticeUntil = 0,
  pilotPreview,
  pilotHeading,
  bot,
  owner,
  rate = 1;
// Preserve older bind profiles if a newly added default is already taken.
for (const action of ["Flip", "Crouch", "Pickaxe"]) {
  if (
    !savedBinds[action] &&
    Object.values(savedBinds).includes(defaults[action])
  ) {
    const used = new Set(Object.values(binds));
    binds[action] = [
      ...Object.values(defaults),
      ..."TYUIOPHJKNM".split("").map((k) => "Key" + k),
    ].find((code) => !used.has(code));
  }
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
  "M6 39L26 18 30 22 10 43ZM11 6L24 8 39 21 43 36 33 25 21 14Z",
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
  $("hud").classList.toggle("piloting", !!bot);
  const speed = rate === 1 ? "" : rate.toFixed(1) + "×";
  $("brand").querySelector("small").textContent = bot
    ? ("Auto-freebuild " + speed).trim()
    : "Freebuild";
  $("mode").textContent = bot ? "" : speed;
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

function coord(b, u, v, tile) {
  return new V(...pointAt(b, u, v, tile));
}
// The edit surface stays intact while dragging, including over existing holes.
// UV coordinates use the same world-space axes as collision and tile selection.
function editMaterial(n) {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    uniforms: {
      size: { value: n },
      selection: { value: mask },
      invalid: { value: false },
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
uniform bool invalid;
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
if(marked)color=invalid ? vec3(.92,.1,.12) : vec3(.18,.24,.33);
if(focus)color+=vec3(.02,.16,.18);
// The cross marks the two full-width drag zones.
if(segments>0) {
  float rail = min(abs(tileUV.x-.5),abs(tileUV.y-.5));
  if(rail<.16) color=mix(color,vec3(.38,.85,1.),.32);
  if(abs(rail-.16)<.003) color=vec3(.7,.94,1.);
}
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
let rampDraft, stroke, draftMesh, draftKey;
function previewShape() {
  const ramp = editing.t === 2 ? rampDraft : null;
  const key = [mask, ramp?.dir, ramp?.path].join(":");
  if (key === draftKey) return;
  dispose(draftMesh);
  draftMesh = mask === 15 ? null : mesh({ ...editing, ...ramp, mask }, "draft");
  draftKey = key;
}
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
  previewShape();
}
const editPoint = new T.Vector2(),
  editCenter = new V(),
  inverseView = new T.Quaternion();
function startEdit(b) {
  editPoint.set(0.5, 0.5);
  editCenter.set(b.x, b.y + (b.t ? 0 : 1.5), b.z);
  equipment.trigger("open");
  editing = b;
  mask = b.mask;
  held = false;
  replace(b);
  if (b.t === 3) previewShape();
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
function animate(b, kind, origin) {
  equipment.trigger(kind);
  b.effect = {
    progress: { value: 0 },
    kind,
    origin: origin?.clone() ?? new T.Vector2(0.5, 0.5),
  };
}
function buildShading(material, effect) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.progress = effect.progress;
    shader.uniforms.recut = {
      value: effect.kind === "place" ? 0 : effect.kind === "edit" ? 1 : 2,
    };
    shader.uniforms.editOrigin = { value: effect.origin };
    shader.vertexShader =
      "attribute vec2 panelUV; varying vec2 buildUV;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nbuildUV=panelUV;",
      );
    shader.fragmentShader =
      "varying vec2 buildUV; uniform vec2 editOrigin; uniform float progress, recut;\n" +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
      #include <map_fragment>
      if (progress < 1.) {
        float band = buildUV.y*.80 + buildUV.x*.20;
        vec3 energy = vec3(.025,.56,1.);
        if (recut > .5) {
          // Expand from the end of the stroke, or close in on reset.
          float radius = length(max(editOrigin, vec2(1.)-editOrigin));
          float ring = distance(buildUV,editOrigin)/radius;
          band = recut < 1.5 ? ring : 1.-ring;
          energy = recut < 1.5 ? vec3(.05,1.,.77) : vec3(1.,.54,.13);
        }
        float delta = progress*1.24-band;
        diffuseColor.rgb=mix(energy,diffuseColor.rgb,smoothstep(.0,.22,delta));
        diffuseColor.rgb+=vec3(.72)*(1.-smoothstep(.0,.05,abs(delta)));
        diffuseColor.a*=mix(.42,1.,smoothstep(-.03,.10,delta));
      }`,
      );
  };
}
function mesh(b, style = "solid") {
  const draft = style === "draft";
  let n = b.t ? 2 : 3,
    verts = [],
    panelUV = [],
    uvs = [],
    lines = [],
    grid = style === "edit",
    solid = style === "solid";
  // Ramps and cones paint on a flat footprint. Keep the actual slope
  // for physics and the draft, independent of this pointer target.
  const surface = grid && b.t >= 2 ? { ...b, t: 1 } : b;
  for (const { corners, points, boundary, indices, diagonal } of panels(
    surface,
    grid,
  )) {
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
    // Split each cone quadrant along its corner-to-center diagonal.
    // Outline the crease only where the two triangles are non-coplanar.
    if (
      b.t === 3 &&
      Math.abs(points[0][1] + points[2][1] - points[1][1] - points[3][1]) > 1e-5
    ) {
      const k = diagonal;
      lines.push(...points[k], ...points[k + 2]);
    }
    boundary.forEach((k, i) =>
      lines.push(...points[k], ...points[boundary[(i + 1) % boundary.length]]),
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
          opacity: solid ? 0.94 : draft ? 0.18 : 0.58,
          depthWrite: solid,
          polygonOffset: true,
          polygonOffsetFactor: b.y === 0 ? -1 : 1,
          polygonOffsetUnits: b.y === 0 ? -1 : 1,
        }),
  );
  if (grid) obj.renderOrder = 100;
  else
    obj.add(
      new T.LineSegments(
        geom(lines),
        new T.LineBasicMaterial({
          color: solid ? 0x315776 : 0xc4ffff,
          transparent: draft,
          opacity: draft ? 0.85 : 1,
        }),
      ),
    );
  if (draft) {
    obj.renderOrder = 90;
    obj.children[0].renderOrder = 101;
  }
  if (b.t === 3 && !grid) {
    obj.geometry.computeVertexNormals();
    const normals = obj.geometry.getAttribute("normal");
    const colors = [];
    for (let i = 0; i < normals.count; i++) {
      const strength = 0.83 + 0.21 * normals.getX(i) - 0.17 * normals.getZ(i);
      colors.push(strength, strength, strength);
    }
    obj.geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    obj.material.vertexColors = true;
  }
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
  if (!pieces.has(id(b))) return;
  dispose(b.obj);
  b.obj = mesh(b, editing === b ? "edit" : "solid");
}
function put(b) {
  let k = id(b);
  if (pieces.has(k)) return pieces.get(k);
  b.originalDir = b.dir;
  b.mask = 0;
  if (!structure.add(b)) return;
  pieces.set(k, b);
  motion.changed(b);
  animate(b, "place");
  replace(b);
  builds++;
  tone(310 + b.t * 45);
  return b;
}
function notify(text) {
  notice = text;
  noticeUntil = performance.now() + 850;
}
function discard(b) {
  dispose(b.obj);
  pieces.delete(id(b));
}
function reconnect(b, deleting = false) {
  if (deleting) discard(b);
  const dropped = structure.change(b, deleting);
  for (const part of dropped) discard(part);
  if (dropped.length) {
    tone(124);
    if (!bot)
      notify(
        dropped.length +
          " unsupported " +
          (dropped.length === 1 ? "piece" : "pieces") +
          " removed",
      );
  }
}
function candidate() {
  return targetPiece(p, yaw, pitch, tool, rot, motion.support, motion.falling, {
    shoulder,
    eye: eye - motion.crouch * 0.56,
    body: motion.bodyHeight,
    get: (b) => pieces.get(id(b)),
  });
}
const shoulder = 0.57,
  eye = 1.5,
  boom = 3.44;
function aim() {
  cam.rotation.set(pitch, yaw, 0, "YXZ");
  let focus = p
    .clone()
    .add(
      new V(shoulder, eye - motion.crouch * 0.56, 0).applyAxisAngle(
        new V(0, 1, 0),
        yaw,
      ),
    );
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
  const solid = ray
    .intersectObjects(nearby, false)
    .find((h) => h.distance > boom - 0.6 && h.distance <= reach + boom);
  // Sight through an opening first (for chained edits). When nothing is
  // behind it, let the player reselect the piece through its missing tile.
  return solid?.object.userData.b ?? editedTarget();
}
function applyEdit(b, m, ramp, origin) {
  if (!validEdit(b.t, m, ramp)) {
    if (!bot) notify("Invalid " + types[b.t].toLowerCase() + " edit");
    return false;
  }
  const changedRamp =
    b.t === 2 && (b.dir !== ramp.dir || String(b.path) !== String(ramp.path));
  if (m === b.mask && !changedRamp) return false;
  if (b.t === 2) Object.assign(b, ramp);
  b.mask = m;
  reconnect(b);
  if (pieces.has(id(b))) motion.changed(b);
  edits++;
  tone(880);
  const restored =
    m === 0 && (b.t !== 2 || (!b.path && b.dir === b.originalDir));
  if (restored) animate(b, "reset");
  else animate(b, "edit", origin);
  return true;
}
function finish(m) {
  if (!editing) return;
  const b = editing;
  editing = null;
  brush = null;
  stroke = null;
  dispose(draftMesh);
  draftMesh = draftKey = null;
  const changed = m !== undefined && applyEdit(b, m, rampDraft, editPoint);
  replace(b);
  return changed;
}
function paint(start) {
  aim();
  if (start) {
    stroke = null;
    brush = null;
  }
  const point = ray.intersectObject(editing.obj, false)[0]?.point;
  if (!point) return;
  const [u, v] = uv(editing, point);
  editPoint.set(u, v);
  // Keep the surface effect in grid space. The stylus follows the drag as
  // seen through the camera, even behind a wall or below an overhead floor.
  point
    .sub(editCenter)
    .applyQuaternion(inverseView.copy(cam.quaternion).invert());
  equipment.trace(
    clamp(0.5 + point.x / 4, 0, 1),
    clamp(0.5 + point.y / (editing.t ? 4 : 3), 0, 1),
  );
  if (editing.t === 2) {
    if (start || !stroke) stroke = { initialDir: rampDraft.dir };
    showRampDraft(rampStroke(stroke, u, v, stroke.initialDir));
    return;
  }
  // A diagonal cone stroke may briefly graze a third quadrant while
  // crossing the center seam. Leave a small dead zone for that transition.
  if (editing.t === 3 && !start && Math.hypot(u - 0.5, v - 0.5) < 0.055) return;
  const i = bit(u, v, editing.t ? 2 : 3);
  if (start || brush === null) brush = !(mask & i);
  let next = brush ? mask | i : mask & ~i;
  if (mask !== next) {
    mask = next;
    editing.obj.material.uniforms.selection.value = mask;
    if (editing.t === 3) previewShape();
  }
}
// Reset can target the gap left by an edit, even with a second piece behind it.
function editedTarget() {
  let nearest,
    dist = reach + boom;
  for (const item of pieces.values()) {
    if (
      (!item.mask && !item.path && item.dir === item.originalDir) ||
      Math.hypot(item.x - p.x, item.y - p.y, item.z - p.z) > 9
    )
      continue;
    // Hit the true folded surface before considering the intact footprint.
    const face = ray
      .intersectObject(item.obj, false)
      .find((h) => h.distance > boom - 0.6);
    if (face && face.distance < dist) {
      nearest = item;
      dist = face.distance;
    }
    const axis = item.t ? "y" : item.axis ? "x" : "z";
    const normal = new V();
    normal[axis] = 1;
    const plane = new T.Plane(normal, -item[axis]);
    const q = ray.ray.intersectPlane(plane, new V());
    if (!q) continue;
    const d = q.distanceTo(cam.position);
    if (
      d > boom - 0.6 &&
      d < dist &&
      uv(item, q).every((f) => f >= 0 && f <= 1)
    ) {
      nearest = item;
      dist = d;
    }
  }
  return nearest;
}
function reset() {
  aim();
  resetEdit(editing ?? editedTarget());
}
function place() {
  if (tool !== pickaxe) put(candidate());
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
function selectTool(index) {
  if (tool === index) return;
  tool = index;
  if (tool !== pickaxe) equipment.trigger("equip");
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
    selectTool(types.indexOf(action));
    if (tool === pickaxe) held = false;
    else if (held) place();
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
      selectTool(2);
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
      reconnect(b, true);
      equipment.trigger(tool === pickaxe ? "swing" : "edit");
      tone(185);
    }
  }
  if (action === "Jump") motion.jump();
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
    if (!editing && tool === pickaxe) {
      equipment.trigger("swing");
      return;
    }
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
// Sample the same swept reticle for mouse input and the pilot, even on
// frames where the view crosses several grid lines before the next render.
function turnView(dx, dy, dragging) {
  const steps = dragging
    ? clamp(Math.ceil(Math.hypot(dx, dy) / 0.036), 1, 64)
    : 1;
  for (let i = 0; i < steps; i++) {
    yaw += dx / steps;
    pitch = clamp(pitch + dy / steps, -1.46, 1.43);
    if (dragging && editing) paint(false);
    else if (dragging) place();
  }
}
onmousemove = (e) => {
  if (!live() || bot) return;
  const f = $("sense").value * 0.00024;
  turnView(-e.movementX * f, -e.movementY * f, held);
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
  motion.reset();
  equipment.clear(tool === pickaxe);
  hero.rotation.y = yaw = rot = 0;
  pitch = -0.22;
  ui();
}
function clearArena() {
  respawn();
  structure.clear();
  for (let b of pieces.values()) discard(b);
  noticeUntil = 0;
  elapsed = edits = builds = 0;
}
$("spawn").onclick = respawn;
$("clear").onclick = clearArena;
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
  pilotHeading = yaw;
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
        selectTool(b.t);
        startEdit(b);
        return true;
      },
      drag(start, horizontal, vertical) {
        if (!editing) return 0;
        if (start) paint(true);
        else turnView(horizontal - yaw, vertical - pitch, true);
        return mask;
      },
      confirm() {
        return finish(mask);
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
    validEdit,
    uphill,
    supported: structure.supported,
    retainsContact: structure.retainsContact,
    place(b) {
      if (
        pieces.has(id(b)) ||
        Math.hypot(b.x - p.x, b.z - p.z, b.y - p.y) > reach
      )
        return;
      selectTool(b.t);
      return !!put(b);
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
    const decision = bot(dt, motion.ground);
    pilotPreview = decision.preview;
    pilotHeading = (-decision.heading * Math.PI) / 2;
    if (pilotPreview) selectTool(pilotPreview.t);
    else if (decision.drawPickaxe && !editing) selectTool(pickaxe);
    yaw = decision.yaw;
    pitch = decision.pitch;
    if (decision.jump) motion.jump();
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
  motion.step(dt, velocity, !!bot, !bot && !!down("Crouch"));
  if (p.y < -10) respawn();
  if (held && !editing && !bot) place();
  equipment.step(dt, tool === pickaxe, !!editing);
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
  // During fast edits the pilot plants its feet along the route. A
  // bounded upper-body twist follows the camera independently.
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const facingGoal = bot
    ? pilotHeading + 0.3 * clamp(wrap(yaw - pilotHeading), -1.3, 1.3)
    : yaw;
  const turn =
    wrap(facingGoal - hero.rotation.y) * (1 - Math.exp(-dt * (bot ? 12 : 16)));
  hero.rotation.y += bot ? clamp(turn, -dt * 8, dt * 8) : turn;
  const twist = clamp(wrap(yaw - hero.rotation.y), -0.95, 0.95);
  velocity.applyAxisAngle(new V(0, 1, 0), -hero.rotation.y);
  aim();
  const b = bot ? pilotPreview : tool === pickaxe ? null : candidate();
  const preview = b && !editing && !pieces.has(id(b));
  const blocked = preview && !structure.supported(b);
  const key = preview ? [id(b), b.t, b.dir, blocked].join(":") : null;
  if (key !== previewKey) {
    dispose(ghost);
    ghost = key ? mesh({ ...b, mask: 0 }, "preview") : null;
    if (blocked) {
      ghost.material.map = null;
      ghost.material.color.setHex(0xf23e48);
      ghost.material.opacity = 0.36;
      ghost.children[0].material.color.setHex(0xff7882);
    }
    previewKey = key;
  }
  let phasing = false;
  // Fade panels between the third-person camera and its focus.
  for (let piece of pieces.values()) {
    let obj = piece.obj;
    obj.visible = Math.hypot(piece.x - p.x, piece.z - p.z, piece.y - p.y) < 110;
    if (piece.effect) {
      const effect = piece.effect;
      if (live())
        effect.progress.value = Math.min(
          1,
          effect.progress.value + dt * (effect.kind === "place" ? 3.7 : 6),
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
    phasing ||= piece.phased;
    obj.material.opacity = piece.phased ? 0.26 : fade ? 0.09 : 0.94;
    obj.material.depthWrite = !fade && !piece.phased;
    obj.children[0].visible = !fade || piece.phased;
    if (obj.userData.phased !== piece.phased) {
      obj.userData.phased = piece.phased;
      obj.material.color.setHex(piece.phased ? 0xffbb57 : 0xffffff);
      obj.children[0].material.color.setHex(piece.phased ? 0xffc04f : 0x315776);
    }
  }
  if (editing) {
    let uniforms = editing.obj.material.uniforms;
    uniforms.hover.value = tileUnderAim();
    if (held && uniforms.hover.value) paint(false);
    uniforms.invalid.value = !bot && !validEdit(editing.t, mask, rampDraft);
  }
  $("phase").hidden = !live() || !phasing;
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
            ? (editing.obj.material.uniforms.hover.value
                ? "Drag on base"
                : "Aim at the flat grid") +
              "  •  " +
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
  if (live() && !bot) {
    if (editing?.obj.material.uniforms.invalid.value)
      tip = "Invalid edit  •  Keep selecting or reset";
    else if (!editing && now < noticeUntil) tip = notice;
    else if (!editing && blocked) tip = "Needs support";
  }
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
    ground: motion.ground,
    crouch: motion.crouch,
    sliding: motion.sliding,
    twist,
    speed: velocity.length(),
    sideways: velocity.x / 8,
    forward: -velocity.z,
    pitch,
  });
  requestAnimationFrame(frame);
}
respawn();
requestAnimationFrame(frame);

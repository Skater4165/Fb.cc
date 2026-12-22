import * as T from "./three.module.js";
export const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(50, 1, 0.04, 600),
  renderer = new T.WebGLRenderer({ antialias: true });
document.body.append(renderer.domElement);
const gl = renderer.getContext(),
  debug = gl.getExtension("WEBGL_debug_renderer_info");
const software =
  debug &&
  /swiftshader|llvmpipe|software/i.test(
    gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
  );

onresize = () => {
  cam.aspect = innerWidth / innerHeight;
  // Frame a horizontal 80-degree view at 16:9. Preserve vertical room
  // for overhead and downward edits on narrower displays.
  cam.fov = T.MathUtils.radToDeg(
    2 *
      Math.atan(
        Math.tan(T.MathUtils.degToRad(40)) /
          Math.min(16 / 9, Math.max(1.42, cam.aspect)),
      ),
  );
  cam.updateProjectionMatrix();
  renderer.setPixelRatio(
    Math.min(devicePixelRatio, software ? Math.min(1, 720 / innerWidth) : 1.6),
  );
  renderer.setSize(innerWidth, innerHeight);
};
onresize();
scene.fog = new T.FogExp2(0xaddafa, 0.0074);
scene.add(new T.HemisphereLight(0xfffaff, 0x8297c0, 1.48));
const sun = new T.DirectionalLight(0xffe4b5, 2.15);
sun.position.set(40, 65, -30);
scene.add(sun, sun.target);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = software ? T.BasicShadowMap : T.PCFSoftShadowMap;
sun.castShadow = true;
sun.shadow.mapSize.setScalar(software ? 512 : 1024);
Object.assign(sun.shadow.camera, {
  left: -8,
  right: 8,
  top: 8,
  bottom: -8,
  near: 20,
  far: 120,
});
sun.shadow.normalBias = 0.018;
sun.shadow.bias = -0.0003;
const rim = new T.DirectionalLight(0x87dcff, 1.35);
rim.position.set(-3, 2, 2);
scene.add(rim);

const sky = new T.Mesh(
  new T.SphereGeometry(460, 48, 32),
  new T.ShaderMaterial({
    side: T.BackSide,
    vertexShader:
      "varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 v;void main(){
vec3 d=normalize(v);float s=length(d-normalize(vec3(.66,.23,-1.)));
vec3 c=mix(vec3(1.,.84,.72),vec3(.22,.64,.97),smoothstep(-.05,.32,d.y));
c=mix(c,vec3(.045,.2,.62),smoothstep(.25,.94,d.y));
c+=vec3(.92,.48,.13)*exp(-s*6.)+vec3(.86)*(1.-smoothstep(.05,.055,s));
gl_FragColor=vec4(c,1.);}`,
  }),
);
scene.add(sky);
const cube = new T.BoxGeometry(1, 1, 1, 4, 4, 4),
  ball = new T.SphereGeometry(1, 10, 7),
  peak = new T.ConeGeometry(1, 1, 7),
  mats = new Map();
// Round armor edges while retaining flat panels.
const pos = cube.attributes.position;
for (let i = 0; i < pos.count; i++) {
  let v = new T.Vector3().fromBufferAttribute(pos, i);
  for (let axis of ["x", "y", "z"])
    if (Math.abs(v[axis]) === 0.25) v[axis] *= 1.5;
  let inner = v.clone().clampScalar(-0.375, 0.375);
  let n = v.sub(inner).normalize();
  cube.attributes.normal.setXYZ(i, ...n);
  pos.setXYZ(i, ...inner.addScaledVector(n, 0.125));
}
const helmet = new T.SphereGeometry(1, 36, 24);
export function box(parent, c, x, y, z, w, h, l, g = cube) {
  if (!mats.has(c))
    mats.set(
      c,
      new T.MeshStandardMaterial({
        color: c,
        roughness: 0.42,
        metalness: 0.18,
        emissive: c === 0x00dcff ? c : 0,
      }),
    );
  let a = new T.Mesh(
    parent !== terrain && g === ball ? helmet : g,
    mats.get(c),
  );
  if (parent !== terrain && parent !== scene) {
    a.castShadow = true;
    a.receiveShadow = true;
  }
  a.scale.set(w, h, l);
  a.position.set(x, y, z);
  parent.add(a);
  return a;
}
let seed = 87;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// Irregular snow lines and staggered ridges give the horizon depth.
const terrain = new T.Group(),
  mountains = [],
  tints = [];
function facet(a, b, c) {
  let normal = new T.Vector3()
    .subVectors(b, a)
    .cross(new T.Vector3().subVectors(c, a))
    .normalize();
  if (normal.y < 0) normal.negate();
  let shade = 0.78 + 0.22 * normal.dot(sun.position.clone().normalize());
  let snow = (a.y + b.y + c.y) / 3 > 12 + 5 * rnd() && normal.y > 0.48;
  let color = new T.Color(snow ? 0xfff6ef : 0x556ba3).multiplyScalar(
    shade * (0.88 + rnd() * 0.22),
  );
  for (let point of [a, b, c]) {
    mountains.push(...point);
    tints.push(...color);
  }
}
for (let i = 0; i < 46; i++) {
  let a = i * 2.4,
    r = 103 + rnd() * 65,
    x = Math.sin(a) * r,
    z = Math.cos(a) * r,
    h = 13 + rnd() * 27;
  let last;
  for (let j = 0; j <= 6; j++) {
    let ring = [];
    for (let k = 0; k < 14; k++) {
      let theta = (k * Math.PI) / 7,
        radius = j * (5.8 + 2 * Math.sin(k * 4) + rnd() * 2);
      ring.push(
        new T.Vector3(
          x + Math.cos(theta) * radius + j * 1.4,
          h - ((h + 20) * j) / 6 + (j ? rnd() * 6 : 0),
          z + Math.sin(theta) * radius,
        ),
      );
    }
    if (last)
      for (let k = 0; k < 14; k++) {
        let next = (k + 1) % 14;
        facet(last[k], ring[k], ring[next]);
        if (j > 1) facet(last[k], ring[next], last[next]);
      }
    last = ring;
  }
}
const ridge = new T.BufferGeometry();
ridge.setAttribute("position", new T.Float32BufferAttribute(mountains, 3));
ridge.setAttribute("color", new T.Float32BufferAttribute(tints, 3));
scene.add(
  new T.Mesh(
    ridge,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide }),
  ),
);
for (let i = 0; i < 28; i++) {
  let a = i * 2.4,
    r = 52 + rnd() * 35,
    x = Math.sin(a) * r,
    z = Math.cos(a) * r,
    y = -12 + rnd() * 14;
  box(terrain, 0x276780, x, y - 22, z, 24, 22, 21, ball);
  box(terrain, 0x4c997e, x, y - 6, z, 18, 7, 16, ball);
  for (let j = 0; j < 24; j++) {
    let u = rnd() * 21 - 10,
      v = rnd() * 18 - 9,
      h = 2 + rnd() * 6;
    for (let t = 0; t < 2; t++)
      box(
        terrain,
        j % 2 ? 0x145864 : 0x247672,
        x + u,
        y + h * (0.16 + 0.36 * t) - (u * u + v * v) * 0.014,
        z + v,
        h * (0.27 - t * 0.06),
        h * 0.86,
        h * (0.27 - t * 0.06),
        peak,
      );
  }
}
for (let i = 0; i < 28; i++) {
  let a = rnd() * 6.28,
    y = 23 + rnd() * 45;
  for (let j = 0; j < 7; j++)
    box(
      terrain,
      0xffffff,
      Math.sin(a) * 137 + rnd() * 28,
      y,
      Math.cos(a) * 137,
      6 + rnd() * 10,
      2 + rnd() * 6,
      7,
      ball,
    );
}
for (let g of [peak, ball]) {
  let items = terrain.children.filter((o) => o.geometry === g),
    mesh = new T.InstancedMesh(
      g,
      g === ball
        ? new T.MeshLambertMaterial({ emissive: 0x302b36 })
        : new T.MeshLambertMaterial({ flatShading: true }),
      items.length,
    );
  items.forEach((o, i) => {
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, o.material.color);
  });
  scene.add(mesh);
}
box(scene, 0x34b8d1, 0, -16, 0, 550, 0.2, 550);
const tex = document.createElement("canvas");
tex.width = tex.height = 512;
let ctx = tex.getContext("2d");
const gradient = ctx.createLinearGradient(0, 0, 512, 512);
gradient.addColorStop(0, "#54718e");
gradient.addColorStop(1, "#354e6c");
ctx.fillStyle = gradient;
ctx.fillRect(0, 0, 512, 512);
for (let i = 0; i < 15000; i++) {
  ctx.fillStyle = i % 2 ? "#ffffff09" : "#0000000a";
  ctx.fillRect(rnd() * 512, rnd() * 512, 2, 2);
}
ctx.strokeStyle = "#accded38";
for (let i = 0; i < 512; i += 64)
  for (let j = 0; j < 512; j += 64) ctx.strokeRect(i, j, 64, 64);
ctx.translate(256, 256);
for (let i = 0; i < 4; i++) {
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = "#1b2e46";
  ctx.fillRect(-256, -256, 512, 6);
  ctx.fillStyle = "#8ba7bc";
  ctx.fillRect(-250, -250, 500, 2);
  ctx.fillStyle = "#263952";
  ctx.fillRect(-58, -249, 116, 11);
  ctx.fillStyle = "#89fafa";
  ctx.fillRect(-41, -246, 82, 4);
  ctx.strokeStyle = "#b2dcf7";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-242, -210);
  ctx.lineTo(-242, -242);
  ctx.lineTo(-210, -242);
  ctx.stroke();
  ctx.fillStyle = "#253e55";
  ctx.beginPath();
  ctx.arc(-227, -227, 5, 0, 7);
  ctx.fill();
  ctx.fillStyle = "#8baec6";
  ctx.fillRect(-2, -13, 4, 13);
}
const map = new T.CanvasTexture(tex);
map.colorSpace = T.SRGBColorSpace;
map.wrapS = map.wrapT = T.RepeatWrapping;
map.repeat.set(13, 13);
map.anisotropy = 8;
const pad = new T.Mesh(
  new T.PlaneGeometry(52, 52),
  software
    ? new T.MeshLambertMaterial({ map })
    : new T.MeshStandardMaterial({ map, roughness: 0.58, metalness: 0.26 }),
);
pad.receiveShadow = true;
pad.rotation.x = -Math.PI / 2;
scene.add(pad);
box(scene, 0x172e46, 0, -0.56, 0, 52, 1.1, 52);
for (let i of [-26, 26]) {
  box(scene, 0x37eeff, i, 0.02, 0, 0.08, 0.06, 52);
  box(scene, 0x37eeff, 0, 0.02, i, 52, 0.06, 0.08);
}
export const hero = new T.Group();
scene.add(hero);
const scale = 0.84;
hero.scale.setScalar(scale);
export const playerHeight = 1.68 * scale;
const suit = 0x152139,
  carbon = 0x0d1428,
  trim = 0x425975,
  ivory = 0xe2eef4,
  amber = 0xff5612,
  glow = 0x00dcff,
  skin = 0x99533c,
  hair = 0x241a28;
const body = joint(hero, 0, 0.82, 0),
  torso = joint(body, 0, 0.1, 0);
function joint(parent, x, y, z) {
  const pivot = new T.Group();
  pivot.position.set(x, y, z);
  parent.add(pivot);
  return pivot;
}
function oval(parent, color, x, y, z, width, height, depth) {
  return box(parent, color, x, y, z, width / 2, height / 2, depth / 2, ball);
}
// Cross sections from the bottom up describe tailored clothing and tapered limbs.
function profile(parent, color, sections) {
  const vertices = [],
    indices = [],
    sides = 16;
  sections.forEach(([y, width, depth, z = 0], row) => {
    for (let i = 0; i < sides; i++) {
      const a = (i * 2 * Math.PI) / sides;
      vertices.push(
        width * 0.5 * Math.sin(a),
        y,
        z + depth * 0.5 * Math.cos(a),
      );
      if (row) {
        const a = (row - 1) * sides + i,
          b = (row - 1) * sides + ((i + 1) % sides);
        indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  });
  const top = (sections.length - 1) * sides;
  for (let i = 1; i < sides - 1; i++)
    indices.push(0, i + 1, i, top, top + i, top + i + 1);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return box(parent, color, 0, 0, 0, 1, 1, 1, geo);
}
oval(body, suit, 0, 0.012, 0, 0.323, 0.224, 0.234);
profile(torso, suit, [
  [-0.055, 0.292, 0.2],
  [0.053, 0.236, 0.17],
  [0.2, 0.305, 0.203],
  [0.32, 0.38, 0.222, -0.012],
  [0.395, 0.395, 0.19],
  [0.445, 0.17, 0.125],
]);
profile(torso, carbon, [
  [-0.075, 0.325, 0.225],
  [-0.024, 0.316, 0.216],
]);
for (let side of [-1, 1]) {
  box(
    torso,
    trim,
    side * 0.119,
    -0.048,
    0.078,
    0.074,
    0.066,
    0.046,
  ).rotation.y = side * 0.5;
  box(
    torso,
    ivory,
    side * 0.112,
    0.256,
    0.076,
    0.042,
    0.268,
    0.021,
  ).rotation.z = -side * 0.32;
  box(
    torso,
    amber,
    side * 0.082,
    0.125,
    0.072,
    0.028,
    0.143,
    0.023,
  ).rotation.z = -side * 0.25;
}
box(torso, carbon, 0, 0.274, 0.108, 0.162, 0.19, 0.043);
for (let side of [-1, 1])
  box(torso, glow, 0.024 * side, 0.29, 0.133, 0.016, 0.096, 0.008).rotation.z =
    side * 0.55;
box(torso, ivory, 0, 0.215, 0.134, 0.075, 0.008, 0.006);
oval(torso, skin, 0, 0.455, 0, 0.113, 0.192, 0.12);
oval(torso, amber, 0, 0.418, 0, 0.26, 0.098, 0.197);
const scarf = joint(torso, -0.05, 0.417, 0.077);
box(scarf, amber, 0, -0.148, 0, 0.083, 0.32, 0.017);
box(scarf, ivory, 0, -0.255, 0.012, 0.084, 0.019, 0.005);
const head = joint(torso, 0, 0.476, -0.012);
oval(head, skin, 0, 0.135, -0.01, 0.181, 0.235, 0.208);
oval(head, skin, 0, 0.086, -0.04, 0.147, 0.151, 0.153);
oval(head, hair, 0, 0.17, 0.015, 0.205, 0.213, 0.225);
oval(head, hair, 0, 0.134, 0.067, 0.173, 0.158, 0.116);
for (let s of [-1, 1]) {
  oval(head, skin, 0.088 * s, 0.109, 0, 0.038, 0.063, 0.04);
  oval(head, carbon, 0.101 * s, 0.12, 0.006, 0.032, 0.078, 0.067);
  oval(head, glow, 0.117 * s, 0.119, 0.005, 0.007, 0.043, 0.038);
  oval(head, hair, 0.088 * s, 0.174, -0.027, 0.038, 0.131, 0.079).rotation.x =
    0.43;
  oval(head, carbon, 0.039 * s, 0.13, -0.106, 0.029, 0.009, 0.01);
}
oval(head, amber, 0, 0.222, 0.108, 0.116, 0.103, 0.083);
const tail = joint(head, 0, 0.22, 0.125);
profile(tail, hair, [
  [-0.301, 0.015, 0.015, 0.047],
  [-0.217, 0.074, 0.059, 0.066],
  [-0.105, 0.116, 0.087, 0.071],
  [-0.019, 0.105, 0.104, 0.045],
  [0.034, 0.071, 0.077, 0.012],
]);
const limbs = [];
for (let s of [-1, 1]) {
  const thigh = joint(body, 0.088 * s, 0, 0),
    shin = joint(thigh, 0, -0.38, 0);
  profile(thigh, suit, [
    [-0.385, 0.11, 0.109],
    [-0.29, 0.13, 0.144],
    [-0.128, 0.164, 0.19],
    [0.009, 0.155, 0.176],
  ]);
  profile(thigh, s === 1 ? amber : trim, [
    [-0.21, 0.153, 0.172],
    [-0.17, 0.164, 0.184],
  ]);
  box(thigh, carbon, s * 0.073, -0.17, 0.008, 0.047, 0.143, 0.106);
  oval(shin, carbon, 0, 0, 0, 0.116, 0.141, 0.136);
  profile(shin, carbon, [
    [-0.361, 0.079, 0.094],
    [-0.272, 0.087, 0.109],
    [-0.145, 0.121, 0.155, 0.011],
    [-0.039, 0.109, 0.124],
  ]);
  box(shin, trim, 0, -0.136, 0.077, 0.052, 0.166, 0.024);
  box(shin, glow, 0, -0.13, 0.09, 0.014, 0.097, 0.009);
  const foot = joint(shin, 0, -0.348, 0);
  oval(foot, ivory, 0, -0.024, -0.044, 0.121, 0.109, 0.228);
  box(foot, carbon, 0, -0.07, -0.046, 0.124, 0.04, 0.239);
  box(foot, amber, 0, -0.024, 0.067, 0.097, 0.041, 0.024);
  const arm = joint(torso, s * 0.203, 0.355, 0),
    elbow = joint(arm, 0, -0.264, 0),
    hand = joint(elbow, 0, -0.238, 0);
  profile(arm, suit, [
    [-0.26, 0.084, 0.088],
    [-0.114, 0.115, 0.127],
    [0.003, 0.107, 0.128],
  ]);
  oval(arm, s < 0 ? ivory : amber, 0, -0.015, 0, 0.137, 0.138, 0.151);
  profile(arm, skin, [
    [-0.27, 0.082, 0.094],
    [-0.171, 0.104, 0.11],
  ]);
  oval(elbow, skin, 0, 0, 0, 0.088, 0.096, 0.101);
  profile(elbow, carbon, [
    [-0.233, 0.066, 0.071],
    [-0.18, 0.086, 0.092],
    [-0.064, 0.104, 0.114],
    [-0.02, 0.09, 0.092],
  ]);
  box(elbow, ivory, 0, -0.108, 0.042, 0.085, 0.139, 0.027);
  box(elbow, amber, 0, -0.185, 0, 0.094, 0.024, 0.098);
  oval(hand, carbon, 0, -0.042, 0, 0.082, 0.118, 0.093);
  limbs.push({ s, thigh, shin, foot, arm, elbow, hand });
}
const plan = joint(limbs[0].hand, 0, -0.049, 0);
box(plan, 0x116ad6, 0, -0.065, 0, 0.39, 0.284, 0.009);
for (let i = -2; i <= 2; i++) {
  box(plan, 0x84f7ff, i * 0.078, -0.065, 0.006, 0.004, 0.28, 0.003);
  box(plan, 0x84f7ff, 0, -0.065 + i * 0.054, 0.006, 0.38, 0.004, 0.003);
}
box(limbs[1].hand, amber, 0, -0.045, 0, 0.024, 0.023, 0.255);
box(limbs[1].hand, glow, 0, -0.045, 0.14, 0.018, 0.018, 0.04);
const shadow = new T.Mesh(
  new T.CircleGeometry(0.26, 24),
  new T.MeshBasicMaterial({ color: 0x001124, transparent: true, opacity: 0.3 }),
);
shadow.rotation.x = -Math.PI / 2;
scene.add(shadow);
let cycle = 0,
  stride = 0,
  strafe = 0,
  clock = 0,
  air = 0,
  landing = 0,
  wasAirborne = false,
  slide = 0,
  action,
  pose = 0;
export function gesture(name) {
  action = name;
  pose = 1;
}
export function draw({
  dt,
  ground,
  speed,
  sideways,
  forward,
  pitch,
  editing,
  crouch,
  sliding,
  twist,
}) {
  sun.target.position.copy(hero.position);
  sun.position.copy(hero.position).add(new T.Vector3(40, 65, -30));
  sky.position.copy(cam.position);
  clock += dt;
  const airborne = hero.position.y > ground + 0.09;
  if (wasAirborne && !airborne) landing = 1;
  wasAirborne = airborne;
  const blend = 1 - Math.exp(-dt * 17);
  stride += (Math.min(1, speed / 6) - stride) * blend;
  // Carry the weight shift through a change of direction while the
  // shoulders keep following the reticle independently of the hips.
  strafe += (sideways - strafe) * (1 - Math.exp(-dt * 12));
  air += (Number(airborne) - air) * blend;
  cycle += (forward < -0.1 ? -1 : 1) * dt * (8 + speed * 1.37);
  pose = Math.max(0, pose - dt * 4.4);
  const reach = Math.sin(Math.PI * pose),
    writing = action === "edit" ? reach : 0;
  slide += (Number(sliding) - slide) * blend;
  const run = stride * (1 - air) * (1 - slide),
    swing = Math.sin(cycle) * run;
  const compression = 0.105 * Math.sin(landing * Math.PI);
  landing = Math.max(0, landing - 4.3 * dt);
  body.position.y =
    0.82 -
    0.45 * crouch +
    0.029 * run * Math.abs(Math.sin(cycle)) +
    0.005 * Math.sin(3 * clock) -
    compression;
  const hipTurn = -0.48 * strafe * (1 - slide);
  body.position.x = 0.045 * strafe - 0.024 * Math.cos(cycle) * run;
  body.rotation.y = hipTurn - 0.16 * swing + 0.32 * slide;
  torso.rotation.set(
    -0.17 * run - 0.08 * air - 0.6 * compression - 0.56 * crouch + 0.76 * slide,
    0.29 * swing - 0.34 * reach + 0.55 * twist - 0.8 * hipTurn,
    -0.19 * strafe,
  );
  head.rotation.set(
    0.48 * pitch + 0.12 * run + 0.38 * crouch - 0.65 * slide,
    -0.16 * swing + 0.45 * twist,
    0.09 * strafe,
  );
  scarf.rotation.set(
    -0.32 - 0.58 * stride - 0.13 * Math.sin(clock * 6),
    0,
    -0.44 - 0.13 * swing,
  );
  tail.rotation.x =
    -0.14 - 0.41 * stride - 0.16 * Math.sin(cycle * 2) * run - 0.24 * air;
  for (const { s, thigh, shin, foot, arm, elbow, hand } of limbs) {
    const phase = s * Math.sin(cycle);
    const knee =
      0.12 +
      run * (0.22 + Math.max(0, -s * Math.cos(cycle)) * 0.93) +
      air * (s < 0 ? 0.8 : 1.12) +
      compression * 7;
    thigh.rotation.x =
      0.07 +
      run * (0.3 + phase * (0.74 - 0.32 * Math.abs(strafe))) +
      air * (s < 0 ? 1.17 : 0.25) +
      compression * 4;
    thigh.rotation.z = 0.044 * s + strafe * (0.13 + 0.28 * phase * run);
    foot.rotation.z = -thigh.rotation.z * (1 - air);
    // Fold the leg at both joints so the boot stays near the ground.
    thigh.rotation.x += (1.2 + phase * run * 0.23 - thigh.rotation.x) * crouch;
    shin.rotation.x = -knee + (knee - 2.35) * crouch;
    if (s > 0) {
      thigh.rotation.x += 0.2 * slide;
      shin.rotation.x += 2.16 * slide;
    }
    foot.rotation.x =
      -(0.67 + 0.33 * crouch) * shin.rotation.x - thigh.rotation.x - 0.27 * air;
    arm.rotation.z = s * (0.13 + 0.05 * run + 0.37 * air + 0.18 * reach);
    arm.rotation.x =
      0.22 -
      0.42 * swing * s +
      0.16 * air +
      (s > 0 ? 0.85 : 0.26) * reach +
      0.35 * Number(editing);
    elbow.rotation.x =
      1.13 + 0.24 * run + 0.16 * air + (s < 0 ? 0.43 : -0.37) * reach;
    hand.rotation.y = s * writing * 0.74;
  }
  plan.rotation.set(-0.62 + reach * 0.37, -0.46, 0.18 - 0.23 * swing);
  shadow.position.copy(hero.position);
  shadow.position.y = ground + 0.022;
  shadow.material.opacity = 0.28 * (1 - air);
  renderer.render(scene, cam);
}

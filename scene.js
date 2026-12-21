import * as T from "./three.module.js";
export const scene = new T.Scene(),
  cam = new T.PerspectiveCamera(69, 1, 0.04, 600),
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
const white = 0xeaf4ff,
  dark = 0x172036,
  orange = 0xff5409,
  blue = 0x00dcff;
box(hero, dark, 0, 1.09, 0, 0.52, 0.67, 0.34);
box(hero, white, 0, 1.22, 0, 0.65, 0.41, 0.39);
box(hero, dark, 0, 1.18, 0.23, 0.44, 0.54, 0.18);
box(hero, 0x445372, 0, 1.18, 0.33, 0.34, 0.4, 0.06);
for (let i of [-1, 1])
  box(hero, blue, i * 0.058, 1.19, 0.37, 0.049, 0.19, 0.02).rotation.z =
    i * 0.55;
box(hero, dark, 0, 1.74, 0.266, 0.4, 0.16, 0.14);
box(hero, blue, 0, 1.74, 0.339, 0.26, 0.032, 0.014);
for (let i of [-1, 1]) {
  box(hero, dark, 0.316 * i, 1.71, 0, 0.09, 0.23, 0.21);
  box(hero, blue, 0.364 * i, 1.71, 0, 0.018, 0.085, 0.075);
  box(hero, orange, 0.415 * i, 1.26, 0.132, 0.15, 0.055, 0.05);
  box(hero, 0x536584, i * 0.12, 1.05, 0.369, 0.054, 0.035, 0.018);
}
box(hero, white, 0, 1.727, 0, 0.34, 0.35, 0.33, ball);
box(hero, dark, 0, 1.705, -0.03, 0.355, 0.19, 0.338, ball);
box(hero, orange, 0, 1.47, 0, 0.41, 0.105, 0.34, ball);
const scarf = box(hero, orange, -0.31, 1.23, 0.32, 0.15, 0.68, 0.051);
scarf.rotation.z = -0.38;
const legs = [];
for (let s of [-1, 1]) {
  box(hero, orange, s * 0.334, 1.71, 0, 0.055, 0.13, 0.15);
  let leg = new T.Group();
  legs.push(leg);
  hero.add(leg);
  leg.position.set(0.161 * s, 0.83, 0);
  box(leg, dark, 0, -0.35, 0, 0.24, 0.74, 0.27);
  box(leg, white, 0, -0.56, 0, 0.25, 0.28, 0.28);
  box(leg, dark, 0, -0.75, -0.05, 0.27, 0.16, 0.4);
  box(leg, orange, 0, -0.67, 0, 0.26, 0.06, 0.3);
  box(hero, white, s * 0.405, 1.27, 0, 0.155, 0.18, 0.19, ball);
  box(hero, dark, s * 0.42, 1.12, -0.05, 0.19, 0.36, 0.22).rotation.x = 0.4;
  box(hero, white, s * 0.42, 1.07, -0.29, 0.2, 0.19, 0.39).rotation.x = 0.36;
  box(hero, dark, s * 0.42, 1.16, -0.52, 0.19, 0.2, 0.18);
}
const plan = box(hero, 0x1277eb, -0.35, 1.32, -0.61, 0.66, 0.48, 0.025);
plan.rotation.x = -0.47;
for (let i = -2; i < 3; i++)
  box(plan, 0x71faff, i * 0.18, 0, 0.55, 0.01, 0.93, 0.15);
box(hero, orange, 0.42, 1.28, -0.53, 0.04, 0.48, 0.04).rotation.z = -0.48;
const shadow = new T.Mesh(
  new T.CircleGeometry(0.48, 32),
  new T.MeshBasicMaterial({
    color: 0x001124,
    transparent: true,
    opacity: 0.32,
  }),
);
shadow.rotation.x = -Math.PI / 2;
scene.add(shadow);
export function draw(walk, ground) {
  sun.target.position.copy(hero.position);
  sun.position.copy(hero.position).add(new T.Vector3(40, 65, -30));
  sky.position.copy(cam.position);
  legs.forEach((l, i) => (l.rotation.x = (i ? 1 : -1) * Math.sin(walk) * 0.68));
  scarf.rotation.x = -0.21 - Math.abs(Math.sin(walk)) * 0.4;
  shadow.position.copy(hero.position);
  shadow.position.y = ground + 0.022;
  renderer.render(scene, cam);
}

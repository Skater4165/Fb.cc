import * as T from "./three.module.js";

const carbon = 0x121f35,
  steel = 0x405679,
  white = 0xe3edf4,
  orange = 0xff611d,
  cyan = 0x00dcff;
const { smoothstep, lerp } = T.MathUtils;

function blueprint(parent, joint, box) {
  const sheet = joint(parent, 0, -0.045, 0);
  sheet.name = "Blueprint";
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 256;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#0860c1";
  pen.fillRect(0, 0, 384, 256);
  pen.strokeStyle = "#52bffd";
  for (let i = 0; i <= 384; i += 24) {
    pen.beginPath();
    pen.moveTo(i, 0);
    pen.lineTo(i, 256);
    pen.moveTo(0, i);
    pen.lineTo(384, i);
    pen.stroke();
  }
  pen.lineWidth = 5;
  pen.strokeStyle = "#d1faff";
  pen.strokeRect(8, 8, 368, 240);
  pen.strokeRect(42, 44, 202, 160);
  pen.strokeRect(42, 44, 100, 75);
  pen.strokeRect(278, 44, 62, 76);
  pen.fillStyle = pen.strokeStyle;
  for (const y of [150, 172, 194]) pen.fillRect(278, y, 62, 5);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const page = new T.Mesh(
    new T.PlaneGeometry(0.49, 0.326),
    new T.MeshBasicMaterial({ map, side: T.DoubleSide }),
  );
  page.position.x = -0.15;
  sheet.add(page);
  for (const x of [-0.394, 0.094])
    box(sheet, 0x93e6ff, x, 0, 0, 0.018, 0.346, 0.018);
  const marker = box(sheet, cyan, 0, 0, 0.007, 0.035, 0.035, 0.007);
  marker.rotation.z = Math.PI / 4;
  return { sheet, marker };
}

function makePickaxe(parent, joint, box) {
  const axe = joint(parent, 0, -0.042, 0);
  axe.name = "Pickaxe";
  // The grip stays inside the closed hand throughout the draw.
  box(axe, carbon, 0, 0.183, 0, 0.055, 0.955, 0.057);
  box(axe, steel, 0, 0.405, 0, 0.06, 0.406, 0.063);
  box(axe, orange, 0, 0.412, 0.032, 0.024, 0.36, 0.006);
  for (const y of [-0.273, -0.118, 0.105, 0.168, 0.55, 0.594]) {
    box(axe, y === 0.168 ? cyan : orange, 0, y, 0, 0.069, 0.026, 0.07);
  }
  // Hooked cutting edge, counterweight and inset bevels.
  const blade = joint(axe, 0, 0.65, 0);
  function plate(color, thickness, points) {
    const path = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
    const geometry = new T.ExtrudeGeometry(path, {
      depth: thickness,
      bevelThickness: 0.004,
      bevelSize: 0.003,
      bevelSegments: 1,
    });
    box(blade, color, 0, 0, -thickness / 2, 1, 1, 1, geometry);
  }
  plate(carbon, 0.078, [
    [-0.29, -0.11],
    [-0.215, 0.055],
    [-0.095, 0.085],
    [0.17, 0.062],
    [0.315, -0.02],
    [0.418, -0.215],
    [0.215, -0.09],
    [0.07, -0.055],
    [-0.13, -0.04],
  ]);
  plate(steel, 0.084, [
    [0.064, 0.062],
    [0.17, 0.049],
    [0.304, -0.03],
    [0.396, -0.19],
    [0.215, -0.078],
    [0.07, -0.042],
  ]);
  plate(cyan, 0.09, [
    [0.13, 0.038],
    [0.17, 0.04],
    [0.3, -0.033],
    [0.389, -0.181],
    [0.282, -0.055],
  ]);
  plate(white, 0.09, [
    [-0.28, -0.098],
    [-0.209, 0.042],
    [-0.096, 0.07],
    [-0.09, 0.016],
    [-0.19, -0.01],
  ]);
  box(blade, orange, 0, 0.006, 0, 0.155, 0.163, 0.11);
  box(blade, carbon, 0, 0.008, 0, 0.09, 0.09, 0.124).rotation.z = Math.PI / 4;
  box(blade, cyan, 0, 0.008, 0, 0.046, 0.046, 0.13).rotation.z = Math.PI / 4;
  return axe;
}

// Orient tools in chest space, keeping each pivot attached to its palm.
// This keeps the blade and the page steady as the elbows bend.
const rotation = new T.Euler(),
  inverse = new T.Quaternion();
function grip(tool, limb, x, y, z) {
  inverse
    .copy(limb.arm.quaternion)
    .multiply(limb.elbow.quaternion)
    .multiply(limb.hand.quaternion)
    .invert();
  tool.quaternion
    .setFromEuler(rotation.set(x, y, z, "YXZ"))
    .premultiply(inverse);
}

// A short fading strip follows the luminous edge in chest space. Turning or
// sprinting won't stretch the stroke across the world or the edit grid.
function edgeTrail(chest, tool, tip, base) {
  const geometry = new T.PlaneGeometry(1, 1, 1, 6);
  const positions = geometry.attributes.position;
  const colors = [];
  for (let i = 0; i < positions.count; i++)
    colors.push(1, 1, 1, 1 - Math.floor(i / 2) / 6);
  geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 4));
  const strip = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color: 0x63eeff,
      vertexColors: true,
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      forceSinglePass: true,
    }),
  );
  strip.frustumCulled = strip.visible = false;
  chest.add(strip);
  const point = new T.Vector3(),
    previous = new T.Vector3(),
    transform = new T.Matrix4();
  return (dt, strength) => {
    if (strength < 0.03 || !tool.visible) {
      strip.visible = false;
      return;
    }
    if (!dt) return;
    transform.identity();
    for (let node = tool; node !== chest; node = node.parent) {
      node.updateMatrix();
      transform.premultiply(node.matrix);
    }
    // Progressively slower samples trail the tip by a few hundredths of a second.
    for (let i = 0; i < positions.count; i++) {
      const row = Math.floor(i / 2);
      point.copy(i % 2 ? base : tip).applyMatrix4(transform);
      if (row && strip.visible) {
        const lag = Math.exp(-dt / (row * 0.018));
        point.lerp(previous.fromBufferAttribute(positions, i), lag);
      }
      positions.setXYZ(i, point.x, point.y, point.z);
    }
    positions.needsUpdate = true;
    strip.material.opacity = strength;
    strip.visible = true;
  };
}

export function createEquipment(limbs, joint, box) {
  const [left, right] = limbs;
  const { sheet, marker } = blueprint(left.hand, joint, box);
  const pencil = joint(right.hand, 0, -0.045, 0);
  pencil.name = "Stylus";
  box(pencil, orange, 0, 0.04, 0, 0.027, 0.274, 0.028);
  box(pencil, carbon, 0, 0.127, 0, 0.032, 0.051, 0.032);
  box(pencil, cyan, 0, 0.18, 0, 0.021, 0.061, 0.021);
  const axe = makePickaxe(right.hand, joint, box);
  const chest = right.arm.parent;
  const penTrail = edgeTrail(
    chest,
    pencil,
    new T.Vector3(0, 0.21, 0),
    new T.Vector3(0, 0.13, 0),
  );
  const bladeTrail = edgeTrail(
    chest,
    axe,
    new T.Vector3(0.389, 0.469, 0.045),
    new T.Vector3(0.235, 0.658, 0.045),
  );

  // Independent envelopes let a new placement interrupt a draw or a
  // wrist flick without restarting the run cycle or delaying a build.
  let draw, focus, lift, place, flick, reset, swingAge, redraw;
  let u, v, targetU, targetV;
  function clear(pickaxe = false) {
    draw = Number(pickaxe);
    focus = lift = place = flick = reset = redraw = 0;
    swingAge = 1;
    u = v = targetU = targetV = 0.5;
  }
  clear();
  // Mirror the current sine phase on rapid repeats so the arm doesn't snap back.
  function retrigger(remaining) {
    return Math.max(remaining, 1 - remaining);
  }
  function trigger(name) {
    switch (name) {
      case "equip":
        lift = retrigger(lift);
        break;
      case "place":
        place = retrigger(place);
        break;
      case "open":
        targetU = targetV = 0.5;
        lift = retrigger(lift);
        break;
      case "edit":
        flick = retrigger(flick);
        redraw = 0.12;
        break;
      case "reset":
        reset = retrigger(reset);
        redraw = 0.12;
        break;
      case "swing":
        if (swingAge >= 0.32) swingAge = 0;
        break;
    }
  }
  function trace(x, y) {
    targetU = x;
    targetV = y;
  }
  function step(dt, pickaxe, editing) {
    redraw = Math.max(0, redraw - dt);
    const wantAxe = pickaxe && !editing && !redraw;
    draw = T.MathUtils.clamp(draw + dt * (wantAxe ? 3.8 : -10.5), 0, 1);
    // A click during the pull starts the swing once the tool is in hand.
    if (swingAge === 0 && (!pickaxe || editing)) swingAge = 1;
    if (draw === 1 || swingAge > 0) swingAge = Math.min(1, swingAge + dt);
    focus += (Number(editing) - focus) * (1 - Math.exp(-dt * 30));
    lift = Math.max(0, lift - dt / 0.19);
    place = Math.max(0, place - dt / 0.24);
    flick = Math.max(0, flick - dt / 0.19);
    reset = Math.max(0, reset - dt / 0.23);
    const follow = 1 - Math.exp(-dt * 42);
    u += (targetU - u) * follow;
    v += (targetV - v) * follow;
  }
  function pose({ dt, run, air, swing, pitch }) {
    const equip = Math.sin(lift * Math.PI);
    const push = Math.sin(place * Math.PI);
    const cut = Math.sin(flick * Math.PI);
    const undo = Math.sin(reset * Math.PI);
    const pull = smoothstep(draw, 0, 0.46) * (1 - smoothstep(draw, 0.46, 0.95));
    const settle = Math.sin(Math.PI * smoothstep(draw, 0.73, 1));
    const ready = smoothstep(draw, 0, 0.85);
    const wind =
      smoothstep(swingAge, 0, 0.125) * (1 - smoothstep(swingAge, 0.125, 0.245));
    const strike =
      smoothstep(swingAge, 0.12, 0.245) *
      (1 - smoothstep(swingAge, 0.245, 0.46));
    const followStroke = Math.max(focus, 0.62 * cut);
    const aim = followStroke * (u - 0.5) * 2,
      height = followStroke * (v - 0.5) * 2;
    const writing = Math.max(focus, cut, undo);
    const angle = T.MathUtils.clamp(pitch, -0.8, 1);
    for (const { s, arm, elbow, hand } of limbs) {
      const r = s > 0;
      const reach = r
        ? Math.max(0.94 * push, 0.54 * cut, 0.38 * undo)
        : 0.33 * push + 0.38 * equip;
      const raise = r
        ? 0.4 * focus + 0.41 * height + 0.18 * equip
        : 0.26 * focus;
      const build =
        0.34 + reach + raise + angle * (0.47 * writing + 0.33 * push);
      const carry = r
        ? 0.18 + 1.4 * pull + 1.27 * wind + 0.78 * strike
        : 0.17 + 0.4 * strike;
      arm.rotation.x =
        lerp(build, carry, ready) +
        air * 0.2 -
        0.32 * swing * s * (1 - 0.8 * writing);
      arm.rotation.y = r
        ? lerp(
            -0.42 * aim + 0.17 * cut - 0.44 * undo,
            0.14 * strike - 0.24 * wind,
            ready,
          )
        : 0.06 * equip;
      arm.rotation.z =
        s *
        (0.2 +
          0.34 * air +
          0.08 * run +
          (r
            ? 0.3 * pull +
              0.26 * wind * ready +
              0.27 * push +
              0.22 * focus +
              0.24 * cut
            : 0.13 * equip));
      const bend = r
        ? 1.08 - 0.64 * push + 0.33 * focus - 0.3 * cut + 0.31 * undo
        : 1.28 + 0.33 * equip + 0.27 * focus;
      elbow.rotation.x =
        lerp(
          bend,
          r ? 0.9 + 0.58 * pull + 0.6 * wind - 0.52 * strike : 1.05,
          ready,
        ) +
        0.15 * run;
      hand.rotation.y = s * (0.5 * cut - 0.56 * undo + 0.49 * pull);
    }
    // Fold the plan away before the head of the pickaxe clears the shoulder.
    const unfold = 1 - smoothstep(draw, 0.02, 0.28);
    sheet.visible = pencil.visible = unfold > 0;
    sheet.scale.x = unfold * (1 - 0.29 * equip);
    marker.visible = writing > 0.05;
    marker.position.set(-0.15 + (u - 0.5) * 0.42, (v - 0.5) * 0.27, 0.007);
    grip(
      sheet,
      left,
      -0.56 + 0.27 * equip + 0.17 * focus,
      0.38,
      0.16 - 0.13 * swing - 0.21 * push,
    );
    grip(
      pencil,
      right,
      -0.44 - 0.28 * push + 0.41 * height,
      0.22,
      -0.45 - 0.58 * aim + 1.04 * cut - 1.21 * undo - 0.36 * equip,
    );
    axe.visible = draw > 0.21;
    axe.scale.setScalar(smoothstep(draw, 0.21, 0.43));
    grip(
      axe,
      right,
      0.14 + 0.56 * pull - 1.47 * strike + 0.42 * wind,
      0.33 - 0.27 * pull,
      -0.98 + 1.12 * pull - 0.2 * settle + 1.07 * wind + 0.13 * swing,
    );
    penTrail(dt, 0.8 * unfold * Math.max(push, writing));
    bladeTrail(
      dt,
      0.74 * Math.max(wind, strike, pull) * smoothstep(draw, 0.4, 0.6),
    );
    return {
      lean:
        -0.1 * push - 0.08 * focus + 0.1 * wind * ready - 0.22 * strike * ready,
      turn:
        0.25 * push +
        0.13 * cut -
        0.29 * undo -
        0.23 * pull +
        ready * (-0.5 * wind + 0.31 * strike),
      roll: -0.08 * cut + 0.11 * pull + ready * (0.12 * wind - 0.14 * strike),
    };
  }
  return { clear, trigger, trace, step, pose };
}

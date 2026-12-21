// Route planner for a fresh arena. Alternate protected climbs, triple edits
// and flat landings. The wall on the chosen exit gets a doorway.
export default function pilot({ p, put, cut, select }) {
  let dir = 0,
    x = 0,
    y = 0,
    z = 0,
    run = 0,
    t = 0,
    wall,
    roof,
    ceiling,
    heading = 0,
    view = 0,
    turn = 0,
    dx,
    dz;
  const X = [0, 1, 0, -1],
    Z = [-1, 0, 1, 0];
  return (dt) => {
    if (!t) {
      turn = run === 4 ? (Math.random() < 0.5 ? 1 : -1) : 0;
      dx = X[dir];
      dz = Z[dir];
      let cell = { x, y, z, dir, axis: +!!dx };
      put({ ...cell, t: 1 });
      if (!turn) {
        select(2);
        put({ ...cell, t: 2 });
        if (run % 2) {
          ceiling = put({ ...cell, y: y + 3, t: 1 });
          roof = put({ ...cell, y: y + 3, t: 3 });
        }
      }
      let front = put({
        ...cell,
        t: 0,
        x: x + 2 * dx,
        z: z + 2 * dz,
        y: y + (turn ? 0 : 3),
      });
      wall = front;
      for (let s of [-2, 2]) {
        let side = put({
          ...cell,
          t: 0,
          axis: +!dx,
          x: x + s * dz,
          z: z + s * dx,
        });
        if (turn && s === -2 * turn) wall = side;
      }
    }
    let old = t;
    t = Math.min(1, t + dt * 1.45);
    let corner = [4, 1, 2, 8][dir];
    if (old < 0.12 && t >= 0.12 && ceiling) {
      select(1);
      cut(ceiling, 15 - corner);
      ceiling = null;
    }
    if (old < 0.28 && t >= 0.28 && roof) {
      select(3);
      cut(roof, corner);
      roof = null;
    }
    if (old < 0.46 && t >= 0.46) {
      select(0);
      cut(wall, 18);
    }
    if (turn && old < 0.5 && t >= 0.5) {
      dir = (dir + turn + 4) % 4;
      heading -= (turn * Math.PI) / 2;
      dx = X[dir];
      dz = Z[dir];
    }
    view += (heading - view) * Math.min(1, dt * 10);
    p.set(x + dx * (4 * t - 2), y + (turn ? 0 : 3 * t), z + dz * (4 * t - 2));
    if (t === 1) {
      t = 0;
      x += dx * 4;
      z += dz * 4;
      if (!turn) y += 3;
      run = turn ? 0 : run + 1;
    }
    return [view, turn ? -0.38 : 0.18 + Math.sin(t * 6.28) * 0.13];
  };
}

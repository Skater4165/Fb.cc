import { panels } from "./builds.js";

const eps = 1e-6;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const axes = [0, 1, 2];

function bounds(points) {
  return axes.map((i) => {
    const coords = points.map((v) => v[i]);
    return [Math.min(...coords), Math.max(...coords)];
  });
}
function overlaps(a, b) {
  let dimensions = 0;
  for (const i of axes) {
    const d = Math.min(a[i][1], b[i][1]) - Math.max(a[i][0], b[i][0]);
    if (d < -eps) return false;
    if (d > eps) dimensions++;
  }
  return dimensions > 0;
}
function shape(b) {
  const faces = [],
    points = [];
  let grounded = false;
  for (const panel of panels(b)) {
    const { indices } = panel;
    for (let i = 0; i < indices.length; i += 3) {
      const verts = indices.slice(i, i + 3).map((k) => panel.points[k]);
      const [a, c, d] = verts;
      const normal = cross(sub(c, a), sub(d, a));
      const edges = verts.map((start, j) => {
        const end = verts[(j + 1) % 3];
        return { start, end, inward: cross(normal, sub(end, start)) };
      });
      faces.push({ verts, normal, edges, bounds: bounds(verts) });
      points.push(...verts);
      // Grid edges line up exactly with the border of the spawn platform.
      if (
        verts.filter(
          ([x, y, z]) =>
            Math.abs(y) < eps && Math.max(Math.abs(x), Math.abs(z)) <= 26 + eps,
        ).length >= 2
      )
        grounded = true;
    }
  }
  return { grounded, bounds: bounds(points), faces, links: new Set() };
}

// Grid pieces meet along an edge of at least one panel. Clip the edge to
// the opposite triangle, including partial spans and sloped wall contacts.
// A single touching corner or two separated endpoints cannot carry a build.
function spans(edge, face) {
  const { start, end } = edge;
  if (
    Math.abs(dot(face.normal, sub(start, face.verts[0]))) > eps ||
    Math.abs(dot(face.normal, sub(end, face.verts[0]))) > eps
  )
    return false;
  let lo = 0,
    hi = 1;
  for (const side of face.edges) {
    const a = dot(side.inward, sub(start, side.start));
    const b = dot(side.inward, sub(end, side.start));
    if (a < -eps && b < -eps) return false;
    if (a < -eps) lo = Math.max(lo, a / (a - b));
    if (b < -eps) hi = Math.min(hi, a / (a - b));
  }
  return hi - lo > eps;
}
function touches(a, b) {
  if (!overlaps(a.bounds, b.bounds)) return false;
  for (const f of a.faces)
    for (const g of b.faces) {
      if (!overlaps(f.bounds, g.bounds)) continue;
      if (f.edges.some((e) => spans(e, g)) || g.edges.some((e) => spans(e, f)))
        return true;
    }
  return false;
}

export function createStructure() {
  const nodes = new Map();
  let cache;
  function probe(b) {
    const key = [b.x, b.y, b.z, b.axis, b.t, b.dir, b.mask, b.path].join("/");
    if (cache?.key === key) return cache.node;
    const node = shape(b);
    for (const [other, geometry] of nodes) {
      if (other !== b && touches(node, geometry)) node.links.add(other);
    }
    cache = { key, node };
    return node;
  }
  function detach(b) {
    for (const other of nodes.get(b).links) nodes.get(other).links.delete(b);
    nodes.delete(b);
    cache = null;
  }
  function attach(b) {
    const node = probe(b);
    nodes.set(b, node);
    for (const other of node.links) nodes.get(other).links.add(b);
    cache = null;
  }
  function supported(b) {
    const node = probe(b);
    return node.grounded || node.links.size > 0;
  }
  function change(b, deleted = false) {
    detach(b);
    if (!deleted) attach(b);
    // Search from every real ground contact so cycles collapse together,
    // while a building with another route to the platform survives.
    const reached = new Set();
    for (const [piece, node] of nodes) if (node.grounded) reached.add(piece);
    for (const piece of reached)
      for (const other of nodes.get(piece).links) reached.add(other);
    const fallen = [];
    for (const piece of nodes.keys())
      if (!reached.has(piece)) {
        fallen.push(piece);
        detach(piece);
      }
    return fallen;
  }
  return {
    supported,
    retainsContact(original, mask) {
      const node = shape({ ...original, mask });
      if (node.grounded) return true;
      for (const [b, other] of nodes)
        if (b !== original && touches(node, other)) return true;
      return false;
    },
    add(b) {
      if (!supported(b)) return false;
      attach(b);
      return true;
    },
    change,
    clear() {
      nodes.clear();
      cache = null;
    },
  };
}

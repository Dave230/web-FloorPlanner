import clipping from 'polygon-clipping';
import { floorGeometry, planLayout, projectOntoEdge } from './geometry.js';

const compare = (a, b) => {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
};

function evaluator(room, obstacles, settings, priorities, joints, start, zones, symmetry) {
  const { surface } = floorGeometry(room, obstacles, settings.gap, joints);
  const prioritized = priorities.map(i => [room[i], room[(i + 1) % room.length]]);
  const opposite = symmetry.map(i => [room[i], room[(i + 1) % room.length]]);
  const priorityZones = zones.length ? clipping.union(...zones.map(ring => [ring])) : null;
  const reach = settings.gap + (settings.grout ?? 0) + 1;
  return (offsetX, offsetY) => {
    const layout = planLayout(surface, { ...settings, offsetX, offsetY }, start ?? room[0]);
    if (layout.message) return { message: layout.message };
    const theta = layout.rotation * Math.PI / 180;
    const cos = Math.cos(theta), sin = Math.sin(theta);
    const toWorld = ([x, y]) => {
      const rx = x * cos - y * sin;
      return [layout.mirrorX == null ? rx : 2 * layout.mirrorX - rx, x * sin + y * cos];
    };
    const nearWall = (ring, [a, b]) => ring.some(point => {
      const nearest = projectOntoEdge(point, a, b);
      return Math.hypot(point[0] - nearest[0], point[1] - nearest[1]) <= reach;
    });
    let issues = 0, priorityIssues = 0;
    const edges = [[], []];
    for (const piece of layout.pieces) {
      const problematic = piece.reasons.length > 0;
      if (problematic) issues++;
      if (!problematic && opposite.length !== 2) continue;
      const ring = piece.polygon[0].map(toWorld);
      if (problematic && ((piece.cut && prioritized.some(wall => nearWall(ring, wall)))
        || (priorityZones && clipping.intersection(priorityZones, piece.polygon.map(part => part.map(toWorld))).length))) priorityIssues++;
      if (opposite.length === 2) opposite.forEach(([a, b], side) => {
        if (!nearWall(ring, [a, b])) return;
        const dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
        const values = ring.map(([x, y]) => ((x - a[0]) * dy - (y - a[1]) * dx) / length);
        edges[side].push(Math.max(...values) - Math.min(...values));
      });
    }
    const average = values => values.reduce((a, b) => a + b, 0) / values.length;
    const difference = edges.every(edge => edge.length) ? Math.abs(average(edges[0]) - average(edges[1])) : null;
    return { offsetX, offsetY, needed: layout.needed, waste: layout.waste, issues, priorityIssues, symmetry: difference };
  };
}

export function optimizeLayout({ room, obstacles, settings, priorities, joints = [], start = null, zones = [], symmetry = [] }) {
  const evaluate = evaluator(room, obstacles, settings, priorities, joints, start, zones, symmetry);
  const base = evaluate(settings.offsetX, settings.offsetY);
  if (base.message) return { message: base.message };
  const distance = item => Math.hypot(item.offsetX - base.offsetX, item.offsetY - base.offsetY);
  const scores = [
    v => [v.priorityIssues, v.issues, v.needed, v.waste, distance(v)],
    v => [v.needed, v.waste, v.priorityIssues, v.issues, distance(v)],
    v => [v.issues + 2 * v.priorityIssues, v.needed, v.waste, distance(v)]
  ];
  if (symmetry.length === 2) scores.push(v => [v.symmetry ?? Infinity, v.priorityIssues, v.issues, v.needed, distance(v)]);
  const best = scores.map(() => base);
  const visited = new Set([base.offsetX + ',' + base.offsetY]);
  function sample(x, y) {
    x = Math.round(x); y = Math.round(y);
    if (Math.abs(x) > 100000 || Math.abs(y) > 100000) return;
    const key = x + ',' + y;
    if (visited.has(key)) return;
    visited.add(key);
    const result = evaluate(x, y);
    if (!result.message) scores.forEach((score, i) => {
      if (compare(score(result), score(best[i])) < 0) best[i] = result;
    });
  }

  const grout = settings.grout ?? 0;
  const width = settings.width + grout, length = settings.length + grout;
  const herringbone = settings.pattern === 'herringbone';
  const rowCycle = settings.stagger === 'third' ? 3 : settings.stagger === 'aligned' ? 1 : 2;
  const a = herringbone ? [length, -length] : [length, 0];
  const b = herringbone ? [width, width] : [0, width * rowCycle];
  const angle = (herringbone && settings.angle === 90 ? 0 : settings.angle) * Math.PI / 180;
  function candidate(center, i, j) {
    const x = i * a[0] + j * b[0], y = i * a[1] + j * b[1];
    sample(center.offsetX + x * Math.cos(angle) - y * Math.sin(angle), center.offsetY + x * Math.sin(angle) + y * Math.cos(angle));
  }
  const divisions = Math.max(3, Math.min(7, Math.floor(Math.sqrt(8000 / Math.max(1, base.needed)))));
  for (let i = 0; i < divisions; i++) {
    for (let j = 0; j < divisions; j++) candidate(base, i / divisions - .5, j / divisions - .5);
  }
  for (const center of new Set(best)) {
    for (const i of [-1, 0, 1]) {
      for (const j of [-1, 0, 1]) candidate(center, i / (divisions * 3), j / (divisions * 3));
    }
  }
  return { base, best, samples: visited.size };
}

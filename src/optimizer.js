import { floorGeometry, planLayout, projectOntoEdge } from './geometry.js';

const compare = (a, b) => {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
};

function evaluator(room, obstacles, settings, priorities) {
  const { surface } = floorGeometry(room, obstacles, settings.gap);
  const prioritized = priorities.map(i => [room[i], room[(i + 1) % room.length]]);
  const reach = settings.gap + (settings.grout ?? 0) + 1;
  return (offsetX, offsetY) => {
    const layout = planLayout(surface, { ...settings, offsetX, offsetY }, room[0]);
    if (layout.message) return { message: layout.message };
    const theta = layout.rotation * Math.PI / 180;
    const cos = Math.cos(theta), sin = Math.sin(theta);
    let issues = 0, priorityIssues = 0;
    for (const piece of layout.pieces) {
      if (!piece.reasons.length) continue;
      issues++;
      if (!piece.cut || !prioritized.length) continue;
      const touchesPriority = piece.polygon[0].some(([x, y]) => {
        const rx = x * cos - y * sin;
        const point = [layout.mirrorX == null ? rx : 2 * layout.mirrorX - rx, x * sin + y * cos];
        return prioritized.some(([a, b]) => {
          const nearest = projectOntoEdge(point, a, b);
          return Math.hypot(point[0] - nearest[0], point[1] - nearest[1]) <= reach;
        });
      });
      if (touchesPriority) priorityIssues++;
    }
    return { offsetX, offsetY, needed: layout.needed, waste: layout.waste, issues, priorityIssues };
  };
}

export function optimizeLayout({ room, obstacles, settings, priorities }) {
  const evaluate = evaluator(room, obstacles, settings, priorities);
  const base = evaluate(settings.offsetX, settings.offsetY);
  if (base.message) return { message: base.message };
  const distance = item => Math.hypot(item.offsetX - base.offsetX, item.offsetY - base.offsetY);
  const scores = [
    v => [v.priorityIssues, v.issues, v.needed, v.waste, distance(v)],
    v => [v.needed, v.waste, v.priorityIssues, v.issues, distance(v)],
    v => [v.issues + 2 * v.priorityIssues, v.needed, v.waste, distance(v)]
  ];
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

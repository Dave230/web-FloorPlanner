import { describe, expect, test } from 'vitest';
import { floorGeometry, planLayout, rectangle } from '../../src/geometry.js';
import { optimizeLayout } from '../../src/optimizer.js';
import { newProject, templateGeometry } from '../../src/project.js';

// Phase 3 (P3) of the audit: the layout optimizer. Findings F-51 to F-69.

// The score tuples of optimizer.js, without the distance tie-break (base has distance 0, so it can only help base).
const scores = [
  v => [v.priorityIssues, v.issues, v.needed, v.waste],
  v => [v.needed, v.waste, v.priorityIssues, v.issues],
  v => [v.issues + 2 * v.priorityIssues, v.needed, v.waste],
  v => [v.symmetry ?? Infinity, v.priorityIssues, v.issues, v.needed]
];
const compare = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

const panel = { gap: 10, minCut: 300, minWidth: 50, minJoint: 0, offsetX: 0, offsetY: 0, stagger: 'half', mirror: false, grout: 0, cutAngle: 45 };
const pillar = templateGeometry('pillar');
// 2100 × 1000, planks 1000 × 200, gap 0, half stagger: rows 1, 3 and 5 end with a 100 mm cut at the right wall
// (wall 1), below minCut 300. Wall 1 is a priority wall and walls 1 and 3 are the symmetry pair.
const shortCut = {
  room: rectangle(0, 0, 2100, 1000), obstacles: [],
  settings: { ...panel, gap: 0, pattern: 'straight', length: 1000, width: 200, angle: 0 },
  priorities: [1], symmetry: [1, 3]
};
const setups = {
  'short cut on a priority wall': shortCut,
  'default project (herringbone 90°, mirror)': (() => {
    const project = newProject();
    return { room: project.room, obstacles: project.obstacles, settings: { ...project.settings, grout: 0 }, priorities: [] };
  })(),
  'chevron 60° on the pillar room, priority wall 0': {
    room: pillar.room, obstacles: pillar.obstacles, priorities: [0],
    settings: { ...panel, pattern: 'chevron', length: 600, width: 120, angle: 0, cutAngle: 60 }
  },
  'basket 45° with a priority zone': {
    room: pillar.room, obstacles: pillar.obstacles, priorities: [],
    zones: [rectangle(0, 0, 1500, 1500)],
    settings: { ...panel, pattern: 'basket', length: 378, width: 126, angle: 45 }
  },
  'tiles 600 × 600, grout 2, symmetric side walls': {
    room: pillar.room, obstacles: pillar.obstacles, priorities: [], symmetry: [1, 5],
    settings: { ...panel, gap: 5, minCut: 100, minWidth: 100, pattern: 'straight', length: 600, width: 600, angle: 0, stagger: 'aligned', grout: 2 }
  }
};
const results = {};
const optimized = name => {
  if (!results[name]) {
    const start = performance.now();
    results[name] = { ...optimizeLayout(setups[name]), ms: Math.round(performance.now() - start) };
  }
  return results[name];
};

describe('D1 every proposal is at least as good as the current layout for its own score', () => {
  for (const name of Object.keys(setups)) {
    test(name, () => {
      const result = optimized(name);
      expect(result.message).toBeUndefined();
      expect(result.best.length).toBe(setups[name].symmetry?.length === 2 ? 4 : 3);
      result.best.forEach((item, i) => expect(compare(scores[i](item), scores[i](result.base)), `best[${i}]`).toBeLessThanOrEqual(0));
      // "Najmniej materiału" never needs more planks than the current layout.
      expect(result.best[1].needed).toBeLessThanOrEqual(result.base.needed);
      console.log(`[D1] ${name}: ${result.ms} ms, ${result.samples} samples, base ${result.base.needed}/${result.base.issues}`
        + ` → ${result.best.map(b => `${b.needed}/${b.issues}`).join(', ')} (needed/issues)`);
    });
  }
});

describe('D2 a known bad cut on a priority wall', () => {
  test('the optimizer finds an offset with fewer problem pieces at the priority wall and overall', () => {
    const { base, best } = optimized('short cut on a priority wall');
    // Precondition: three short cuts, all at the priority wall.
    expect([base.issues, base.priorityIssues]).toEqual([3, 3]);
    expect(best[0].priorityIssues).toBeLessThan(base.priorityIssues);
    expect(best[0].issues).toBeLessThan(base.issues);
    expect(best[2].issues + 2 * best[2].priorityIssues).toBeLessThan(base.issues + 2 * base.priorityIssues);
  });
  test('a proposal laid out again with planLayout gives the numbers the optimizer reported', () => {
    for (const name of Object.keys(setups)) {
      const setup = setups[name];
      const floor = floorGeometry(setup.room, setup.obstacles, setup.settings.gap, []);
      for (const item of optimized(name).best) {
        const layout = planLayout(floor.surface, { ...setup.settings, offsetX: item.offsetX, offsetY: item.offsetY }, setup.room[0]);
        expect([layout.needed, layout.waste, layout.warnings], name).toEqual([item.needed, item.waste, item.issues]);
      }
    }
  });
});

describe('D3 symmetry', () => {
  test('the most symmetric proposal has a smaller or equal difference of the edge cuts', () => {
    for (const name of ['short cut on a priority wall', 'tiles 600 × 600, grout 2, symmetric side walls']) {
      const { base, best } = optimized(name);
      expect(base.symmetry, name).not.toBeNull();
      expect(best[3].symmetry, name).toBeLessThanOrEqual(base.symmetry);
    }
  });
});

describe('D4 mirror', () => {
  // Herringbone with "mirror" on is, by definition, the plain herringbone laid on the mirror image of the room
  // (patterns.test.js B2 checks that piece by piece). So the optimizer must propose equally good layouts for both.
  // The default project is exactly this case: herringbone 630 × 126, 90°, mirror on.
  test('[F-54] with mirror on, the optimizer finds as good layouts as on the mirror image of the room', { timeout: 60_000 }, () => {
    const { room, obstacles, settings } = setups['default project (herringbone 90°, mirror)'];
    const anchorX = room[0][0];
    const flip = ring => ring.map(([x, y]) => [2 * anchorX - x, y]).reverse();
    const mirrored = optimized('default project (herringbone 90°, mirror)');
    // The flipped ring starts at another corner, so the anchor (start) is passed explicitly: it is the same point.
    const plain = optimizeLayout({ room: flip(room), obstacles: obstacles.map(flip), settings: { ...settings, mirror: false }, priorities: [], start: room[0] });
    const brief = item => ({ needed: item.needed, waste: Math.round(item.waste * 100) / 100, issues: item.issues });
    // Positive control: the current layouts are the same layout.
    expect(brief(mirrored.base)).toEqual(brief(plain.base));
    // The better proposal found on the mirror image exists in the user's own project, at offset (−x, y).
    const floor = floorGeometry(room, obstacles, settings.gap, []);
    const found = plain.best[1];
    const back = planLayout(floor.surface, { ...settings, offsetX: -found.offsetX, offsetY: found.offsetY }, room[0]);
    expect(brief({ ...back, issues: back.warnings })).toEqual(brief(found));
    console.log('[F-54] mirror on:', JSON.stringify(mirrored.best.map(brief)), JSON.stringify(mirrored.best.map(b => [b.offsetX, b.offsetY])),
      '| mirror image, mirror off:', JSON.stringify(plain.best.map(brief)), JSON.stringify(plain.best.map(b => [b.offsetX, b.offsetY])));
    expect(mirrored.best.map(brief)).toEqual(plain.best.map(brief));
  });
});

import { describe, expect, test } from 'vitest';
import { containsObstacle, floorGeometry, planLayout, rectangle, validRing } from '../../src/geometry.js';
import { limits, newProject, templateGeometry, validateProject } from '../../src/project.js';
import { defaultCosts, skirtingBoards } from '../../src/costs.js';
import { variantLayout } from '../../src/planning.js';

// Phase 3 (P3) of the audit: edge cases of the geometry engine. Findings F-51 to F-69.

const ringArea = ring => Math.abs(ring.reduce((sum, [x, y], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length];
  return sum + x * y2 - x2 * y;
}, 0) / 2);
const surfaceArea = surface => surface.reduce((sum, polygon) =>
  sum + polygon.reduce((a, ring, i) => a + (i === 0 ? 1 : -1) * ringArea(ring), 0), 0);
const usedArea = layout => layout.pieces.reduce((sum, piece) => sum + piece.area, 0);

const panel = { gap: 10, minCut: 100, minWidth: 30, minJoint: 0, offsetX: 0, offsetY: 0, stagger: 'half', mirror: false, grout: 0, cutAngle: 45 };
const patterns = {
  straight: { pattern: 'straight', length: 1285, width: 192, angle: 0 },
  herringbone: { pattern: 'herringbone', length: 630, width: 126, angle: 90 },
  chevron: { pattern: 'chevron', length: 630, width: 126, angle: 0 },
  basket: { pattern: 'basket', length: 378, width: 126, angle: 0 }
};

// Like the app: floorGeometry, then planLayout anchored at the first corner of the room.
function lay(room, obstacles, extra) {
  const settings = { ...panel, ...extra };
  const floor = floorGeometry(room, obstacles, settings.gap, []);
  const layout = planLayout(floor.surface, settings, room[0]);
  return { settings, floor, layout, surface: surfaceArea(floor.surface) };
}

const L = templateGeometry('l').room;
const U = [[0, 0], [6000, 0], [6000, 4000], [4000, 4000], [4000, 1500], [2000, 1500], [2000, 4000], [0, 4000]];
const slant45 = [[0, 0], [5000, 0], [5000, 2000], [3000, 4000], [0, 4000]];
// The slanted wall runs from (5000, 2000) to (1536, 4000): atan(2000 / 3464) = 30°.
const slant30 = [[0, 0], [5000, 0], [5000, 2000], [1536, 4000], [0, 4000]];

describe('A1 impossible and fractional plank sizes', () => {
  // A user expects either a layout or a message. "needed: 0" with no message reads as "you need no planks".
  test('[F-51] planLayout answers a zero or negative plank size with a message, not a silent needed 0', () => {
    const { room, obstacles } = templateGeometry('pillar');
    const floor = floorGeometry(room, obstacles, 10, []);
    // Positive control: a normal size gives a layout in every pattern.
    for (const [name, extra] of Object.entries(patterns)) {
      const control = planLayout(floor.surface, { ...panel, ...extra }, room[0]);
      expect(control.message, name).toBeUndefined();
      expect(control.needed, name).toBeGreaterThan(0);
    }
    const silent = [];
    for (const [name, extra] of Object.entries(patterns)) {
      for (const [length, width] of [[630, 0], [-630, 126], [630, -126], [0, 0]]) {
        const result = planLayout(floor.surface, { ...panel, ...extra, length, width }, room[0]);
        if (result.message === undefined && result.needed === 0) silent.push(`${name} ${length}×${width}`);
      }
    }
    expect(silent).toEqual([]);
  });

  // Where are such sizes stopped? The settings inputs have min="1" step="1" (index.html) and validateProject
  // checks `limits` with Number.isInteger, so neither the UI nor a file can deliver them.
  test('the import rejects zero, negative and fractional plank sizes before they reach planLayout', () => {
    expect(limits.length[0]).toBe(1);
    expect(limits.width[0]).toBe(1);
    const good = newProject();
    expect(() => validateProject(structuredClone(good))).not.toThrow();
    for (const change of [{ width: 0 }, { length: -630 }, { length: 630.5 }, { width: 126.25 }]) {
      const file = structuredClone(good);
      Object.assign(file.settings, change);
      expect(() => validateProject(file), JSON.stringify(change)).toThrow(/prawidłowego projektu/);
    }
  });

  // Fractional sizes do not come from the UI, but the engine handles them: the floor is still covered.
  test('fractional sizes 630.5 × 126.25 (and a 3 × 126.25 basket) cover the floor in every pattern', () => {
    const { room, obstacles } = templateGeometry('pillar');
    for (const extra of [
      { ...patterns.straight, length: 630.5, width: 126.25 },
      { ...patterns.herringbone, length: 630.5, width: 126.25 },
      { ...patterns.chevron, length: 630.5, width: 126.25 },
      { ...patterns.basket, length: 378.75, width: 126.25 }
    ]) {
      const { layout, surface, settings } = lay(room, obstacles, extra);
      expect(layout.message, extra.pattern).toBeUndefined();
      const coverage = usedArea(layout) / surface;
      expect(coverage, extra.pattern).toBeGreaterThanOrEqual(0.999);
      expect(coverage, extra.pattern).toBeLessThanOrEqual(1.0001);
      expect(layout.needed * settings.length * settings.width, extra.pattern).toBeGreaterThanOrEqual(usedArea(layout));
    }
  });
});

describe('A2 extreme room 50 m × 50 m', () => {
  // Expected: no exception and an answer within a few seconds, either a layout or the "Zbyt dużo elementów" message.
  test('every pattern gives a layout or the "too many elements" message, each within 10 s', { timeout: 120_000 }, () => {
    const room = rectangle(0, 0, 50000, 50000);
    const obstacles = [rectangle(20000, 20000, 450, 450)];
    const floor = floorGeometry(room, obstacles, 10, []);
    const surface = surfaceArea(floor.surface);
    const times = [];
    for (const extra of [
      patterns.straight, { ...patterns.straight, angle: 45 },
      { ...patterns.straight, stagger: 'waste', minCut: 300, minJoint: 300 },
      patterns.herringbone, { ...patterns.herringbone, angle: 45 }, { pattern: 'herringbone', length: 1200, width: 200, angle: 90 },
      patterns.chevron, patterns.basket,
      { pattern: 'straight', length: 600, width: 600, angle: 0, stagger: 'aligned', grout: 2 }
    ]) {
      const start = performance.now();
      let result;
      expect(() => { result = planLayout(floor.surface, { ...panel, ...extra }, room[0]); }).not.toThrow();
      const ms = Math.round(performance.now() - start);
      times.push(`${extra.pattern} ${extra.length}×${extra.width} ${extra.angle}°${extra.stagger ? ' ' + extra.stagger : ''}: ${ms} ms, ${result.message ? 'message' : 'needed ' + result.needed}`);
      expect(ms).toBeLessThan(10_000);
      if (result.message) expect(result.message).toMatch(/Zbyt dużo elementów/);
      else {
        expect(result.needed).toBeGreaterThan(0);
        // With a grout the tiles are inset by half the grout on every side, so (600 / 602)² of the floor is tile.
        const grout = extra.grout ?? 0;
        const tiled = (extra.length / (extra.length + grout)) * (extra.width / (extra.width + grout));
        expect(usedArea(result) / surface).toBeGreaterThanOrEqual(tiled - 0.001);
      }
    }
    console.log('[A2] 50 m × 50 m:\n  ' + times.join('\n  '));
  });
});

describe('A3 complex outlines', () => {
  const outlines = { L, U, slant45, slant30 };
  for (const [name, room] of Object.entries(outlines)) {
    test(`${name}: straight 0°/45° and herringbone 90°/45° cover at least 99.9% of the surface`, () => {
      expect(validRing(room)).toBe(true);
      for (const extra of [patterns.straight, { ...patterns.straight, angle: 45 }, patterns.herringbone, { ...patterns.herringbone, angle: 45 }]) {
        const { layout, surface } = lay(room, [], extra);
        expect(layout.message).toBeUndefined();
        const coverage = usedArea(layout) / surface;
        expect(coverage, `${extra.pattern} ${extra.angle}`).toBeGreaterThanOrEqual(0.999);
        expect(coverage, `${extra.pattern} ${extra.angle}`).toBeLessThanOrEqual(1.0001);
      }
    });
  }
});

describe('A4 self-intersecting outline', () => {
  // Two triangles crossing at (1000, 666.7): the left lobe is 0.5 m², the right one 2 m².
  const bowTie = [[0, 0], [3000, 2000], [3000, 0], [0, 1000]];
  test('validRing and validateProject reject a bow-tie, so floorGeometry never sees one', () => {
    expect(validRing(bowTie)).toBe(false);
    const file = structuredClone(newProject());
    file.room = bowTie;
    file.obstacles = [];
    expect(() => validateProject(file)).toThrow(/prawidłowego projektu/);
    // Why the guard matters: without obstacles floorGeometry sums signed areas, so the lobes cancel out
    // (2 m² − 0.5 m² = 1.5 m² instead of 2.5 m²). Every UI path (drawing, the coordinate dialog, dragging and
    // removing corners) and every import path (file, link, library) calls validRing first.
    expect(floorGeometry(bowTie, [], 0, []).area).toBeCloseTo(1_500_000, 0);
  });
});

describe('A5 obstacles and the net area', () => {
  const room = rectangle(0, 0, 4000, 3000);
  const full = 12_000_000;
  test('an obstacle fully outside the room leaves the area and the layout unchanged', () => {
    const outside = rectangle(5000, 500, 600, 600);
    expect(containsObstacle(room, outside)).toBe(false);
    const free = lay(room, [], patterns.straight);
    const result = lay(room, [outside], patterns.straight);
    expect(result.floor.area).toBe(full);
    expect(result.surface).toBeCloseTo(free.surface, 3);
    expect(result.layout.needed).toBe(free.layout.needed);
  });
  test('an obstacle half outside the room removes only the overlap (300 × 600 mm)', () => {
    const result = lay(room, [rectangle(3700, 1000, 600, 600)], patterns.straight);
    expect(result.floor.area).toBe(full - 300 * 600);
  });
  test('two overlapping obstacles remove their union once, not twice', () => {
    // 1000 × 1000 at x 1000 and at x 1500: the union is 1500 × 1000.
    const result = lay(room, [rectangle(1000, 1000, 1000, 1000), rectangle(1500, 1000, 1000, 1000)], patterns.straight);
    expect(result.floor.area).toBe(full - 1500 * 1000);
    const nested = lay(room, [rectangle(1000, 1000, 1000, 1000), rectangle(1200, 1200, 200, 200)], patterns.straight);
    expect(nested.floor.area).toBe(full - 1000 * 1000);
  });
  test('an obstacle bigger than the room gives area 0 and the "no room left" message', () => {
    const result = lay(room, [rectangle(-100, -100, 4200, 3200)], patterns.straight);
    expect(result.floor.area).toBe(0);
    expect(result.floor.surface).toEqual([]);
    expect(result.layout.message).toMatch(/nie ma miejsca na panele/);
    expect(result.layout.needed).toBe(0);
  });
});

describe('A6 expansion gap', () => {
  test('a gap wider than the plank (300 mm > 192 mm) and longer than it (1000 mm > 630 mm) still covers what is left', () => {
    for (const [gap, extra] of [[300, patterns.straight], [1000, patterns.herringbone]]) {
      const { layout, surface, floor } = lay(L, [], { ...extra, gap });
      expect(layout.message).toBeUndefined();
      expect(surface).toBeGreaterThan(0);
      expect(surface).toBeLessThan(floor.area);
      expect(usedArea(layout) / surface).toBeGreaterThanOrEqual(0.999);
    }
  });
  test('a gap that swallows the whole room gives the "no room left" message', () => {
    // 2000 × 1999 mm with the maximum gap of 1000 mm per side: nothing is left.
    const room = rectangle(0, 0, 2000, 1999);
    const { layout, floor } = lay(room, [], { ...patterns.straight, gap: 1000 });
    expect(floor.surface).toEqual([]);
    expect(layout.message).toMatch(/Po odjęciu dylatacji/);
    // The net area ignores the gap on purpose: it is the floor area the material is bought for.
    expect(floor.area).toBe(2000 * 1999);
  });
});

describe('A7 skirting boards around obstacles', () => {
  const room = rectangle(0, 0, 4000, 3000);
  const project = obstacles => ({ room, obstacles, planning: { marks: [] }, costs: defaultCosts() });
  // Pieces: ceil(total × 1.1 / 2400) with the default 10% cutting reserve and 2400 mm boards.
  test('positive control: a free-standing obstacle adds its whole perimeter and 4 outer corners', () => {
    const plain = skirtingBoards(project([]));
    expect(plain).toMatchObject({ total: 14000, inner: 4, outer: 0, pieces: 7 });
    const pillar = skirtingBoards(project([rectangle(1000, 1000, 600, 600)]));
    expect(pillar).toMatchObject({ total: 16400, inner: 4, outer: 4, pieces: 8 });
  });
  // A pillar or chimney built into a wall is a normal case, and containsObstacle accepts it (it touches the wall).
  // The floor edge then runs along the wall to the pillar, around its three free sides and back along the wall:
  // 14000 − 600 + 400 + 600 + 400 = 14800 mm, with 4 + 2 inner corners and 2 outer corners.
  test('[F-52] an obstacle flush against a wall gets no skirting on the side that touches the wall', () => {
    const pillar = rectangle(1000, 0, 600, 400);
    expect(containsObstacle(room, pillar)).toBe(true);
    expect(skirtingBoards(project([pillar]))).toMatchObject({ total: 14800, inner: 6, outer: 2, pieces: 7 });
  });
  // Two overlapping rectangles (the coordinate dialog only adds rectangles, so an L-shaped or wide obstacle is
  // built this way) form one 1500 × 1000 obstacle: 14000 + 5000 mm and 4 outer corners.
  test('[F-52] two overlapping obstacles get skirting around their union only', () => {
    const parts = [rectangle(1000, 1000, 1000, 1000), rectangle(1500, 1000, 1000, 1000)];
    expect(parts.every(part => containsObstacle(room, part))).toBe(true);
    expect(skirtingBoards(project(parts))).toMatchObject({ total: 19000, inner: 4, outer: 4, pieces: 9 });
  });
  // An obstacle drawn with the mouse or typed in the coordinate dialog is not checked with containsObstacle,
  // and validateProject does not check it either, so one outside the room is accepted. It has no floor edge.
  test('[F-52] an obstacle outside the room adds no skirting', () => {
    const outside = rectangle(5000, 500, 600, 600);
    const file = { ...structuredClone(newProject()), room, obstacles: [outside] };
    expect(() => validateProject(file)).not.toThrow();
    expect(skirtingBoards(project([outside]))).toMatchObject({ total: 14000, inner: 4, outer: 0, pieces: 7 });
  });
});

describe('A8 variants from an imported file', () => {
  // The plan (app.js render) and the optimizer zero the grout for panels: `grout: isTiles() ? grout : 0`.
  // The variants table calls variantLayout with the variant's settings as they came from the file.
  // A user expects the table to show what "Wczytaj" (load) then shows on the plan.
  test('[F-57] the variants table computes an imported panels variant like the plan, ignoring a stray grout', () => {
    const base = newProject();
    const straight = { ...base.settings, pattern: 'straight', angle: 0, stagger: 'half', length: 1285, width: 192 };
    const file = structuredClone(base);
    file.planning = { variants: [
      { name: 'bez fugi', material: 'panels', settings: straight },
      { name: 'fuga 4', material: 'panels', settings: { ...straight, grout: 4 } },
      { name: 'fuga 300', material: 'panels', settings: { ...base.settings, grout: 300 } },
      { name: 'fuga tekst', material: 'panels', settings: { ...base.settings, grout: 'x' } }
    ] };
    const project = validateProject(file);
    expect(project.planning.variants.map(v => v.name)).toEqual(['bez fugi', 'fuga 4', 'fuga 300', 'fuga tekst']);
    const results = project.planning.variants.map(variant => {
      const table = variantLayout(project, variant);
      const plan = variantLayout(project, { ...variant, settings: { ...variant.settings, grout: 0 } });
      return { name: variant.name, table: [table.needed, Math.round(table.waste * 100) / 100, table.warnings], plan: [plan.needed, Math.round(plan.waste * 100) / 100, plan.warnings] };
    });
    console.log('[F-57]', JSON.stringify(results));
    // Positive control: the variant without grout matches.
    expect(results[0].table).toEqual(results[0].plan);
    for (const { name, table, plan } of results) expect(table, name).toEqual(plan);
  });
});

describe('A9 time on a large plan', () => {
  // A 50 m × 50 m outline with 149 corners (a saw-tooth top wall) and 50 pillars: inside the import limits
  // (150 corners, 50 obstacles). The plain 50 m × 50 m rectangle with the same planks takes about 0.3 s, so the
  // number of planks is not the problem. The app runs planLayout on the main thread on every edit, so more than
  // a few seconds freezes the page. Budget: 3 s.
  function saw(width, height, teeth) {
    const top = [];
    for (let i = 0; i < teeth; i++) top.push([Math.round(i * width / teeth), 0], [Math.round((i + 0.5) * width / teeth), 100]);
    return [...top, [width, 0], [width, height], [0, height]];
  }
  function pillars(width, height, count) {
    return Array.from({ length: count }, (_, i) => rectangle(
      Math.round(width * ((i % 10) + 0.3) / 10), Math.round(height * (Math.floor(i / 10) + 0.5) / Math.ceil(count / 10)), 450, 450));
  }
  test('a plan over 20 × 20 m or with more than 15 obstacles is not accepted (limit of F-56)', () => {
    const file = room => ({ ...structuredClone(newProject()), template: 'custom', room, obstacles: [] });
    expect(() => validateProject(file(rectangle(0, 0, 20000, 20000)))).not.toThrow();
    expect(() => validateProject(file(rectangle(0, 0, 20001, 5000)))).toThrow();
    const room = rectangle(0, 0, 20000, 20000);
    expect(() => validateProject({ ...file(room), obstacles: pillars(20000, 20000, 15) })).not.toThrow();
    expect(() => validateProject({ ...file(room), obstacles: pillars(20000, 20000, 16) })).toThrow();
  });
  test('[F-56] a plan at the import limits (149 corners, 15 obstacles, 20 m × 20 m) lays out within 3 s', { timeout: 180_000 }, () => {
    const room = saw(20000, 20000, 73), obstacles = pillars(20000, 20000, 15);
    expect(room.length).toBe(149);
    expect(validRing(room)).toBe(true);
    expect(obstacles.every(obstacle => containsObstacle(room, obstacle))).toBe(true);
    const time = (r, o, extra) => {
      const floor = floorGeometry(r, o, 10, []);
      const start = performance.now();
      const result = planLayout(floor.surface, { ...panel, ...extra }, r[0]);
      return { ms: Math.round(performance.now() - start), needed: result.needed, message: result.message, vertices: floor.surface.flat(2).length };
    };
    const plain = time(rectangle(0, 0, 50000, 50000), [], patterns.straight);
    const office = time(saw(20000, 15000, 30), pillars(20000, 15000, 20), patterns.herringbone);
    const limit = time(room, obstacles, patterns.straight);
    console.log('[F-56]', JSON.stringify({ plain, office, limit }));
    expect(plain.message).toBeUndefined();
    expect(limit.message).toBeUndefined();
    expect(limit.needed).toBeGreaterThan(0);
    expect(limit.ms).toBeLessThan(3000);
  });
});

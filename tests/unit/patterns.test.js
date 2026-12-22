import { describe, expect, test } from 'vitest';
import { floorGeometry, patternLattice, planLayout, rectangle } from '../../src/geometry.js';
import { templateGeometry } from '../../src/project.js';

// Phase 3 (P3) of the audit: the four patterns on the "L room with a pillar" template. Findings F-51 to F-69.

const ringArea = ring => Math.abs(ring.reduce((sum, [x, y], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length];
  return sum + x * y2 - x2 * y;
}, 0) / 2);
const surfaceArea = surface => surface.reduce((sum, polygon) =>
  sum + polygon.reduce((a, ring, i) => a + (i === 0 ? 1 : -1) * ringArea(ring), 0), 0);
const usedArea = layout => layout.pieces.reduce((sum, piece) => sum + piece.area, 0);

const panel = { gap: 10, minCut: 100, minWidth: 30, minJoint: 0, offsetX: 0, offsetY: 0, stagger: 'half', mirror: false, grout: 0, cutAngle: 45 };
const { room, obstacles } = templateGeometry('pillar');
const floor = floorGeometry(room, obstacles, panel.gap, []);
const surface = surfaceArea(floor.surface);
// Like the app: anchored at the first corner of the room.
const lay = (extra, where = floor.surface, anchor = room[0]) => planLayout(where, { ...panel, ...extra }, anchor);

const cases = [
  ...['waste', 'half', 'third'].flatMap(stagger => [0, 45, 90].map(angle =>
    ({ pattern: 'straight', length: 1285, width: 192, angle, stagger, minCut: 300, minJoint: stagger === 'waste' ? 300 : 0 }))),
  ...[45, 90, 135].flatMap(angle => [false, true].map(mirror => ({ pattern: 'herringbone', length: 630, width: 126, angle, mirror }))),
  ...[45, 60].flatMap(cutAngle => [0, 90].map(angle => ({ pattern: 'chevron', length: 630, width: 126, angle, cutAngle }))),
  ...[0, 45, 90].map(angle => ({ pattern: 'basket', length: 378, width: 126, angle }))
];
const label = c => `${c.pattern} ${c.angle}°` + (c.stagger ? ' ' + c.stagger : '') + (c.mirror ? ' mirror' : '') + (c.cutAngle ? ' cut ' + c.cutAngle + '°' : '');

describe('B1 coverage and material on the L room with a pillar', () => {
  for (const c of cases) {
    // Expected: the pieces cover the floor without gaps or overlaps, and the counted planks hold at least the
    // area laid (a reused offcut must never claim less material than the floor covered).
    test(`${label(c)}: covers 99.9–100.01% and needed × length × width ≥ area laid`, () => {
      const layout = lay(c);
      expect(layout.message).toBeUndefined();
      const coverage = usedArea(layout) / surface;
      expect(coverage).toBeGreaterThanOrEqual(0.999);
      expect(coverage).toBeLessThanOrEqual(1.0001);
      expect(layout.needed * c.length * c.width).toBeGreaterThanOrEqual(usedArea(layout));
      expect(layout.waste).toBeGreaterThanOrEqual(0);
      expect(layout.waste).toBeLessThan(60);
    });
  }
});

describe('B2 herringbone mirror', () => {
  // The mirrored room: x → 2·anchor − x, with the ring reversed to keep its orientation.
  const anchorX = room[0][0];
  const flip = ring => ring.map(([x, y]) => [2 * anchorX - x, y]).reverse();
  const flipped = floorGeometry(flip(room), obstacles.map(flip), panel.gap, []);
  const boxes = layout => layout.pieces.map(p => [p.box.left, p.box.top, p.box.right, p.box.bottom].map(v => Math.round(v * 10)).join(',')).sort();
  // "Mirror" must reflect the pattern about the anchor: the mirrored layout of the room is exactly the plain
  // layout of the mirror image of the room (with offsetX negated). planLayout returns the pieces in its own
  // (mirrored) coordinates, so the boxes must be identical.
  test('mirror on equals mirror off on the mirror image of the room (45°, 90°, 135°)', () => {
    for (const angle of [45, 90, 135]) {
      for (const [x, y] of [[0, 0], [137, 59]]) {
        const s = { pattern: 'herringbone', length: 630, width: 126, angle, minCut: 300, minWidth: 50 };
        const on = lay({ ...s, mirror: true, offsetX: x, offsetY: y });
        const off = lay({ ...s, mirror: false, offsetX: -x, offsetY: y }, flipped.surface);
        expect(on.mirrorX).toBe(anchorX);
        const round = layout => [layout.needed, Math.round(layout.waste * 1e9) / 1e9, layout.warnings];
        expect(round(on), `${angle}° ${x},${y}`).toEqual(round(off));
        expect(boxes(on), `${angle}° ${x},${y}`).toEqual(boxes(off));
      }
    }
  });
  // The room is not symmetric, so mirroring may change the counts, but by no more than moving the layout does.
  // Reference: needed over a 5 × 5 grid of offsets within one lattice cell, mirror off; 2% margin.
  test('mirror changes needed by no more than moving the layout does', () => {
    for (const angle of [45, 90, 135]) {
      const s = { pattern: 'herringbone', length: 630, width: 126, angle, minCut: 300, minWidth: 50 };
      const { a, b, angle: turn } = patternLattice(s);
      const t = turn * Math.PI / 180;
      const counts = [];
      for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
        const x = i / 5 * a[0] + j / 5 * b[0], y = i / 5 * a[1] + j / 5 * b[1];
        counts.push(lay({ ...s, offsetX: Math.round(x * Math.cos(t) - y * Math.sin(t)), offsetY: Math.round(x * Math.sin(t) + y * Math.cos(t)) }).needed);
      }
      for (const [x, y] of [[0, 0], [41, 17], [82, 34]]) {
        const on = lay({ ...s, mirror: true, offsetX: x, offsetY: y }).needed;
        expect(on, `${angle}° ${x},${y}`).toBeGreaterThanOrEqual(Math.min(...counts) * 0.98);
        expect(on, `${angle}° ${x},${y}`).toBeLessThanOrEqual(Math.max(...counts) * 1.02);
      }
    }
  });
});

describe('B3 periodicity: a full lattice vector from patternLattice gives the same layout', () => {
  // optimizer.js rotates the lattice vectors by `lattice.angle` and adds them to offsetX/offsetY. If the result is
  // not the same layout, the optimizer searches the wrong set of offsets.
  const shifted = (settings, vector, start = [137, 59]) => {
    const { angle } = patternLattice(settings);
    const t = angle * Math.PI / 180;
    const [vx, vy] = vector;
    return lay({ ...settings, offsetX: start[0] + vx * Math.cos(t) - vy * Math.sin(t), offsetY: start[1] + vx * Math.sin(t) + vy * Math.cos(t) });
  };
  const signature = layout => [layout.needed, Math.round(layout.waste * 1e6) / 1e6, layout.warnings];
  const periodic = [
    { pattern: 'straight', length: 1285, width: 192, angle: 0 },
    { pattern: 'straight', length: 1285, width: 192, angle: 45, stagger: 'third' },
    { pattern: 'straight', length: 1285, width: 192, angle: 90, stagger: 'third' },
    { pattern: 'straight', length: 600, width: 600, angle: 45, stagger: 'aligned', grout: 2 },
    { pattern: 'herringbone', length: 630, width: 126, angle: 90 },
    { pattern: 'herringbone', length: 600, width: 140, angle: 45, mirror: true },
    { pattern: 'herringbone', length: 600, width: 140, angle: 135, mirror: true },
    { pattern: 'herringbone', length: 600, width: 140, angle: 135 },
    { pattern: 'chevron', length: 630, width: 126, angle: 0 },
    { pattern: 'chevron', length: 600, width: 120, angle: 90, cutAngle: 60 },
    { pattern: 'chevron', length: 600, width: 120, angle: 0, cutAngle: 60, grout: 2 },
    { pattern: 'basket', length: 378, width: 126, angle: 0 },
    { pattern: 'basket', length: 378, width: 126, angle: 45 }
  ];
  for (const c of periodic) {
    test(`${label(c)}${c.grout ? ' grout' : ''}: shifting by a, b and a + b keeps needed, waste and warnings`, () => {
      const settings = { ...panel, ...c };
      const { a, b } = patternLattice(settings);
      const reference = signature(shifted(settings, [0, 0]));
      for (const vector of [a, b, [a[0] + b[0], a[1] + b[1]]]) expect(signature(shifted(settings, vector)), String(vector)).toEqual(reference);
    });
  }
  // The economical rows ('waste') are a non-periodic sequence that is moved as a block (geometry.js fixedRows),
  // so only a whole plank length along the rows is a symmetry. b = (0, 2 × width) is a search step, not a symmetry.
  test('straight waste: shifting by a whole plank length along the rows keeps the layout', () => {
    const settings = { ...panel, pattern: 'straight', length: 1285, width: 192, angle: 0, stagger: 'waste', minCut: 300, minJoint: 300 };
    const { a } = patternLattice(settings);
    expect(signature(shifted(settings, a))).toEqual(signature(shifted(settings, [0, 0])));
  });
  // The app's default project is herringbone 90° with mirror on. With the mirror, an offset (dx, dy) moves the
  // pattern by (−dx, dy) in its own coordinates, so b = (w, w) becomes (−w, w), which is not a lattice vector.
  test('[F-54] herringbone 90° with mirror: shifting by the lattice vectors a and b keeps the layout', () => {
    for (const [length, width] of [[630, 126], [600, 140]]) {
      const settings = { ...panel, pattern: 'herringbone', length, width, angle: 90, mirror: true };
      const { a, b } = patternLattice(settings);
      // Positive control: the same pattern without the mirror is periodic.
      // patternLattice gives the mirrored pattern its own (mirrored) vectors, so the control uses the plain ones.
      const plain = { ...settings, mirror: false };
      expect(signature(shifted(plain, patternLattice(plain).b))).toEqual(signature(shifted(plain, [0, 0])));
      const reference = signature(shifted(settings, [0, 0]));
      expect({ size: `${length}×${width}`, a: signature(shifted(settings, a)), b: signature(shifted(settings, b)) })
        .toEqual({ size: `${length}×${width}`, a: reference, b: reference });
    }
  });
});

describe('B4 economical rows (stagger waste)', () => {
  // Every counted reuse must pair a row tail with the next row's head, and the two together must fit in one plank.
  // The pieces do not say which rows reuse, so count the row pairs that could: both cut, full width, and
  // head + tail ≤ plank length. `reused` must not exceed that.
  const rows = layout => {
    const byRow = new Map();
    for (const piece of layout.pieces) {
      if (!byRow.has(piece.row)) byRow.set(piece.row, []);
      byRow.get(piece.row).push(piece);
    }
    return [...byRow.entries()].sort(([a], [b]) => a - b).map(([, pieces]) => pieces);
  };
  const outlines = {
    pillar: [room, obstacles],
    L: [templateGeometry('l').room, []],
    U: [[[0, 0], [6000, 0], [6000, 4000], [4000, 4000], [4000, 1500], [2000, 1500], [2000, 4000], [0, 4000]], []]
  };
  test('every counted reuse fits a tail and the next head into one plank', () => {
    const settings = { pattern: 'straight', length: 1285, width: 192, angle: 0, stagger: 'waste', minCut: 300, minJoint: 300 };
    let total = 0;
    for (const [name, [r, o]] of Object.entries(outlines)) {
      for (const [x, y] of [[0, 0], [137, 59], [-400, 0]]) {
        const f = floorGeometry(r, o, panel.gap, []);
        const layout = lay({ ...settings, offsetX: x, offsetY: y }, f.surface, r[0]);
        const list = rows(layout);
        let possible = 0;
        for (let i = 1; i < list.length; i++) {
          const tail = list[i - 1].at(-1), head = list[i][0];
          if (tail.cut && head.cut && Math.abs(tail.width - settings.width) < 1e-6 && Math.abs(head.width - settings.width) < 1e-6
            && head.length + tail.length <= settings.length + 1e-6) possible++;
        }
        expect(layout.reused, `${name} ${x},${y}`).toBeLessThanOrEqual(possible);
        // Every plank is either bought or cut from a reused offcut (F-53: a plank split into two pieces is one plank).
        expect(layout.needed + layout.reused, `${name} ${x},${y}`).toBe(new Set(layout.pieces.map(piece => piece.tile)).size);
        total += layout.reused;
      }
    }
    // Precondition: the economical rows do reuse offcuts in these rooms.
    expect(total).toBeGreaterThan(0);
  });
});

describe('B5 one plank, two pieces', () => {
  // A 50 mm wide obstacle (a pipe box) crosses one row completely. The plank laid over it is cut into a piece left
  // of it and a piece right of it; both come from the same plank, so it is one plank to buy, not two.
  const box = rectangle(0, 0, 4000, 3000);
  const pipe = rectangle(2000, 900, 50, 300);
  const settings = { pattern: 'straight', length: 1285, width: 192, angle: 0 };
  const tilesOf = layout => {
    const tiles = new Map();
    for (const piece of layout.pieces) tiles.set(piece.tile, [...(tiles.get(piece.tile) ?? []), piece]);
    return tiles;
  };
  test('[F-53] a plank split in two by a narrow obstacle counts as one plank', () => {
    // Positive control without the obstacle: one piece per plank.
    const free = lay(settings, floorGeometry(box, [], panel.gap, []).surface, box[0]);
    expect(free.needed).toBe(tilesOf(free).size);
    const layout = lay(settings, floorGeometry(box, [pipe], panel.gap, []).surface, box[0]);
    const tiles = tilesOf(layout);
    const split = [...tiles.values()].filter(pieces => pieces.length > 1);
    // Precondition: exactly one plank is split, into two pieces that fit in one plank together.
    expect(split.length).toBe(1);
    expect(split[0].length).toBe(2);
    expect(split[0][0].length + split[0][1].length).toBeLessThanOrEqual(settings.length);
    expect(layout.reused).toBe(0);
    // Measured on the template for the record.
    const template = Object.fromEntries(cases.filter(c => !c.stagger || c.stagger === 'half').filter(c => c.angle !== 90 || c.pattern !== 'straight')
      .map(c => { const l = lay(c); return [label(c), { needed: l.needed, planks: tilesOf(l).size - l.reused }]; }));
    console.log('[F-53] pillar template, needed vs planks touched:', JSON.stringify(template));
    expect({ needed: layout.needed }).toEqual({ needed: tiles.size });
  });
});

describe('B6 cut or full', () => {
  test('straight panels: full planks are not cut, the row ends are', () => {
    // 2000 × 400, gap 0, anchor (0, 0), 1000 × 200, half stagger: row 1 holds two full planks, row 2 a 500 mm head,
    // a full plank and a 500 mm tail.
    const f = floorGeometry(rectangle(0, 0, 2000, 400), [], 0, []);
    const layout = planLayout(f.surface, { ...panel, gap: 0, pattern: 'straight', length: 1000, width: 200, angle: 0 }, [0, 0]);
    expect(layout.pieces.map(p => [p.row, p.box.left, p.box.right, p.cut])).toEqual([
      [1, 0, 1000, false], [1, 1000, 2000, false],
      [2, 0, 500, true], [2, 500, 1500, false], [2, 1500, 2000, true]
    ]);
    // The half stagger does not reuse offcuts (README: only the economical rows use the rest of the previous row),
    // so the two 500 mm pieces are two planks: 5 planks for 4 planks of floor, 20% waste.
    expect([layout.needed, layout.reused]).toEqual([5, 0]);
    expect(layout.waste).toBeCloseTo(20, 9);
  });
  test('tiles 600 × 600 with a 2 mm grout: whole tiles are not marked as cut', () => {
    // 3010 × 1806 holds exactly 5 × 3 modules of 602 mm, each tile inset by 1 mm.
    const f = floorGeometry(rectangle(0, 0, 3010, 1806), [], 0, []);
    const layout = planLayout(f.surface, { ...panel, gap: 0, pattern: 'straight', length: 600, width: 600, angle: 0, stagger: 'aligned', grout: 2, minWidth: 100 }, [0, 0]);
    expect(layout.pieces.length).toBe(15);
    expect(layout.pieces.filter(p => p.cut)).toEqual([]);
    expect(layout.pieces.every(p => Math.abs(p.area - 360000) < 0.01)).toBe(true);
    expect([layout.needed, layout.warnings]).toEqual([15, 0]);
    expect(layout.waste).toBeCloseTo(0, 6);
  });
  // A piece whose whole plank lies inside the usable floor (10 mm from the walls) is full; one that crosses the
  // boundary is cut. Checked with herringbone 90° (no rotation, so the plank is piece.tile) and with chevron tiles
  // (piece.tile.shape is the inset parallelogram).
  test('herringbone and chevron with grout: planks inside the floor are full, planks across the edge are cut', () => {
    const inside = ([x, y]) => x >= 10 - 1e-6 && x <= 4990 + 1e-6 && y >= 10 - 1e-6 && y <= 3990 + 1e-6;
    const f = floorGeometry(rectangle(0, 0, 5000, 4000), [], 10, []);
    const herringbone = planLayout(f.surface, { ...panel, pattern: 'herringbone', length: 630, width: 126, angle: 90 }, [0, 0]);
    const plank = ({ x, y, length, width, vertical }) => rectangle(x, y, vertical ? width : length, vertical ? length : width);
    const wrong = herringbone.pieces.filter(p => plank(p.tile).every(inside) === p.cut);
    expect(herringbone.pieces.filter(p => !p.cut).length).toBeGreaterThan(100);
    expect(wrong.length).toBe(0);
    const chevron = planLayout(f.surface, { ...panel, pattern: 'chevron', length: 600, width: 120, angle: 0, grout: 2, cutAngle: 60 }, [0, 0]);
    const wrongChevron = chevron.pieces.filter(p => p.tile.shape.every(inside) === p.cut);
    expect(chevron.pieces.filter(p => !p.cut).length).toBeGreaterThan(100);
    expect(wrongChevron.length).toBe(0);
  });
});

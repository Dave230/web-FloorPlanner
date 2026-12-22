import { describe, expect, test } from 'vitest';
import { floorGeometry, planLayout, rectangle } from '../../src/geometry.js';

// Phase 3 (P3) of the audit: the cut warnings at their exact boundaries. Findings F-51 to F-69.
//
// The rooms are rectangles with gap 0 and the anchor at (0, 0), so the cuts are known exactly:
// planks 1000 × 200, straight, angle 0, half stagger. Row 1 starts at x = 0 (planks 0–1000, 1000–2000, then the
// tail), row 2 at x = 500 (a 500 mm head, a full plank, then the tail). The last row is (depth mod 200) wide.
// The code warns when a cut is shorter than `minCut − 1e-5` (or narrower than `minWidth − 1e-5`), so a cut of
// exactly the minimum is fine and 1 mm less is not. A user expects the same: "min. 300 mm" allows 300 mm.

const base = { length: 1000, width: 200, gap: 0, minCut: 300, minWidth: 50, minJoint: 0, offsetX: 0, offsetY: 0,
  pattern: 'straight', angle: 0, stagger: 'half', mirror: false, grout: 0, cutAngle: 45 };
function run(width, depth, extra = {}) {
  const settings = { ...base, ...extra };
  const room = rectangle(0, 0, width, depth);
  const floor = floorGeometry(room, [], settings.gap, []);
  return planLayout(floor.surface, settings, room[0]);
}
const find = (layout, row, left) => layout.pieces.find(p => p.row === row && Math.abs(p.box.left - left) < 1e-6);
const flagged = (layout, reason) => layout.pieces.filter(p => p.reasons.includes(reason));

describe('C1 minimum cut length (za krótka docinka)', () => {
  test('a row-end cut of exactly minCut (300 mm) gets no warning', () => {
    const layout = run(2300, 400);
    const tail = find(layout, 1, 2000);
    expect([tail.length, tail.cut]).toEqual([300, true]);
    expect(tail.reasons).toEqual([]);
    expect(layout.warnings).toBe(0);
  });
  test('a row-end cut of minCut − 1 (299 mm) gets the warning', () => {
    const layout = run(2299, 400);
    const tail = find(layout, 1, 2000);
    expect([tail.length, tail.cut]).toEqual([299, true]);
    expect(tail.reasons).toEqual(['za krótka docinka']);
    expect(layout.warnings).toBe(1);
  });
  test('with a 10 mm gap (Clipper offset) a cut of exactly minCut still passes and 1 mm less does not', () => {
    // 2320 wide, gap 10: the floor runs from x 10 to 2310, so the row-1 tail is 2000–2310 = 310 mm.
    const exact = run(2320, 420, { gap: 10, minCut: 310, minWidth: 0 });
    expect(find(exact, 1, 2000).length).toBeCloseTo(310, 9);
    expect(flagged(exact, 'za krótka docinka')).toEqual([]);
    const short = run(2320, 420, { gap: 10, minCut: 311, minWidth: 0 });
    // Rows 1 and 3 (y 10–200 and 400–410) start at x = 0 and end with the 310 mm tail.
    expect(flagged(short, 'za krótka docinka').map(p => [p.row, Math.round(p.length)])).toEqual([[1, 310], [3, 310]]);
  });
});

describe('C2 minimum cut width (za wąska docinka)', () => {
  test('a last row of exactly minWidth (50 mm) gets no warning', () => {
    const layout = run(2300, 450);
    const last = layout.pieces.filter(p => p.row === 3);
    expect(last.map(p => [p.width, p.cut])).toEqual([[50, true], [50, true], [50, true]]);
    expect(flagged(layout, 'za wąska docinka')).toEqual([]);
    expect(layout.warnings).toBe(0);
  });
  test('a last row of minWidth − 1 (49 mm) warns on each of its three pieces', () => {
    const layout = run(2300, 449);
    expect(flagged(layout, 'za wąska docinka').map(p => [p.row, p.width])).toEqual([[3, 49], [3, 49], [3, 49]]);
    expect(layout.warnings).toBe(3);
  });
});

describe('C3 minimum joint offset (za mała mijanka spoin)', () => {
  // Third stagger with 900 mm planks: row 1 seams at x = 900, row 2 seams at 300 and 1200. The nearest pair
  // (900 above, 1200 below) is 300 mm apart.
  test('a seam offset of exactly minJoint (300 mm) gets no warning', () => {
    const layout = run(1800, 400, { length: 900, stagger: 'third', minJoint: 300, minCut: 0 });
    expect(layout.pieces.filter(p => p.row === 2).map(p => [p.box.left, p.box.right])).toEqual([[0, 300], [300, 1200], [1200, 1800]]);
    expect(flagged(layout, 'za mała mijanka spoin')).toEqual([]);
    expect(layout.warnings).toBe(0);
  });
  test('minJoint 301 against a 300 mm offset flags both pieces at the 1200 mm seam of row 2', () => {
    const layout = run(1800, 400, { length: 900, stagger: 'third', minJoint: 301, minCut: 0 });
    expect(flagged(layout, 'za mała mijanka spoin').map(p => [p.row, p.box.left, p.box.right])).toEqual([[2, 300, 1200], [2, 1200, 1800]]);
    expect(layout.warnings).toBe(2);
  });
  test('a seam offset of minJoint − 1 (897 mm planks: 299 mm) against minJoint 300 is flagged', () => {
    const layout = run(1794, 400, { length: 897, stagger: 'third', minJoint: 300, minCut: 0 });
    expect(flagged(layout, 'za mała mijanka spoin').map(p => [p.row, p.box.left, p.box.right])).toEqual([[2, 299, 1196], [2, 1196, 1794]]);
  });
});

describe('C4 what the warning count counts', () => {
  test('warnings counts pieces, not reasons', () => {
    // 2299 × 449: the row-1 tail is short, the three pieces of row 3 are narrow and its tail is also short.
    const layout = run(2299, 449);
    const reasons = layout.pieces.reduce((sum, p) => sum + p.reasons.length, 0);
    expect(reasons).toBe(5);
    expect(layout.warnings).toBe(4);
    expect(find(layout, 3, 2000).reasons).toEqual(['za krótka docinka', 'za wąska docinka']);
  });
  // Half stagger with 600 mm planks gives 300 mm offsets. With minJoint 400 a full plank in row 2 is too close to
  // a seam at both of its ends. The tooltip on the plan shows `reasons.join(', ')` (app.js), so a user expects each
  // reason once, not "za mała mijanka spoin, za mała mijanka spoin".
  test('[F-55] a piece too close to seams at both ends lists "za mała mijanka spoin" once', () => {
    const layout = run(2000, 400, { length: 600, minJoint: 400, minCut: 0 });
    const row2 = layout.pieces.filter(p => p.row === 2);
    // Precondition: every piece of row 2 has the joint warning, and the warning count is per piece.
    expect(row2.every(p => p.reasons.includes('za mała mijanka spoin'))).toBe(true);
    expect(layout.warnings).toBe(row2.length);
    expect(row2.map(p => [p.box.left, p.reasons])).toEqual(row2.map(p => [p.box.left, [...new Set(p.reasons)]]));
  });
});

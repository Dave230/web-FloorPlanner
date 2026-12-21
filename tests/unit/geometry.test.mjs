import assert from 'node:assert/strict';
import { test } from 'node:test';
import { floorGeometry, planLayout, rectangle } from '../../src/geometry.js';

const room = [[0, 0], [5600, 0], [5600, 2600], [3900, 2600], [3900, 3850], [0, 3850]];
const obstacle = rectangle(1150, 2300, 450, 450);
const base = { gap: 10, minCut: 100, minWidth: 30, minJoint: 0, offsetX: 0, offsetY: 0, stagger: 'half', mirror: false, grout: 0, cutAngle: 45 };

const ringArea = ring => Math.abs(ring.reduce((sum, [x, y], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length];
  return sum + x * y2 - x2 * y;
}, 0) / 2);
const surfaceArea = surface => surface.reduce((sum, polygon) => sum + polygon.reduce((a, ring, i) => a + (i === 0 ? 1 : -1) * ringArea(ring), 0), 0);

function layoutFor(extra) {
  const settings = { ...base, ...extra };
  const floor = floorGeometry(room, [obstacle], settings.gap, []);
  return { settings, layout: planLayout(floor.surface, settings, [0, 0]), surface: surfaceArea(floor.surface) };
}

// Every pattern must cover the floor without gaps or overlaps (with a grout the pieces are inset, so a little less).
const patterns = [
  ['straight', { pattern: 'straight', length: 1220, width: 193, angle: 0 }, 0.999],
  ['straight, economical rows', { pattern: 'straight', length: 1285, width: 192, angle: 0, stagger: 'waste', minCut: 300, minJoint: 300 }, 0.999],
  ['herringbone 90', { pattern: 'herringbone', length: 630, width: 126, angle: 90, mirror: true }, 0.999],
  ['herringbone 45', { pattern: 'herringbone', length: 630, width: 126, angle: 45 }, 0.999],
  ['herringbone 135', { pattern: 'herringbone', length: 630, width: 126, angle: 135 }, 0.999],
  ['chevron 45', { pattern: 'chevron', length: 630, width: 126, angle: 0, cutAngle: 45 }, 0.999],
  ['chevron 60', { pattern: 'chevron', length: 600, width: 120, angle: 0, cutAngle: 60 }, 0.999],
  ['basket of 3', { pattern: 'basket', length: 378, width: 126, angle: 0 }, 0.999],
  ['tiles with grout', { pattern: 'straight', length: 600, width: 600, angle: 0, stagger: 'aligned', grout: 2 }, 0.96]
];
for (const [name, extra, minimum] of patterns) {
  test(`pattern coverage: ${name}`, () => {
    const { layout, surface } = layoutFor(extra);
    assert.equal(layout.message, undefined);
    assert.ok(layout.needed > 0);
    const covered = layout.pieces.reduce((sum, piece) => sum + piece.area, 0);
    assert.ok(covered / surface >= minimum && covered / surface <= 1.0001, `coverage ${covered / surface}`);
    assert.ok(layout.waste >= 0 && layout.waste < 60, `waste ${layout.waste}`);
  });
}

test('the economical stagger reuses offcuts and needs fewer panels than the half-length stagger', () => {
  const economical = layoutFor({ pattern: 'straight', length: 1285, width: 192, angle: 0, stagger: 'waste', minCut: 300, minJoint: 300 }).layout;
  const half = layoutFor({ pattern: 'straight', length: 1285, width: 192, angle: 0, stagger: 'half', minCut: 300, minJoint: 300 }).layout;
  assert.ok(economical.reused > 0);
  assert.ok(economical.needed < half.needed);
});

test('a wrong basket length or a chevron shorter than it is wide gives a message, not a layout', () => {
  assert.match(layoutFor({ pattern: 'basket', length: 600, width: 126, angle: 0 }).layout.message, /wielokrotno/);
  assert.match(layoutFor({ pattern: 'chevron', length: 100, width: 126, angle: 0 }).layout.message, /wi.ksza/);
});

test('moving the layout changes the cuts but still covers the floor', () => {
  const moved = layoutFor({ pattern: 'herringbone', length: 630, width: 126, angle: 90, offsetX: 137, offsetY: 59 });
  const covered = moved.layout.pieces.reduce((sum, piece) => sum + piece.area, 0);
  assert.ok(covered / moved.surface > 0.999);
});

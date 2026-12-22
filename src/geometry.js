import clipping from 'polygon-clipping';
import Clipper from 'clipper-lib';

const precision = 100;
const epsilon = 0.00001;
const maxCandidates = 24000;
const mod = (value, period) => ((value % period) + period) % period;

export function rectangle(x, y, w, h) {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

export function bounds(points) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [x, y] of points) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  return { left, top, right, bottom };
}

function signedArea(ring) {
  return ring.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = ring[(i + 1) % ring.length];
    return sum + x * nextY - y * nextX;
  }, 0) / 2;
}

function polygonArea([outer, ...holes]) {
  return Math.abs(signedArea(outer)) - holes.reduce((sum, ring) => sum + Math.abs(signedArea(ring)), 0);
}

function cross([ax, ay], [bx, by], [cx, cy]) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(a, b, point) {
  const {left, top, right, bottom} = bounds([a, b]);
  return cross(a, b, point) === 0 && point[0] >= left && point[0] <= right && point[1] >= top && point[1] <= bottom;
}

function intersects(a, b, c, d) {
  return (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0)
    || onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b);
}

export function projectOntoEdge([x, y], [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const factor = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
  return [ax + factor * dx, ay + factor * dy];
}

function distance([x, y], [otherX, otherY]) {
  return Math.hypot(x - otherX, y - otherY);
}

export function wallClearances(room, obstacle) {
  return room.map((a, wall) => {
    const b = room[(wall + 1) % room.length];
    let nearest = { wall, distance: Infinity };
    for (let i = 0; i < obstacle.length; i++) {
      const c = obstacle[i], d = obstacle[(i + 1) % obstacle.length];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) {
        return { wall, distance: 0 };
      }
      for (const [from, to] of [
        [projectOntoEdge(c, a, b), c], [projectOntoEdge(d, a, b), d],
        [a, projectOntoEdge(a, c, d)], [b, projectOntoEdge(b, c, d)]
      ]) {
        const gap = distance(from, to);
        if (gap < nearest.distance) nearest = { from, to, wall, distance: gap };
      }
    }
    return nearest;
  });
}

export function containsObstacle(room, obstacle) {
  return clipping.difference([obstacle], [room]).every(polygon => polygonArea(polygon) < epsilon);
}

// A room fits in 20 × 20 m. Bigger plans take seconds to lay out in the browser (F-56) and are not one room.
export const maxRoomSize = 20000;
// At most 15 obstacles (pillars, chimneys, islands): each one adds clipping work to every plank (F-56).
export const maxObstacles = 15;
export function roomFits(ring) {
  const { left, top, right, bottom } = bounds(ring);
  return right - left <= maxRoomSize && bottom - top <= maxRoomSize;
}

export function validRing(ring) {
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 150) return false;
  if (!ring.every(point => Array.isArray(point) && point.length === 2
    && point.every(value => Number.isInteger(value) && Math.abs(value) <= 100000))) return false;
  if (new Set(ring.map(point => point.join(','))).size !== ring.length || signedArea(ring) === 0) return false;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], previous = ring[(i + ring.length - 1) % ring.length];
    if (onSegment(a, b, previous) || onSegment(previous, a, b)) return false;
    for (let j = i + 2; j < ring.length; j++) {
      if (i === 0 && j === ring.length - 1) continue;
      if (intersects(a, b, ring[j], ring[(j + 1) % ring.length])) return false;
    }
  }
  return true;
}

function offsetRing(ring, delta) {
  if (!delta) return [[ring]];
  const path = ring.map(([x, y]) => ({ X: x * precision, Y: y * precision }));
  if (!Clipper.Clipper.Orientation(path)) path.reverse();
  const offsetter = new Clipper.ClipperOffset(2, 0.25 * precision);
  offsetter.AddPath(path, Clipper.JoinType.jtRound, Clipper.EndType.etClosedPolygon);
  const solution = new Clipper.PolyTree();
  offsetter.Execute(solution, delta * precision);
  return Clipper.JS.PolyTreeToExPolygons(solution).map(({outer, holes}) =>
    [outer, ...holes].map(part => part.map(({X, Y}) => [X / precision, Y / precision]))
  );
}

export function floorGeometry(room, obstacles, gap, joints = []) {
  const usable = offsetRing(room, -gap);
  const blockers = [...obstacles.flatMap(obstacle => offsetRing(obstacle, gap)), ...joints.map(ring => [ring])];
  const surface = blockers.length && usable.length ? clipping.difference(usable, ...blockers) : usable;
  const net = obstacles.length ? clipping.difference([room], ...obstacles.map(obstacle => [obstacle])) : [[room]];
  return { surface, area: net.reduce((sum, polygon) => sum + polygonArea(polygon), 0) };
}

function rotate([x, y], angle) {
  const a = angle * Math.PI / 180;
  const cos = Math.round(Math.cos(a) * 1e12) / 1e12;
  const sin = Math.round(Math.sin(a) * 1e12) / 1e12;
  return [x * cos - y * sin, x * sin + y * cos];
}

function piecesInTile(surface, tile, settings) {
  const { x, y, length, width, vertical, row, shade } = tile;
  const grout = settings.grout ?? 0;
  const w = (vertical ? width : length) - grout, h = (vertical ? length : width) - grout;
  return clipping.intersection(surface, [rectangle(x + grout / 2, y + grout / 2, w, h)]).flatMap(polygon => {
    const area = polygonArea(polygon);
    if (area < epsilon) return [];
    const box = bounds(polygon[0]);
    const cutLength = vertical ? box.bottom - box.top : box.right - box.left;
    const cutWidth = vertical ? box.right - box.left : box.bottom - box.top;
    const cut = area < w * h - 0.01;
    const reasons = [];
    if (cut && cutLength < settings.minCut - epsilon) reasons.push('za krótka docinka');
    if (cut && cutWidth < settings.minWidth - epsilon) reasons.push('za wąska docinka');
    if (cut && settings.pattern === 'herringbone' && area < w * h * .12 && area < cutLength * cutWidth * .68) {
      reasons.push('mała docinka ukośna');
    }
    return [{ polygon, box, tile, row, shade, area, length: cutLength, width: cutWidth, cut, reasons }];
  });
}

// Extent of a ring along a plank axis (unit vector) and across it.
function extentAlong(points, axis) {
  let minAlong = Infinity, maxAlong = -Infinity, minAcross = Infinity, maxAcross = -Infinity;
  for (const [x, y] of points) {
    const along = x * axis[0] + y * axis[1], across = -x * axis[1] + y * axis[0];
    minAlong = Math.min(minAlong, along); maxAlong = Math.max(maxAlong, along);
    minAcross = Math.min(minAcross, across); maxAcross = Math.max(maxAcross, across);
  }
  return { length: maxAlong - minAlong, width: maxAcross - minAcross };
}

// A tile whose ends are cut at an angle (chevron): the tile is a parallelogram given by `ring`,
// `axis` is the unit vector along its long edges.
function piecesInSlantedTile(surface, tile, settings) {
  const { ring, axis, row, shade } = tile;
  const grout = settings.grout ?? 0;
  const shape = grout ? offsetRing(ring, -grout / 2)[0]?.[0] : ring;
  if (!shape) return [];
  const nominalLength = settings.length - grout, nominalWidth = settings.width - grout;
  const overhang = extentAlong(shape, axis).length - nominalLength;
  const fullArea = Math.abs(signedArea(shape));
  const slanted = { ...tile, shape, nominalLength, nominalWidth };
  return clipping.intersection(surface, [shape]).flatMap(polygon => {
    const area = polygonArea(polygon);
    if (area < epsilon) return [];
    const extent = extentAlong(polygon[0], axis);
    const cutLength = extent.length - overhang, cutWidth = extent.width;
    const cut = area < fullArea - 0.01;
    const reasons = [];
    if (cut && cutLength < settings.minCut - epsilon) reasons.push('za krótka docinka');
    if (cut && cutWidth < settings.minWidth - epsilon) reasons.push('za wąska docinka');
    return [{ polygon, box: bounds(polygon[0]), tile: slanted, row, shade, area, length: cutLength, width: cutWidth, cut, reasons }];
  });
}

function rowTiles(surface, box, y, start, row, settings) {
  const { length, width } = settings;
  const first = Math.floor((box.left - start) / length);
  const end = Math.ceil((box.right - start) / length);
  const pieces = [];
  for (let i = first; i < end; i++) {
    const x = start + i * length;
    pieces.push(...piecesInTile(surface, { x, y, length, width, row, shade: mod(i * 3 + row * 7, 9) }, settings));
  }
  return pieces;
}

function rectangularEnd(piece, side, width, length) {
  if (!piece?.cut || Math.abs(piece.width - width) > epsilon) return false;
  if (Math.abs(piece.area - piece.length * width) > 0.01) return false;
  const x = side === 'left' ? piece.tile.x : piece.tile.x + length;
  return Math.abs(piece.box[side] - x) < epsilon;
}

function seamsAtEdge(pieces, edge, y) {
  const seams = new Map();
  for (const piece of pieces) {
    for (const x of [piece.tile.x, piece.tile.x + piece.tile.length]) {
      if (Math.abs(piece.box[edge] - y) > epsilon) continue;
      if (!piece.polygon[0].some(point => Math.abs(point[0] - x) < epsilon && Math.abs(point[1] - y) < epsilon)) continue;
      const key = Math.round(x * 1e5);
      if (!seams.has(key)) seams.set(key, { x, sides: new Set(), pieces: [] });
      const seam = seams.get(key);
      seam.sides.add(x === piece.tile.x ? 'right' : 'left');
      seam.pieces.push(piece);
    }
  }
  return [...seams.values()].filter(seam => seam.sides.size === 2);
}

function straightLayout(surface, box, settings, origin, fixedRows) {
  const { length, width, stagger, minCut, minJoint } = settings;
  const top = Math.floor((box.top - origin[1]) / width);
  const bottom = Math.ceil((box.bottom - origin[1]) / width);
  if ((bottom - top) * (Math.ceil((box.right - box.left) / length) + 2) > maxCandidates) return null;
  const pieces = [];
  const phases = new Map();
  let previous = [], previousStart = origin[0], reused = 0;
  for (let index = top; index < bottom; index++) {
    const row = index - top + 1;
    const y = origin[1] + index * width;
    const cycle = stagger === 'third' ? 3 : stagger === 'aligned' ? 1 : 2;
    let start = origin[0] + mod(index, cycle) * length / cycle;
    let current;
    if (stagger === 'waste') {
      start = row === 1 ? origin[0] : previousStart + length / 2;
      const tail = previous.at(-1);
      if (fixedRows) {
        const closest = Math.max(fixedRows.first, Math.min(fixedRows.last, index));
        start = origin[0] + fixedRows.phases.get(closest) + (index - closest) * length / 2;
      } else if (rectangularEnd(tail, 'left', width, length)) {
        const remainder = length - tail.length;
        const strip = clipping.intersection(surface, [rectangle(box.left, y, box.right - box.left, width)]);
        const leadingX = strip.length ? bounds(strip.flat(2)).left : null;
        if (leadingX !== null && remainder >= minCut) {
          const candidate = leadingX + remainder;
          const difference = mod(candidate - previousStart, length);
          if (Math.min(difference, length - difference) >= minJoint - epsilon) {
            const attempted = rowTiles(surface, box, y, candidate, row, settings);
            const head = attempted[0];
            if (rectangularEnd(head, 'right', width, length) && Math.abs(head.length - remainder) < epsilon) {
              current = attempted;
              start = candidate;
            }
          }
        }
      }
    }
    current ??= rowTiles(surface, box, y, start, row, settings);
    if (stagger === 'waste') {
      phases.set(index, mod(start - origin[0], length));
      const tail = previous.at(-1), head = current[0];
      const shift = mod(start - previousStart, length);
      // A reuse saves a plank only when the head is the only piece of its plank (and the tail of its own):
      // otherwise the plank is still needed for its other piece.
      const alone = piece => piece && [previous, current].every(row => row.filter(other => other.tile === piece.tile).length <= 1);
      if (alone(tail) && alone(head) && rectangularEnd(tail, 'left', width, length) && rectangularEnd(head, 'right', width, length)
          && Math.min(shift, length - shift) >= minJoint - epsilon
          && head.length >= minCut - epsilon && head.length + tail.length <= length + epsilon) reused++;
    }
    if (previous.length && current.length && minJoint > 0) {
      const above = seamsAtEdge(previous, 'bottom', y).sort((a, b) => a.x - b.x);
      const below = seamsAtEdge(current, 'top', y).sort((a, b) => a.x - b.x);
      let a = 0;
      for (const seam of below) {
        while (a < above.length && above[a].x <= seam.x - minJoint + epsilon) a++;
        if (a < above.length && Math.abs(seam.x - above[a].x) < minJoint - epsilon) {
          for (const piece of seam.pieces) piece.reasons.push('za mała mijanka spoin');
        }
      }
    }
    pieces.push(...current);
    previous = current;
    previousStart = start;
  }
  return { pieces, reused, phases, first: top, last: bottom - 1 };
}

function herringboneLayout(surface, box, settings, origin) {
  const { length, width } = settings;
  // Two perpendicular planks per cell tile the plane along vectors (w,w) and (l,-l).
  const minBand = Math.floor((box.left - box.bottom - origin[0] + origin[1]) / (2 * length)) - 1;
  const maxBand = Math.ceil((box.right - box.top - origin[0] + origin[1]) / (2 * length));
  const minStep = Math.floor((box.left + box.top - origin[0] - origin[1] - length - width) / (2 * width));
  const maxStep = Math.ceil((box.right + box.bottom - origin[0] - origin[1]) / (2 * width));
  if ((maxBand - minBand + 1) * (maxStep - minStep + 1) * 2 > maxCandidates) return null;
  const pieces = [];
  for (let band = minBand; band <= maxBand; band++) {
    for (let step = minStep; step <= maxStep; step++) {
      const x = origin[0] + step * width + band * length;
      const y = origin[1] + step * width - band * length;
      const row = band - minBand + 1;
      const shade = mod(step * 7 + band * 3, 9);
      if (x + length > box.left && x < box.right && y + width > box.top && y < box.bottom) {
        pieces.push(...piecesInTile(surface, { x, y, length, width, row, shade }, settings));
      }
      if (x + length + width > box.left && x + length < box.right && y + width > box.top && y - length + width < box.bottom) {
        pieces.push(...piecesInTile(surface, { x: x + length, y: y - length + width, length, width, row, shade: mod(shade + 4, 9), vertical: true }, settings));
      }
    }
  }
  const firstRow = pieces.reduce((min, piece) => Math.min(min, piece.row), Infinity);
  pieces.forEach(piece => { piece.row -= firstRow - 1; });
  return { pieces, reused: 0 };
}

// Chevron: two mirrored parallelogram planks meet along a vertical spine, forming a V; V-shaped spines
// repeat every 2 * run, and the planks stack along each spine every `step`.
function chevronLayout(surface, box, settings, origin) {
  const { length, width } = settings;
  const theta = (settings.cutAngle ?? 45) * Math.PI / 180;
  const sin = Math.sin(theta), cos = Math.cos(theta);
  const run = length * sin, rise = length * cos, step = width / sin;
  const minSpine = Math.floor((box.left - origin[0]) / (2 * run)) - 1;
  const maxSpine = Math.ceil((box.right - origin[0]) / (2 * run)) + 1;
  const minStack = Math.floor((box.top - origin[1] - rise - step) / step);
  const maxStack = Math.ceil((box.bottom - origin[1]) / step);
  if ((maxSpine - minSpine + 1) * 2 * (maxStack - minStack + 1) > maxCandidates) return null;
  const pieces = [];
  for (let spine = minSpine; spine <= maxSpine; spine++) {
    const x = origin[0] + spine * 2 * run;
    for (const side of [-1, 1]) {
      const far = x + side * run;
      if (Math.max(x, far) < box.left || Math.min(x, far) > box.right) continue;
      const lane = spine * 2 + (side > 0 ? 1 : 0);
      for (let stack = minStack; stack <= maxStack; stack++) {
        const y = origin[1] + stack * step;
        if (y + rise + step < box.top || y > box.bottom) continue;
        const ring = [[x, y], [far, y + rise], [far, y + rise + step], [x, y + step]];
        pieces.push(...piecesInSlantedTile(surface, { ring, axis: [side * sin, cos], row: lane, shade: mod(stack * 3 + lane * 4, 9) }, settings));
      }
    }
  }
  const firstRow = pieces.reduce((min, piece) => Math.min(min, piece.row), Infinity);
  pieces.forEach(piece => { piece.row -= firstRow - 1; });
  return { pieces, reused: 0 };
}

// Basket weave: square blocks of k planks, alternately laid horizontally and vertically.
function basketLayout(surface, box, settings, origin) {
  const { length: side, width } = settings;
  const count = Math.round(side / width);
  const minI = Math.floor((box.left - origin[0]) / side), maxI = Math.ceil((box.right - origin[0]) / side);
  const minJ = Math.floor((box.top - origin[1]) / side), maxJ = Math.ceil((box.bottom - origin[1]) / side);
  if ((maxI - minI + 1) * (maxJ - minJ + 1) * count > maxCandidates) return null;
  const pieces = [];
  for (let j = minJ; j < maxJ; j++) {
    for (let i = minI; i < maxI; i++) {
      const bx = origin[0] + i * side, by = origin[1] + j * side;
      const horizontal = mod(i + j, 2) === 0;
      for (let m = 0; m < count; m++) {
        const tile = horizontal
          ? { x: bx, y: by + m * width, length: side, width, row: j - minJ + 1, shade: mod(i * 3 + j * 5 + m * 2, 9) }
          : { x: bx + m * width, y: by, length: side, width, vertical: true, row: j - minJ + 1, shade: mod(i * 3 + j * 5 + m * 2, 9) };
        pieces.push(...piecesInTile(surface, tile, settings));
      }
    }
  }
  return { pieces, reused: 0 };
}

// Translation vectors that map the pattern onto itself, used to search layout offsets.
export function patternLattice(settings) {
  const grout = settings.grout ?? 0;
  const length = settings.length + grout, width = settings.width + grout;
  if (settings.pattern === 'herringbone') {
    const angle = settings.angle === 90 ? 0 : settings.angle;
    // A mirrored herringbone is laid in the mirror image of the room (x → 2·anchor − x), so an offset (dx, dy) moves
    // the pattern by (−dx, dy). Mirroring the vectors and the angle gives the offsets that map it onto itself (F-54).
    return settings.mirror
      ? { a: [-length, -length], b: [-width, width], angle: -angle }
      : { a: [length, -length], b: [width, width], angle };
  }
  if (settings.pattern === 'chevron') {
    const theta = (settings.cutAngle ?? 45) * Math.PI / 180;
    return { a: [2 * length * Math.sin(theta), 0], b: [0, width / Math.sin(theta)], angle: settings.angle };
  }
  if (settings.pattern === 'basket') return { a: [length, length], b: [length, -length], angle: settings.angle };
  const rowCycle = settings.stagger === 'third' ? 3 : settings.stagger === 'aligned' ? 1 : 2;
  return { a: [length, 0], b: [0, width * rowCycle], angle: settings.angle };
}

export function planLayout(surface, settings, anchor = [0, 0]) {
  const { length, width, pattern, angle, offsetX, offsetY, grout = 0 } = settings;
  const kind = grout ? 'płytki' : 'panele';
  const empty = { pieces: [], needed: 0, reused: 0, waste: 0, warnings: 0, rotation: 0 };
  if (!surface.length) return { ...empty, message: 'Po odjęciu dylatacji i przeszkód nie ma miejsca na ' + kind + '.' };
  if (pattern === 'herringbone' && length <= width) return { ...empty, message: 'W jodełce długość musi być większa od szerokości.' };
  // Jodełka 90° uses board axes parallel/perpendicular to X; 45° and 135° rotate the whole pattern.
  if (pattern === 'chevron' && length <= width) return { ...empty, message: 'W chevronie długość musi być większa od szerokości.' };
  if (pattern === 'basket') {
    // A block is a square of k planks: length = k * width (+ the grout between k planks).
    const count = Math.min(6, Math.max(2, Math.round((length + grout) / (width + grout))));
    const expected = count * (width + grout) - grout;
    if (Math.abs(expected - length) > 0.5) {
      return { ...empty, message: 'W koszyku długość musi być wielokrotnością szerokości' + (grout ? ' z fugami' : '')
        + ' (od 2 do 6 elementów w bloku). Dla ' + count + ' elementów wpisz długość ' + Math.round(expected) + ' mm.' };
    }
  }
  const rotation = pattern === 'herringbone' && angle === 90 ? 0 : angle;
  const mirrorX = pattern === 'herringbone' && settings.mirror ? anchor[0] : null;
  const local = ([x, y]) => rotate([mirrorX === null ? x : 2 * mirrorX - x, y], -rotation);
  const coordinates = surface.map(polygon => polygon.map(ring => ring.map(local)));
  const box = bounds(coordinates.flat(2));
  const origin = local([anchor[0] + offsetX, anchor[1] + offsetY]);
  // Keep the economical row sequence while moving it as a block. Recheck
  // which of the shifted cuts still fit an offcut at their new positions.
  const fixedRows = pattern === 'straight' && settings.stagger === 'waste' && (offsetX || offsetY)
    ? straightLayout(coordinates, box, settings, rotate(anchor, -rotation))
    : undefined;
  // Tile the plane with full modules, then inset each piece by half the grout
  // width. Adjacent modules contribute one half each, even in herringbone.
  const modules = grout ? { ...settings, length: length + grout, width: width + grout, minJoint: 0 } : settings;
  const result = pattern === 'straight' ? straightLayout(coordinates, box, modules, origin, fixedRows)
    : pattern === 'chevron' ? chevronLayout(coordinates, box, modules, origin)
      : pattern === 'basket' ? basketLayout(coordinates, box, modules, origin)
        : herringboneLayout(coordinates, box, modules, origin);
  if (!result) return { ...empty, message: 'Zbyt dużo elementów do wyświetlenia. Zwiększ ich rozmiar lub zmniejsz rzut.' };
  const { pieces, reused } = result;
  // One plank (tile) can give several pieces when an obstacle or a notch splits it: count planks, not pieces.
  // All pieces of one plank share its tile object (piecesInTile / piecesInSlantedTile create it once).
  const planks = new Set(pieces.map(piece => piece.tile)).size;
  const needed = planks - reused;
  const material = needed * length * width;
  const used = pieces.reduce((sum, piece) => sum + piece.area, 0);
  return {
    pieces, needed, reused, rotation, mirrorX,
    waste: material ? Math.max(0, 100 * (1 - used / material)) : 0,
    warnings: pieces.filter(piece => piece.reasons.length).length
  };
}

import { bounds } from './geometry.js';

const decimal = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1, useGrouping: false });
export const fmt = number => decimal.format(number);

export function worldPoint([x, y], layout) {
  const angle = layout.rotation * Math.PI / 180;
  const sx = x * Math.cos(angle) - y * Math.sin(angle), sy = x * Math.sin(angle) + y * Math.cos(angle);
  return [layout.mirrorX == null ? sx : 2 * layout.mirrorX - sx, sy];
}

export function center(ring) {
  const box = bounds(ring);
  return [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
}

// Numbers pieces row by row, starting from the row closest to the start point.
// `row` is the layout's own row index; `rowNumber` is the row's position in the mounting order.
export function orderPieces(layout, start) {
  const groups = new Map();
  for (const piece of layout.pieces) {
    const [x, y] = worldPoint(center(piece.polygon[0]), layout);
    const row = groups.get(piece.row) ?? [];
    row.push({ ...piece, distance: Math.hypot(x - start[0], y - start[1]) });
    groups.set(piece.row, row);
  }
  const rows = [...groups.values()].map(row => row.sort((a, b) => a.distance - b.distance));
  rows.sort((a, b) => a[0].distance - b[0].distance);
  let number = 0;
  return rows.flatMap((row, i) => row.map(piece => ({ ...piece, number: ++number, rowNumber: i + 1 })));
}

// A cut piece in its own frame (the plank's long axis is horizontal), with the removed part,
// edge dimensions and a short description. Renderers add their own label offsets.
export function cutFigure(piece, grout = 0) {
  const { tile } = piece;
  let map, ghost, fullLength, fullWidth;
  if (tile.shape) {
    // Slanted tile (chevron): the frame follows the plank's long axis.
    const [ox, oy] = tile.ring[0], [ux, uy] = tile.axis;
    map = ([x, y]) => [(x - ox) * ux + (y - oy) * uy, -(x - ox) * uy + (y - oy) * ux];
    ghost = tile.shape.map(map);
    fullLength = tile.nominalLength;
    fullWidth = tile.nominalWidth;
  } else {
    map = ([x, y]) => tile.vertical ? [y - tile.y, -(x - tile.x)] : [x - tile.x, y - tile.y];
    const w = (tile.vertical ? tile.width : tile.length) - grout;
    const h = (tile.vertical ? tile.length : tile.width) - grout;
    const x0 = tile.x + grout / 2, y0 = tile.y + grout / 2;
    ghost = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]].map(map);
    fullLength = tile.vertical ? h : w;
    fullWidth = tile.vertical ? w : h;
  }
  const outline = piece.polygon.map(ring => ring.map(map));

  const ring = outline[0].slice(0, -1);
  let signed = 0;
  ring.forEach(([x, y], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    signed += x * y2 - x2 * y;
  });
  const labels = [], seen = new Set();
  let orthogonal = true;
  ring.forEach(([x, y], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    const dx = x2 - x, dy = y2 - y, length = Math.hypot(dx, dy);
    if (length < 1) return;
    const angle = ((Math.atan2(dy, dx) * 180 / Math.PI + 90) % 180 + 180) % 180 - 90;
    const straight = Math.abs(angle) < .05 || Math.abs(Math.abs(angle) - 90) < .05;
    if (!straight) orthogonal = false;
    const key = Math.round(length * 2) + '@' + Math.round(angle);
    if (seen.has(key)) return;
    seen.add(key);
    const sign = signed > 0 ? 1 : -1;
    const nx = sign * dy / length, ny = -sign * dx / length;
    labels.push({
      x: (x + x2) / 2, y: (y + y2) / 2,
      text: fmt(length) + (straight ? '' : ' · ' + fmt(Math.abs(angle)) + '°'),
      ax: nx > .5 ? 'start' : nx < -.5 ? 'end' : 'middle',
      ay: ny > .5 ? 'below' : ny < -.5 ? 'above' : 'middle'
    });
  });

  const notes = [];
  if (fullLength - piece.length > .5) notes.push('długość ' + fmt(fullLength) + ' na ' + fmt(piece.length) + ' mm');
  if (fullWidth - piece.width > .5) notes.push('szerokość ' + fmt(fullWidth) + ' na ' + fmt(piece.width) + ' mm');
  if (!orthogonal && !tile.shape) notes.push('docinek ukośny');

  return {
    outline, ghost, labels, note: notes.join(', '),
    box: bounds([...ghost, ...outline[0]])
  };
}

// Drawn (not photographed) wood and ceramic for the plan view. Nine variants of each are drawn once into shared <defs>,
// and every piece reuses them (mirrored, turned, repeated along its length). The SVG and PDF exports keep flat colours.
const svgNS = 'http://www.w3.org/2000/svg';
const variants = 9;

function node(tag, attributes = {}, parent) {
  const element = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  parent?.append(element);
  return element;
}

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function hash(...numbers) {
  let h = 2166136261;
  for (const number of numbers) {
    h ^= Math.round(number * 10) | 0;
    h = Math.imul(h, 16777619);
    h ^= h >>> 15;
  }
  return (h >>> 0) / 4294967296;
}

// ---- Wood: one plank is 1285 x 192 units, x along the plank and y across it. ----
const woodLength = 1285, woodWidth = 192;
const woodColours = [
  ['#d8b184', '#c99f70'], ['#dfbd94', '#cfa97c'], ['#d2a87a', '#c19462'], ['#e3c39c', '#d3ad82'], ['#d6ad80', '#c5996a'],
  ['#d9b88c', '#c8a276'], ['#deb78a', '#cda070'], ['#d0a679', '#be9262'], ['#e0c29d', '#d0aa80']
];

function drawWood(defs, index) {
  const r = random(1000 + index * 77);
  const [top, bottom] = woodColours[index];
  const group = node('g', { id: 'wood' + index }, defs);
  const gradient = node('linearGradient', { id: 'woodGradient' + index, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  node('stop', { offset: 0, 'stop-color': top }, gradient);
  node('stop', { offset: 1, 'stop-color': bottom }, gradient);
  node('rect', { x: 0, y: 0, width: woodLength, height: woodWidth, fill: `url(#woodGradient${index})` }, group);

  // Soft colour bands (a little cloudiness).
  for (let i = 0; i < 2; i++) {
    node('rect', {
      x: r() * woodLength * 0.6, y: r() * woodWidth * 0.6, width: 300 + r() * 500, height: 50 + r() * 70, rx: 40,
      fill: r() < 0.5 ? 'rgba(255,255,255,.07)' : 'rgba(90,50,20,.07)'
    }, group);
  }

  // A knot (in some planks) and the "cathedral" bend of the grain.
  const knot = r() < 0.55 ? { x: 150 + r() * (woodLength - 300), y: 45 + r() * (woodWidth - 90), rx: 7 + r() * 6 } : null;
  const bend = { x: 100 + r() * (woodLength - 200), y: 30 + r() * (woodWidth - 60), spread: 70 + r() * 40, sign: r() < 0.5 ? -1 : 1, width: 180 + r() * 180 };
  const lines = 10 + Math.floor(r() * 4);
  for (let i = 0; i < lines; i++) {
    const baseY = (i + 0.2 + r() * 0.6) * (woodWidth / lines);
    const alpha = 0.07 + r() * 0.17;
    const light = r() < 0.22;
    let d = '';
    for (let x = 0; x <= woodLength; x += 20) {
      let y = baseY + Math.sin(x / (90 + i * 7) + i) * (1.2 + r() * 0.5);
      y += bend.sign * Math.exp(-(((baseY - bend.y) / bend.spread) ** 2)) * 26 * Math.exp(-(((x - bend.x) / bend.width) ** 2));
      if (knot) {
        const dy = baseY - knot.y;
        y += Math.sign(dy || 1) * 22 * Math.exp(-((dy / 24) ** 2)) * Math.exp(-(((x - knot.x) / 55) ** 2));
      }
      d += (x ? 'L' : 'M') + x + ' ' + y.toFixed(1);
    }
    node('path', {
      d, fill: 'none', stroke: light ? `rgba(255,240,215,${alpha + 0.05})` : `rgba(92,52,22,${alpha})`,
      'stroke-width': (0.8 + r() * 1.6).toFixed(1), 'stroke-linecap': 'round'
    }, group);
  }
  if (knot) {
    node('ellipse', { cx: knot.x, cy: knot.y, rx: knot.rx * 2.4, ry: knot.rx * 1.5, fill: 'rgba(110,60,25,.16)' }, group);
    for (let k = 3; k >= 1; k--) {
      node('ellipse', {
        cx: knot.x, cy: knot.y, rx: knot.rx * k / 2.4, ry: knot.rx * k / 3.6, fill: k === 1 ? '#5b3318' : 'none',
        stroke: 'rgba(70,35,14,.55)', 'stroke-width': 1.2
      }, group);
    }
  }
  for (let i = 0; i < 40; i++) {
    const x = r() * woodLength, y = r() * woodWidth;
    node('path', { d: `M${x} ${y}l${6 + r() * 14} 0`, stroke: 'rgba(80,45,20,.18)', 'stroke-width': 0.8 }, group);
  }
  // Light edge on the top, dark edge on the bottom (the ends are left to the piece outline).
  node('rect', { x: 0, y: 0, width: woodLength, height: 3.5, fill: 'rgba(255,255,255,.22)' }, group);
  node('rect', { x: 0, y: woodWidth - 4, width: woodLength, height: 4, fill: 'rgba(40,20,5,.30)' }, group);
}

// ---- Ceramic: one tile is 600 x 600 units. Even lighting: all tiles have nearly the same average tone. ----
const tileSize = 600;
const tileColours = ['#e6dcc8', '#e8ddc8', '#e5dbc7', '#e7dcc9', '#e6dcc6', '#e4dbc8', '#e7ddc7', '#e6dbc9', '#e5dcc7'];

function drawTile(defs, index) {
  const r = random(300 + index * 131);
  const group = node('g', { id: 'tile' + index }, defs);
  node('rect', { x: 0, y: 0, width: tileSize, height: tileSize, fill: tileColours[index] }, group);
  // Large, very faint patches; light and dark ones balance out.
  for (let i = 0; i < 4; i++) {
    const id = `tileCloud${index}_${i}`;
    const dark = i % 2 === 0;
    const colour = dark ? '#a8895c' : '#fffaf0';
    const gradient = node('radialGradient', { id }, defs);
    node('stop', { offset: 0, 'stop-color': colour, 'stop-opacity': dark ? 0.07 : 0.10 }, gradient);
    node('stop', { offset: 1, 'stop-color': colour, 'stop-opacity': 0 }, gradient);
    node('circle', { cx: r() * tileSize, cy: r() * tileSize, r: 130 + r() * 170, fill: `url(#${id})` }, group);
  }
  // Pores and speckles of varied size.
  for (let i = 0; i < 45; i++) {
    node('circle', {
      cx: r() * tileSize, cy: r() * tileSize, r: ((0.9 + r() * 1.6 + (r() < 0.18 ? 1.4 : 0)) * 1.15).toFixed(2),
      fill: r() < 0.7 ? 'rgba(130,100,65,.20)' : 'rgba(255,255,255,.45)'
    }, group);
  }
}

function drawBevel(defs) {
  const group = node('g', { id: 'tileBevel' }, defs);
  node('path', { d: `M0 ${tileSize}L0 0L${tileSize} 0`, fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 6 }, group);
  node('path', { d: `M${tileSize} 0L${tileSize} ${tileSize}L0 ${tileSize}`, fill: 'none', stroke: 'rgba(95,70,40,.26)', 'stroke-width': 6 }, group);
}

let shared;
// The shared <defs> with all variants. The same element is moved into every redrawn plan.
export function grainDefs() {
  if (!shared) {
    shared = node('defs');
    for (let i = 0; i < variants; i++) { drawWood(shared, i); drawTile(shared, i); }
    drawBevel(shared);
  }
  return shared;
}

// The board or tile a piece was cut from: its origin, unit vectors along and across it, and its size.
function frame(tile) {
  if (tile.shape) {
    const [ax, ay] = tile.axis;
    const across = [-ay, ax];
    let minAlong = Infinity, maxAlong = -Infinity, minAcross = Infinity, maxAcross = -Infinity;
    for (const [x, y] of tile.shape) {
      const along = x * ax + y * ay, side = x * across[0] + y * across[1];
      minAlong = Math.min(minAlong, along); maxAlong = Math.max(maxAlong, along);
      minAcross = Math.min(minAcross, side); maxAcross = Math.max(maxAcross, side);
    }
    return {
      origin: [minAlong * ax + minAcross * across[0], minAlong * ay + minAcross * across[1]],
      along: [ax, ay], across, length: maxAlong - minAlong, width: maxAcross - minAcross, key: tile.shape[0]
    };
  }
  const origin = [tile.x, tile.y];
  return tile.vertical
    ? { origin, along: [0, 1], across: [1, 0], length: tile.length, width: tile.width, key: origin }
    : { origin, along: [1, 0], across: [0, 1], length: tile.length, width: tile.width, key: origin };
}

// The drawing for one piece: a group clipped to `clipId`. Returns null when the piece has no usable frame.
export function grainFor(piece, tiles, clipId) {
  const { origin, along, across, length, width, key } = frame(piece.tile);
  if (!(length > 0 && width > 0)) return null;
  const group = node('g', { 'clip-path': `url(#${clipId})`, class: 'grain', 'pointer-events': 'none' });
  const inner = node('g', { transform: `matrix(${along[0]} ${along[1]} ${across[0]} ${across[1]} ${origin[0]} ${origin[1]})` }, group);
  const roll = hash(key[0], key[1], piece.shade, tiles ? 1 : 2);

  if (!tiles) {
    // Wood: scale so the plank is as wide as the piece, then repeat along its length when it is longer.
    const scale = width / woodWidth, step = woodLength * scale;
    const count = Math.ceil(length / step);
    for (let k = 0; k < count; k++) {
      const variant = (piece.shade + k * 4) % variants;
      const mirrored = hash(roll * 1000, k) < 0.5;
      const transform = mirrored
        ? `translate(${(k + 1) * step} 0) scale(${-scale} ${scale})`
        : `translate(${k * step} 0) scale(${scale})`;
      node('use', { href: '#wood' + variant, transform }, inner);
    }
    return group;
  }

  // Ceramic: square cells of the shorter side; a long tile gets several cells in a row.
  const cell = Math.min(length, width), scale = cell / tileSize;
  const columns = Math.ceil(length / cell - 1e-6), rows = Math.ceil(width / cell - 1e-6);
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const variant = (piece.shade + column * 3 + row * 5) % variants;
      const turn = Math.floor(hash(roll * 1000, column, row) * 4) * 90;
      const x = column * cell, y = row * cell;
      node('use', { href: '#tile' + variant, transform: `translate(${x} ${y}) scale(${scale}) rotate(${turn} ${tileSize / 2} ${tileSize / 2})` }, inner);
      node('use', { href: '#tileBevel', transform: `translate(${x} ${y}) scale(${scale})` }, inner);
    }
  }
  return group;
}

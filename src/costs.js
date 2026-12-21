// Purchase estimates: material cost by area, skirting boards and underlay. Pure functions, no DOM.
// Prices are in zloty, areas in m², lengths in mm (like the rest of the app).

const number = (value, min, max, fallback = null) => {
  const n = typeof value === 'number' ? value : Number.parseFloat(value);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};
const round2 = n => Math.round(n * 100) / 100;
const price = value => {
  const n = number(value, 0, 1_000_000);
  return n === null ? null : round2(n);
};

export function defaultCosts() {
  return {
    price: null, // zl per m² of panels or tiles; empty until the user types one
    reserve: null, // spare material in %; null means "use the recommended value for the layout"
    skirting: { on: false, pieceLength: 2400, cutReserve: 10, price: null },
    underlay: { on: false, basis: 'net', reserve: 5, mode: 'area', price: null, rollArea: 10 }
  };
}

// Anything coming from a file or a link is untrusted: every value is range-checked, the rest falls back to defaults.
export function normalizeCosts(source) {
  const base = defaultCosts();
  const s = source?.skirting ?? {}, u = source?.underlay ?? {};
  const reserve = number(source?.reserve, 0, 100);
  return {
    price: price(source?.price),
    reserve: reserve === null ? null : Math.round(reserve),
    skirting: {
      on: s.on === true,
      pieceLength: Math.round(number(s.pieceLength, 100, 10000, base.skirting.pieceLength)),
      cutReserve: Math.round(number(s.cutReserve, 0, 100, base.skirting.cutReserve)),
      price: price(s.price)
    },
    underlay: {
      on: u.on === true,
      basis: u.basis === 'gross' ? 'gross' : 'net',
      reserve: Math.round(number(u.reserve, 0, 100, base.underlay.reserve)),
      mode: u.mode === 'roll' ? 'roll' : 'area',
      price: price(u.price),
      rollArea: round2(number(u.rollArea, 0.1, 1000, base.underlay.rollArea))
    }
  };
}

const edges = ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
const ringLength = ring => edges(ring).reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
const signedArea = ring => edges(ring).reduce((sum, [a, b]) => sum + a[0] * b[1] - b[0] * a[1], 0) / 2;

// Corners of a ring: "convex" points outwards, "reflex" points inwards. Nearly straight vertices (under about 1°) are skipped.
function corners(ring) {
  const sign = Math.sign(signedArea(ring));
  let convex = 0, reflex = 0;
  ring.forEach((b, i) => {
    const a = ring[(i + ring.length - 1) % ring.length], c = ring[(i + 1) % ring.length];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (!size || Math.abs(cross) < size * 0.02) return;
    if (Math.sign(cross) === sign) convex++;
    else reflex++;
  });
  return { convex, reflex };
}

// Panels or tiles: price by area, with the spare material on top.
export function materialCost(costs, netArea, recommendedReserve) {
  const area = netArea / 1e6;
  const reserve = costs.reserve ?? recommendedReserve;
  const withReserve = area * (1 + reserve / 100);
  return {
    area, reserve, withReserve,
    netCost: costs.price === null ? null : area * costs.price,
    cost: costs.price === null ? null : withReserve * costs.price
  };
}

// Skirting boards run along the walls and around the obstacles, minus the door openings.
export function skirtingBoards(project) {
  const { pieceLength, cutReserve, price: unitPrice } = project.costs.skirting;
  const walls = ringLength(project.room);
  const around = project.obstacles.reduce((sum, ring) => sum + ringLength(ring), 0);
  const doors = project.planning.marks.filter(mark => mark.type === 'door');
  const doorWidth = doors.reduce((sum, mark) => sum + mark.width, 0);
  const total = Math.max(0, walls + around - doorWidth);
  const roomCorners = corners(project.room);
  // Inside the room a convex corner is an inner corner of the skirting; around an obstacle it is the other way round.
  let inner = roomCorners.convex, outer = roomCorners.reflex;
  for (const ring of project.obstacles) {
    const found = corners(ring);
    outer += found.convex;
    inner += found.reflex;
  }
  const pieces = Math.ceil(total * (1 + cutReserve / 100) / pieceLength - 1e-9);
  return {
    walls, around, doorWidth, doors: doors.length, total, inner, outer, caps: doors.length * 2,
    pieces, pieceLength, cutReserve, cost: unitPrice === null ? null : pieces * unitPrice
  };
}

// Underlay by net or gross area (gross includes the obstacles), by the square metre or by the roll.
export function underlayCost(project, netArea) {
  const u = project.costs.underlay;
  const base = (u.basis === 'gross' ? Math.abs(signedArea(project.room)) : netArea) / 1e6;
  const area = base * (1 + u.reserve / 100);
  const rolls = Math.ceil(area / u.rollArea - 1e-9);
  const cost = u.price === null ? null : u.mode === 'roll' ? rolls * u.price : area * u.price;
  return { base, area, rolls, rollArea: u.rollArea, mode: u.mode, reserve: u.reserve, cost };
}

const decimal = (n, digits = 2) => new Intl.NumberFormat('pl-PL', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always' })
  .format(n).replaceAll('\u00a0', ' ');
export const formatNumber = decimal;
// Polish plural: 1 rolka, 2-4 rolki, 5+ rolek (but 12-14 rolek).
export function rolls(n) {
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
  return n + ' ' + (n === 1 ? 'rolka' : few ? 'rolki' : 'rolek');
}
export const formatMoney = n => decimal(n, Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2) + ' zł';

// What the shopping list adds up: the panels or tiles, plus the underlay and the skirting boards when they are ticked.
// `complete` is false when a ticked item has no price yet, so the sum leaves it out.
export function shoppingTotal(project, material, skirting, underlay) {
  const items = [material.cost];
  if (project.costs.underlay.on && underlay) items.push(underlay.cost);
  if (project.costs.skirting.on) items.push(skirting.cost);
  const known = items.filter(cost => cost !== null);
  return { sum: known.reduce((a, b) => a + b, 0), complete: known.length === items.length, priced: known.length > 0 };
}

// Plain text for the clipboard: a bullet per item, a blank line between items.
export function shoppingList(project, material, skirting, underlay) {
  const costs = project.costs;
  const entries = [];
  const price = value => value === null ? '' : ', ' + formatMoney(value);
  const kind = project.material === 'tiles' ? 'Płytki' : 'Panele';
  entries.push('• ' + kind + ': ' + decimal(material.withReserve) + ' m² (powierzchnia ' + decimal(material.area) + ' m² + zapas ' + material.reserve + '%)' + price(material.cost));
  if (costs.underlay.on && underlay) {
    const amount = underlay.mode === 'roll'
      ? rolls(underlay.rolls) + ' po ' + decimal(underlay.rollArea, underlay.rollArea % 1 ? 2 : 0) + ' m²'
      : decimal(underlay.area) + ' m²';
    entries.push('• Podkład: ' + amount + ' (zapas ' + underlay.reserve + '%)' + price(underlay.cost));
  }
  if (costs.skirting.on) {
    entries.push('• Listwy przypodłogowe: ' + skirting.pieces + ' szt. po ' + decimal(skirting.pieceLength / 1000, 2) + ' m ('
      + decimal(skirting.total / 1000) + ' mb + ' + skirting.cutReserve + '% na cięcia)' + price(skirting.cost)
      + '\n  narożniki wewnętrzne: ' + skirting.inner + ', zewnętrzne: ' + skirting.outer + ', zaślepki: ' + skirting.caps);
  }
  const lines = ['Lista zakupów: ' + project.name, ...entries];
  const total = shoppingTotal(project, material, skirting, underlay);
  if (total.priced) lines.push('Razem: ' + formatMoney(total.sum) + (total.complete ? '' : ' (bez pozycji bez ceny)'));
  return lines.join('\n\n');
}

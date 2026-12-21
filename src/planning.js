import { bounds, floorGeometry, planLayout, validRing } from './geometry.js';

export const objectLabels = {
  ruler: 'Pomiar', laser: 'Linia montażowa', zone: 'Strefa priorytetowa',
  door: 'Drzwi', window: 'Okno', joint: 'Dylatacja wewnętrzna',
  sofa: 'Sofa', cabinet: 'Szafa', bed: 'Łóżko', tv: 'Szafka RTV'
};
export const furniture = ['sofa', 'cabinet', 'bed', 'tv'];

// A short description of what the plan holds beyond its outline: measurements, walls that are not square,
// obstacles and openings. It is read from the project itself, so it fits every floor plan and follows edits.
export function roomNote({ room, obstacles, planning }) {
  const cm = mm => new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 }).format(mm / 10);
  const parts = [];
  const rulers = planning.marks.filter(mark => mark.type === 'ruler');
  // A ruler the user named holds a value measured on site; one with the default name only shows its length.
  const described = rulers.some(mark => mark.label !== objectLabels.ruler);
  if (rulers.length) parts.push('Pomiary na rzucie: ' + rulers.length + '.' + (described ? ' Zmierzona wartość stoi w opisie obok długości z rzutu.' : ''));
  // A wall that is a few degrees off a horizontal or vertical line leans; a clearly diagonal wall is a chosen shape.
  const leaning = room.flatMap((a, i) => {
    const b = room[(i + 1) % room.length];
    const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
    const off = Math.min(dx, dy), run = Math.max(dx, dy);
    return off >= 10 && off <= run * Math.tan(5 * Math.PI / 180) ? ['nr ' + (i + 1) + ' o ok. ' + cm(off) + ' cm'] : [];
  });
  if (leaning.length) parts.push('Ściany nieprostopadłe: ' + leaning.join(', ') + '.');
  if (obstacles.length && obstacles.length <= 3) {
    const sizes = obstacles.map(ring => {
      const { left, top, right, bottom } = bounds(ring);
      return cm(right - left) + ' × ' + cm(bottom - top) + ' cm';
    });
    parts.push((obstacles.length === 1 ? 'Przeszkoda: ' : 'Przeszkody: ') + sizes.join(', ') + '.');
  } else if (obstacles.length) parts.push('Przeszkody: ' + obstacles.length + '.');
  const openings = planning.marks.filter(mark => mark.type === 'door' || mark.type === 'window').map(mark => mark.label);
  if (openings.length) parts.push('Drzwi i okna: ' + (openings.length <= 6 ? openings.join(', ') : openings.length) + '.');
  return parts.join(' ');
}
export const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isInteger(n) && Math.abs(n) <= 100000);
const name = (value, fallback) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;

export function normalizePlanning(source, validSettings, wallCount) {
  const marks = Array.isArray(source?.marks) ? source.marks.slice(0, 100).flatMap(mark => {
    if (!Object.hasOwn(objectLabels, mark?.type) || !Array.isArray(mark.points)) return [];
    if (mark.type === 'zone' ? !validRing(mark.points) : mark.points.length !== 2
        || !mark.points.every(validPoint) || mark.points[0].join() === mark.points[1].join()) return [];
    return [{
      type: mark.type, points: mark.points, label: name(mark.label, objectLabels[mark.type]), hidden: mark.hidden === true,
      width: Number.isInteger(mark.width) && mark.width >= 1 && mark.width <= 10000 ? mark.width : 10,
      height: Number.isInteger(mark.height) && mark.height >= 0 && mark.height <= 20000 ? mark.height : 0
    }];
  }) : [];
  const variants = Array.isArray(source?.variants) ? source.variants.slice(0, 12).flatMap(variant => {
    if (!validSettings(variant?.settings, variant?.material === 'tiles')) return [];
    return [{
      name: name(variant.name, 'Wariant'), material: variant.material === 'tiles' ? 'tiles' : 'panels',
      settings: { ...variant.settings }, start: validPoint(variant.start) ? variant.start : null,
      mountStart: validPoint(variant.mountStart) ? variant.mountStart : null
    }];
  }) : [];
  const correctWall = i => Number.isInteger(i) && i >= 0 && i < wallCount;
  const symmetry = Array.isArray(source?.symmetry) ? [...new Set(source.symmetry.filter(correctWall))].slice(0, 2) : [];
  const progress = source?.progress;
  return {
    marks, variants, symmetry, start: validPoint(source?.start) ? source.start : null, startHidden: source?.startHidden === true,
    // Where mounting (the numbering of the instruction) starts. It does not move the layout, unlike `start`.
    mountStart: validPoint(source?.mountStart) ? source.mountStart : null, mountStartHidden: source?.mountStartHidden === true,
    progress: {
      key: typeof progress?.key === 'string' && progress.key.length < 500000 ? progress.key : '',
      done: Array.isArray(progress?.done) ? [...new Set(progress.done.filter(n => Number.isInteger(n) && n > 0 && n <= 24000))] : []
    }
  };
}

export function currentVariant(project) {
  const { material } = project;
  const settings = { ...(material === 'tiles' ? project.tileSettings : project.settings) };
  settings.grout = material === 'tiles' ? settings.grout : 0;
  return { material, settings, start: project.planning.start, mountStart: project.planning.mountStart };
}

export function jointPolygon(mark) {
  const [[ax, ay], [bx, by]] = mark.points;
  const length = Math.hypot(bx - ax, by - ay);
  // A joint profile is `width` thick. Furniture runs `width` long (the two points) and `height` deep.
  const thickness = furniture.includes(mark.type) && mark.height > 0 ? mark.height : mark.width;
  const ox = (ay - by) / length * thickness / 2, oy = (bx - ax) / length * thickness / 2;
  return [[ax + ox, ay + oy], [bx + ox, by + oy], [bx - ox, by - oy], [ax - ox, ay - oy]];
}

export function projectJoints(project) {
  return project.planning.marks.filter(mark => mark.type === 'joint').map(jointPolygon);
}

export function variantLayout(project, variant) {
  const floor = floorGeometry(project.room, project.obstacles, variant.settings.gap, projectJoints(project));
  return { ...planLayout(floor.surface, variant.settings, variant.start ?? project.room[0]), area: floor.area };
}

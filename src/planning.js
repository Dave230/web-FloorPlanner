import { floorGeometry, planLayout, validRing } from './geometry.js';

export const objectLabels = {
  ruler: 'Pomiar', laser: 'Linia montażowa', zone: 'Strefa priorytetowa',
  door: 'Drzwi', window: 'Okno', joint: 'Dylatacja wewnętrzna',
  sofa: 'Sofa', cabinet: 'Szafa', bed: 'Łóżko', tv: 'Szafka RTV'
};
export const furniture = ['sofa', 'cabinet', 'bed', 'tv'];
export const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(n => Number.isInteger(n) && Math.abs(n) <= 100000);
const name = (value, fallback) => typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;

export function normalizePlanning(source, validSettings, wallCount) {
  const marks = Array.isArray(source?.marks) ? source.marks.slice(0, 100).flatMap(mark => {
    if (!Object.hasOwn(objectLabels, mark?.type) || !Array.isArray(mark.points)) return [];
    if (mark.type === 'zone' ? !validRing(mark.points) : mark.points.length !== 2
        || !mark.points.every(validPoint) || mark.points[0].join() === mark.points[1].join()) return [];
    return [{
      type: mark.type, points: mark.points, label: name(mark.label, objectLabels[mark.type]),
      width: Number.isInteger(mark.width) && mark.width >= 1 && mark.width <= 10000 ? mark.width : 10,
      height: Number.isInteger(mark.height) && mark.height >= 0 && mark.height <= 20000 ? mark.height : 0
    }];
  }) : [];
  const variants = Array.isArray(source?.variants) ? source.variants.slice(0, 12).flatMap(variant => {
    if (!validSettings(variant?.settings, variant?.material === 'tiles')) return [];
    return [{
      name: name(variant.name, 'Wariant'), material: variant.material === 'tiles' ? 'tiles' : 'panels',
      settings: { ...variant.settings }, start: validPoint(variant.start) ? variant.start : null
    }];
  }) : [];
  const correctWall = i => Number.isInteger(i) && i >= 0 && i < wallCount;
  const symmetry = Array.isArray(source?.symmetry) ? [...new Set(source.symmetry.filter(correctWall))].slice(0, 2) : [];
  const progress = source?.progress;
  return {
    marks, variants, symmetry, start: validPoint(source?.start) ? source.start : null,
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
  return { material, settings, start: project.planning.start };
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

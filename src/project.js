import { rectangle, validRing } from './geometry.js';
import { normalizePlanning } from './planning.js';

export const groutSizes = [1, 1.5, 2, 2.5, 3, 3.5, 4];

function defaultTiles() {
  return {
    length: 600, width: 600, gap: 5, grout: 2, minCut: 100, minWidth: 100, minJoint: 0,
    offsetX: 0, offsetY: 0, pattern: 'straight', angle: 0, stagger: 'aligned', mirror: false, cutAngle: 45
  };
}
export const limits = {
  length: [1, 20000], width: [1, 20000], gap: [0, 1000],
  minCut: [0, 20000], minWidth: [0, 20000], minJoint: [0, 20000],
  offsetX: [-100000, 100000], offsetY: [-100000, 100000]
};

export function templateGeometry(template) {
  if (template === 'attic') {
    return {
      // The stair partition is an indentation in the floor, not a movable column.
      // Across the lower edge: 1020 mm clear landing + 90 mm wall + 2700 mm clear floor.
      room: [
        [0, 0], [9050, 0], [9050, 6100],
        [6350, 6100], [6350, 5100], [6260, 5100], [6260, 6100], [5240, 6100],
        [5240, 5100], [2100, 5100], [2100, 3950], [0, 3950]
      ],
      obstacles: [],
      slopes: [rectangle(0, 0, 2000, 3950), rectangle(7050, 0, 2000, 6100)],
      template
    };
  }
  const room = template === 'rectangle'
    ? rectangle(0, 0, 5600, 3850)
    : [[0, 0], [5600, 0], [5600, 2600], [3900, 2600], [3900, 3850], [0, 3850]];
  return { room, obstacles: template === 'pillar' ? [rectangle(1150, 2300, 450, 450)] : [], slopes: [], template };
}

export function newProject() {
  return {
    version: 1,
    id: crypto.randomUUID(),
    name: 'Pokój',
    ...templateGeometry('pillar'),
    snap: true,
    material: 'panels',
    wallPriorities: [],
    planning: normalizePlanning(null, validSettings, 0),
    tileSettings: defaultTiles(),
    settings: {
      length: 630, width: 126, gap: 12, minCut: 300, minWidth: 50, minJoint: 300,
      offsetX: 0, offsetY: 0, pattern: 'herringbone', angle: 90, stagger: 'half', mirror: true, cutAngle: 45
    }
  };
}

export const patternLabels = { straight: 'Prosty', herringbone: 'Jodełka', chevron: 'Chevron', basket: 'Koszyk' };

export function angles(pattern) {
  if (pattern === 'herringbone') return [45, 90];
  if (pattern === 'chevron') return [0, 90];
  return [0, 90, 45];
}

function validSettings(settings, tiles = false) {
  return settings && Object.hasOwn(patternLabels, settings.pattern)
    && angles(settings.pattern).includes(settings.angle)
    && (settings.cutAngle === undefined || [45, 60].includes(settings.cutAngle))
    && (tiles ? ['aligned', 'half', 'third'] : ['waste', 'half', 'third']).includes(settings.stagger)
    && (!tiles || groutSizes.includes(settings.grout))
    && Object.entries(limits).every(([name, [min, max]]) => Number.isInteger(settings[name]) && settings[name] >= min && settings[name] <= max);
}

export function validateProject(source) {
  const s = source?.settings;
  if (source?.version !== 1 || typeof source.name !== 'string' || source.name.length > 80
      || !validRing(source.room) || !Array.isArray(source.obstacles) || source.obstacles.length > 50
      || !source.obstacles.every(validRing) || !validSettings(s)
      || (source.slopes !== undefined && (!Array.isArray(source.slopes) || source.slopes.length > 50 || !source.slopes.every(validRing)))
      || (source.tileSettings !== undefined && !validSettings(source.tileSettings, true))) {
    throw new Error('Plik nie zawiera prawidłowego projektu Planera podłogi.');
  }
  return {
    version: 1,
    id: typeof source.id === 'string' && /^[\da-f-]{36}$/i.test(source.id) ? source.id : crypto.randomUUID(),
    name: source.name.trim() || 'Bez nazwy',
    room: source.room,
    planning: normalizePlanning(source.planning, validSettings, source.room.length),
    wallPriorities: Array.isArray(source.wallPriorities)
      ? [...new Set(source.wallPriorities.filter(i => Number.isInteger(i) && i >= 0 && i < source.room.length))]
      : [],
    obstacles: source.obstacles,
    slopes: source.slopes ?? [],
    template: ['rectangle', 'l', 'pillar', 'attic'].includes(source.template) ? source.template : 'custom',
    snap: source.snap !== false,
    material: source.material === 'tiles' ? 'tiles' : 'panels',
    tileSettings: source.tileSettings
      ? { ...source.tileSettings, mirror: source.tileSettings.mirror === true, cutAngle: source.tileSettings.cutAngle === 60 ? 60 : 45 }
      : defaultTiles(),
    settings: { ...s, mirror: s.mirror === true, cutAngle: s.cutAngle === 60 ? 60 : 45 }
  };
}

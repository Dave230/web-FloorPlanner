import { rectangle, validRing } from './geometry.js';

const key = 'planer-paneli:projects:v1';
export const groutSizes = [1, 1.5, 2, 2.5, 3, 3.5, 4];

function defaultTiles() {
  return {
    length: 600, width: 600, gap: 5, grout: 2, minCut: 100, minWidth: 100, minJoint: 0,
    offsetX: 0, offsetY: 0, pattern: 'straight', angle: 0, stagger: 'aligned', mirror: false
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
    name: 'Poddasze',
    ...templateGeometry('pillar'),
    snap: true,
    material: 'panels',
    wallPriorities: [],
    tileSettings: defaultTiles(),
    settings: {
      length: 1220, width: 193, gap: 10, minCut: 300, minWidth: 50, minJoint: 300,
      offsetX: 0, offsetY: 0, pattern: 'straight', angle: 0, stagger: 'half', mirror: false
    }
  };
}

export function angles(pattern) {
  return pattern === 'herringbone' ? [45, 90] : [0, 90, 45];
}

function validSettings(settings, tiles = false) {
  return settings && ['straight', 'herringbone'].includes(settings.pattern)
    && angles(settings.pattern).includes(settings.angle)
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
    throw new Error('Plik nie zawiera prawidłowego projektu Planera paneli.');
  }
  return {
    version: 1,
    id: typeof source.id === 'string' && /^[\da-f-]{36}$/i.test(source.id) ? source.id : crypto.randomUUID(),
    name: source.name.trim() || 'Bez nazwy',
    room: source.room,
    wallPriorities: Array.isArray(source.wallPriorities)
      ? [...new Set(source.wallPriorities.filter(i => Number.isInteger(i) && i >= 0 && i < source.room.length))]
      : [],
    obstacles: source.obstacles,
    slopes: source.slopes ?? [],
    template: ['rectangle', 'l', 'pillar', 'attic'].includes(source.template) ? source.template : 'custom',
    snap: source.snap !== false,
    material: source.material === 'tiles' ? 'tiles' : 'panels',
    tileSettings: source.tileSettings ? { ...source.tileSettings, mirror: source.tileSettings.mirror === true } : defaultTiles(),
    settings: { ...s, mirror: s.mirror === true }
  };
}

export function readProjects() {
  const records = JSON.parse(localStorage.getItem(key) || '[]');
  if (!Array.isArray(records)) return [];
  return records.flatMap(record => {
    try { return [{ ...validateProject(record), saved: record.saved }]; }
    catch { return []; }
  });
}

export function saveProject(project) {
  const saved = new Date().toISOString();
  const records = readProjects().filter(record => record.id !== project.id);
  localStorage.setItem(key, JSON.stringify([{ ...project, saved }, ...records]));
}

export function deleteProject(id) {
  const records = readProjects().filter(record => record.id !== id);
  localStorage.setItem(key, JSON.stringify(records));
}

import { maxObstacles, rectangle, roomFits, validRing } from './geometry.js';
import { normalizePlanning } from './planning.js';
import { defaultCosts, normalizeCosts } from './costs.js';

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

// Doors and the on-site measurements of the "Poddasze" template. Every measurement is a "Pomiar" mark: its label
// holds the value that was measured, and the plan adds the length the fitted outline gives, so both can be compared.
const atticMarks = (() => {
  const A = [0, 0], B = [9034, 0], C = [8930, 6309];
  const E = [2110, 3975], F = [2110, 5135], G = [5189, 5135];
  const pillarTL = [5380, 2869], pillarTR = [6370, 2869], pillarBR = [6370, 3149];
  // The measurements start hidden so the plan stays readable; the "Pomiary" tick above the plan shows them.
  const ruler = (label, a, b) => ({ type: 'ruler', label, points: [a, b], width: 10, height: 0, hidden: true });
  return [
    { type: 'door', label: 'Drzwi na strych', points: [E, F], width: 1160, height: 2050 },
    { type: 'door', label: 'Drzwi do łazienki', points: [[3990, 5135], [3100, 5135]], width: 890, height: 2050 },
    ruler('zmierzono ok. 10,9 m', A, C),
    ruler('zmierzono ok. 8,7 m', B, F),
    ruler('zmierzono 8,00 m', B, E),
    ruler('zmierzono 6,48 m', B, G),
    ruler('zmierzono 8,13 m', A, [6310, 5135]),
    ruler('zmierzono 3,95 m', B, pillarTR),
    ruler('zmierzono 4,68 m', B, pillarTL),
    ruler('zmierzono 4,01 m', F, pillarTL),
    ruler('zmierzono 4,73 m', F, pillarBR),
    ruler('zmierzono 2,85 m', [5800, 0], [5800, 2869]),
    ruler('zmierzono 3,17 m', [6340, 3149], [6340, 6309]),
    ruler('zmierzono 2,65 m', [6370, 3009], [8984, 3009])
  ];
})();

export function templateGeometry(template) {
  if (template === 'attic') {
    return {
      // Plan fitted (least squares) to the on-site measurements: the wall lengths and the diagonals below.
      // Inner walls are exactly vertical/horizontal; the right wall leans (top 9034 wide, bottom 8930 wide).
      // The stair partition (100 mm) and the 1000 mm step by the bathroom are notches in the floor. The partition
      // ends level with the bathroom corner (y = 5135); the floor right of it runs 174 mm lower, to the bottom wall.
      // The bathroom wall is straight: the rounded bump on the sketch is the swing of the bathroom door (see marks).
      room: [
        [0, 0], [9034, 0], [8930, 6309],
        [6310, 6309], [6310, 5135], [6210, 5135], [6210, 6135], [5189, 6135],
        [5189, 5135], [2110, 5135], [2110, 3975], [0, 3975]
      ],
      marks: atticMarks.map(mark => ({ ...mark, points: mark.points.map(point => [...point]) })),
      // Pillar 990 x 280 mm, about 2870 mm from the gable wall (top) and 2610 mm from the right wall.
      obstacles: [rectangle(5380, 2869, 990, 280)],
      // Two 2000 mm strips under the slopes; the right one follows the leaning wall.
      slopes: [rectangle(0, 0, 2000, 3975), [[7034, 0], [9034, 0], [8930, 6309], [6930, 6309]]],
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
    costs: defaultCosts(),
    tileSettings: defaultTiles(),
    settings: {
      length: 630, width: 126, gap: 12, minCut: 300, minWidth: 50, minJoint: 300,
      offsetX: 0, offsetY: 0, pattern: 'herringbone', angle: 90, stagger: 'half', mirror: true, cutAngle: 45
    }
  };
}

export const patternLabels = { straight: 'Prosty', herringbone: 'Jodełka', chevron: 'Chevron', basket: 'Koszyk' };

// Spare material to add to the estimate: more for layouts with many cuts (diagonal, herringbone, chevron,
// basket) and for floors with slopes, less for a plain straight layout.
export function reserveRange(settings, hasSlopes) {
  const plain = settings.pattern === 'straight' && settings.angle !== 45 && !hasSlopes;
  return plain ? [5, 10] : [10, 15];
}

export function reserveAdvice(settings, hasSlopes) {
  const [low, high] = reserveRange(settings, hasSlopes);
  return low + '–' + high + '%';
}

// The value the "Koszty i zapas" slider starts from: the middle of the recommended range, rounded down (7% or 12%).
export function recommendedReserve(settings, hasSlopes) {
  const [low, high] = reserveRange(settings, hasSlopes);
  return Math.floor((low + high) / 2);
}

export function angles(pattern) {
  if (pattern === 'herringbone') return [45, 90, 135];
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

// Earlier versions of the "Poddasze" template. A saved project whose floor plan is exactly one of them is
// moved to the current template; any project the user changed by hand is left alone.
const legacyAtticRooms = new Set([
  [[0, 0], [9050, 0], [9050, 6100], [6350, 6100], [6350, 5100], [6260, 5100], [6260, 6100], [5240, 6100], [5240, 5100], [2100, 5100], [2100, 3950], [0, 3950]],
  [[0, 0], [9034, 0], [8940, 6297], [6320, 6297], [6320, 5120], [6220, 5120], [6220, 6297], [5200, 6297], [5200, 5120], [4000, 5120],
    [4000, 4990], [3110, 4990], [3110, 5120], [2120, 5120], [2120, 3959], [0, 3959]],
  [[0, 0], [9034, 0], [8940, 6297], [6320, 6297], [6320, 4899], [6220, 4899], [6220, 6109], [5200, 6109], [5200, 5109], [2120, 5109],
    [2120, 3959], [0, 3959]],
  [[0, 0], [9034, 0], [8940, 6297], [6320, 6297], [6320, 5109], [6220, 5109], [6220, 6109], [5200, 6109], [5200, 5109], [2120, 5109],
    [2120, 3959], [0, 3959]]
].map(room => JSON.stringify(room)));
const markKey = mark => JSON.stringify([mark.type, mark.label, mark.points, mark.width, mark.height]);
// The two doors the template had before the measurements were added.
const legacyAtticMarks = new Set([
  { type: 'door', label: 'Drzwi na strych', points: [[2120, 3959], [2120, 5109]], width: 1150, height: 2050 },
  { type: 'door', label: 'Drzwi do łazienki', points: [[4000, 5109], [3110, 5109]], width: 890, height: 2050 }
].map(markKey));
const legacyAtticObstacles = new Set(['[]', JSON.stringify([rectangle(5299, 2850, 990, 280)])]);
const legacyAtticSlopes = new Set([
  JSON.stringify([rectangle(0, 0, 2000, 3950), rectangle(7050, 0, 2000, 6100)]),
  JSON.stringify([rectangle(0, 0, 2000, 3959), [[7034, 0], [9034, 0], [8940, 6297], [6940, 6297]]])
]);

function upgradeAttic(project) {
  if (project.template !== 'attic' || !legacyAtticRooms.has(JSON.stringify(project.room))) return project;
  const fresh = templateGeometry('attic');
  // Marks the user added are kept; the template's own (old doors) are replaced by the current doors and measurements.
  const own = project.planning.marks.filter(mark => !legacyAtticMarks.has(markKey(mark)));
  const ownDoors = own.some(mark => mark.type === 'door');
  return {
    ...project,
    room: fresh.room,
    obstacles: legacyAtticObstacles.has(JSON.stringify(project.obstacles)) ? fresh.obstacles : project.obstacles,
    slopes: legacyAtticSlopes.has(JSON.stringify(project.slopes)) ? fresh.slopes : project.slopes,
    wallPriorities: [],
    planning: {
      ...project.planning,
      symmetry: [],
      marks: [...own, ...fresh.marks.filter(mark => !(ownDoors && mark.type === 'door'))]
    }
  };
}

// A project name is one line of plain text: control characters (tab, line breaks, U+000B…) and direction marks
// (U+200E/F, U+202A–U+202E, U+2066–U+2069) become spaces, so they cannot break the SVG export or rewrite the text
// of a question that quotes the name. Leading and trailing spaces are dropped.
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point of this pattern.
const nameNoise = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff\ufffe\uffff]/g;
export const cleanName = name => String(name).replace(nameNoise, ' ').replace(/ {2,}/g, ' ').trim();

export function validateProject(source) {
  const s = source?.settings;
  if (source?.version !== 1 || typeof source.name !== 'string' || source.name.length > 80
      || !validRing(source.room) || !roomFits(source.room) || !Array.isArray(source.obstacles) || source.obstacles.length > maxObstacles
      || !source.obstacles.every(validRing) || !validSettings(s)
      || (source.slopes !== undefined && (!Array.isArray(source.slopes) || source.slopes.length > 50 || !source.slopes.every(validRing)))
      || (source.tileSettings !== undefined && !validSettings(source.tileSettings, true))) {
    throw new Error('Plik nie zawiera prawidłowego projektu Planera podłogi.');
  }
  return upgradeAttic({
    version: 1,
    id: typeof source.id === 'string' && /^[\da-f-]{36}$/i.test(source.id) ? source.id : crypto.randomUUID(),
    name: cleanName(source.name) || 'Bez nazwy',
    room: source.room,
    planning: normalizePlanning(source.planning, validSettings, source.room.length),
    wallPriorities: Array.isArray(source.wallPriorities)
      ? [...new Set(source.wallPriorities.filter(i => Number.isInteger(i) && i >= 0 && i < source.room.length))]
      : [],
    obstacles: source.obstacles,
    slopes: source.slopes ?? [],
    template: ['rectangle', 'l', 'pillar', 'attic'].includes(source.template) ? source.template : 'custom',
    snap: source.snap !== false,
    costs: normalizeCosts(source.costs),
    material: source.material === 'tiles' ? 'tiles' : 'panels',
    tileSettings: source.tileSettings
      ? { ...source.tileSettings, mirror: source.tileSettings.mirror === true, cutAngle: source.tileSettings.cutAngle === 60 ? 60 : 45 }
      : defaultTiles(),
    settings: { ...s, mirror: s.mirror === true, cutAngle: s.cutAngle === 60 ? 60 : 45 }
  });
}

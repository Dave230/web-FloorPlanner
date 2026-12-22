import { afterEach, describe, expect, test } from 'vitest';
import { newProject, validateProject } from '../../../src/project.js';
import { currentVariant, variantLayout } from '../../../src/planning.js';
import { normalizeCosts, skirtingBoards } from '../../../src/costs.js';
import { floorGeometry, rectangle } from '../../../src/geometry.js';

// Security audit S1: JSON project import. Every source below goes through JSON text, like a file the user picks.
// The import handler in src/app.js parses the file and calls validateProject (single project) or importLibrary,
// which also calls validateProject for every record, so validateProject is the trust boundary tested here.

const asFile = value => JSON.parse(JSON.stringify(value));
// A project as the app exports it: a fresh project ("pillar" template, panels in herringbone 90°).
const exported = () => asFile(newProject());
// Settings keys the app itself writes (project.js newProject/defaultTiles); tiles also have grout.
const panelKeys = ['length', 'width', 'gap', 'minCut', 'minWidth', 'minJoint', 'offsetX', 'offsetY', 'pattern', 'angle', 'stagger', 'mirror', 'cutAngle'];
const tileKeys = [...panelKeys, 'grout'];
const unknownKeys = (object, known) => Object.keys(object).filter(key => !known.includes(key));
const rejects = source => expect(() => validateProject(asFile(source))).toThrow('Plik nie zawiera prawidłowego projektu');

afterEach(() => {
  // A test that polluted the prototype must not leak into the next one.
  delete Object.prototype.polluted;
});

describe('S1 prototype pollution', () => {
  // JSON.parse turns "__proto__" into an own key; object spread copies it as an own key too (CreateDataProperty).
  const evil = () => JSON.parse('{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"prototype":{"polluted":"yes"}}');

  test('__proto__, constructor and prototype keys at every level leave Object.prototype clean', () => {
    const source = exported();
    const mark = { type: 'door', label: 'Drzwi', points: [[0, 1000], [0, 1900]], width: 900, height: 2050 };
    const variant = { name: 'W', material: 'panels', settings: { ...source.settings, ...evil() }, start: null, mountStart: null };
    const crafted = {
      ...source, ...evil(),
      settings: { ...source.settings, ...evil() },
      tileSettings: { ...source.tileSettings, ...evil() },
      costs: { ...source.costs, ...evil(), skirting: { ...source.costs.skirting, ...evil() }, underlay: { ...source.costs.underlay, ...evil() } },
      planning: {
        ...source.planning, ...evil(),
        marks: [{ ...mark, ...evil() }],
        variants: [{ ...variant, ...evil() }],
        progress: { key: '', done: [], ...evil() }
      }
    };
    const text = JSON.stringify(crafted);
    // Precondition: the file really carries the keys as data.
    expect(text.match(/"__proto__"/g).length).toBeGreaterThanOrEqual(10);
    const project = validateProject(JSON.parse(text));
    // Positive control: the crafted file is still a valid project, so the keys went through validation.
    expect(project.settings.length).toBe(source.settings.length);
    expect(project.planning.marks).toHaveLength(1);
    expect(project.planning.variants).toHaveLength(1);
    // The same copies the app makes afterwards: structured clone (autosave, IndexedDB) and the JSON undo history.
    structuredClone(project);
    JSON.parse(JSON.stringify(project));
    expect(({}).polluted).toBeUndefined();
    expect(Object.prototype.polluted).toBeUndefined();
    for (const object of [project, project.settings, project.tileSettings, project.costs, project.planning, project.planning.variants[0].settings]) {
      expect(Object.getPrototypeOf(object)).toBe(Object.prototype);
    }
    // The layout still works with the crafted settings.
    expect(variantLayout(project, currentVariant(project)).needed).toBeGreaterThan(0);
  });

  test('a pattern or mark type named after an Object.prototype member is rejected', () => {
    for (const pattern of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      const source = exported();
      source.settings.pattern = pattern;
      rejects(source);
    }
    const source = exported();
    source.planning.marks = ['__proto__', 'constructor', 'toString'].map(type => ({ type, points: [[0, 0], [100, 0]] }));
    expect(validateProject(asFile(source)).planning.marks).toEqual([]);
  });
});

describe('S1 unknown keys', () => {
  test('[F-11] validateProject keeps only known keys in settings, tileSettings and variant settings', () => {
    const source = exported();
    const baseline = JSON.stringify(validateProject(exported())).length;
    const settings = { ...source.settings };
    // 5 MB of text: the file stays well under the 20 MB limit of the import handler.
    source.settings = { ...settings, notes: 'x'.repeat(5 * 1024 * 1024), grout: 4, extra: { nested: [1, 2, 3] }, ...JSON.parse('{"__proto__":{"a":1}}') };
    source.tileSettings = { ...source.tileSettings, payload: 'y'.repeat(1000) };
    source.planning.variants = [{ name: 'W', material: 'panels', settings: { ...settings, payload: 'z'.repeat(1000) }, start: null, mountStart: null }];
    source.unknownTopLevel = 'w'.repeat(1000);
    const text = JSON.stringify(source);
    expect(text.length).toBeLessThan(20 * 1024 * 1024);
    const project = validateProject(JSON.parse(text));
    // Positive control: the project is accepted and the known values are kept; unknown top-level keys are dropped.
    expect(project.settings.length).toBe(630);
    expect(project.tileSettings.grout).toBe(2);
    expect(project.planning.variants).toHaveLength(1);
    expect(project).not.toHaveProperty('unknownTopLevel');
    // Expected: only the keys the app writes survive, so a file cannot park data in the project.
    expect.soft(unknownKeys(project.settings, panelKeys)).toEqual([]);
    expect.soft(unknownKeys(project.tileSettings, tileKeys)).toEqual([]);
    expect.soft(unknownKeys(project.planning.variants[0].settings, panelKeys)).toEqual([]);
    // Without the unknown keys the validated project is the size of the same project the app writes.
    expect.soft(JSON.stringify(project).length).toBeLessThan(baseline + 1000);
  });
});

describe('S1 grout on panels', () => {
  test('a panel project with grout in its own settings is laid out without grout', () => {
    const plain = validateProject(exported());
    const source = exported();
    source.settings.grout = 50;
    const project = validateProject(asFile(source));
    expect(project.settings.grout).toBe(50); // it survives validation (see F-11)
    expect(currentVariant(project).settings.grout).toBe(0);
    const reference = variantLayout(plain, currentVariant(plain));
    expect(reference.needed).toBeGreaterThan(0);
    expect(variantLayout(project, currentVariant(project)).needed).toBe(reference.needed);
  });

  test('[F-12] a saved panel variant with grout in the file is laid out like the same variant without grout', () => {
    const source = exported();
    const settings = source.settings;
    source.planning.variants = [
      { name: 'Bez fugi', material: 'panels', settings: { ...settings }, start: null, mountStart: null },
      { name: 'Fuga 50', material: 'panels', settings: { ...settings, grout: 50 }, start: null, mountStart: null }
    ];
    const project = validateProject(asFile(source));
    // Precondition: both variants pass validation and carry the same panel settings apart from grout.
    expect(project.planning.variants.map(variant => variant.name)).toEqual(['Bez fugi', 'Fuga 50']);
    expect(project.planning.variants[1].settings.grout).toBe(50);
    const current = variantLayout(project, currentVariant(project));
    const withoutGrout = variantLayout(project, project.planning.variants[0]);
    expect(current.needed).toBeGreaterThan(0);
    expect(withoutGrout.needed).toBe(current.needed); // positive control
    // Panels have no grout (render, currentVariant and the optimizer force 0), so the "Warianty układu" table
    // should show the same count for the second variant.
    const withGrout = variantLayout(project, project.planning.variants[1]);
    expect(withGrout.needed).toBe(current.needed);
  });

  test('[F-12] a saved panel variant with grout as text does not produce a nonsense layout', () => {
    const source = exported();
    source.planning.variants = [{ name: 'Fuga tekst', material: 'panels', settings: { ...source.settings, grout: '5' }, start: null, mountStart: null }];
    const project = validateProject(asFile(source));
    expect(project.planning.variants).toHaveLength(1);
    const current = variantLayout(project, currentVariant(project));
    expect(current.needed).toBeGreaterThan(0);
    let layout, error;
    try { layout = variantLayout(project, project.planning.variants[0]); } catch (caught) { error = caught; }
    expect(error).toBeUndefined();
    expect({ needed: layout.needed, message: layout.message }).toEqual({ needed: current.needed, message: undefined });
  });
});

describe('S1 wrong types', () => {
  test('rings with text, fractions, nested arrays, null, overflow or out-of-range numbers are rejected', () => {
    const bad = [
      [['0', '0'], [1000, 0], [0, 1000]],
      [[0.5, 0], [1000, 0], [0, 1000]],
      [[[0, 0]], [1000, 0], [0, 1000]],
      [null, [1000, 0], [0, 1000]],
      [[0, 0], [100001, 0], [0, 1000]],
      [[0, 0, 0], [1000, 0], [0, 1000]],
      [[0, 0], [1000, 0]]
    ];
    for (const room of bad) rejects({ ...exported(), room });
    // 1e400 parses to Infinity, which JSON.stringify cannot carry, so this one goes through the JSON text directly.
    const text = JSON.stringify({ ...exported(), room: [[0, 0], [7, 0], [0, 1000]] }).replace('[7,0]', '[1e400,0]');
    expect(() => validateProject(JSON.parse(text))).toThrow('Plik nie zawiera prawidłowego projektu');
    rejects({ ...exported(), obstacles: { length: 1 } });
    rejects({ ...exported(), obstacles: Array.from({ length: 51 }, (_, i) => rectangle(100 + i * 10, 100, 5, 5)) });
    rejects({ ...exported(), slopes: 'none' });
    rejects({ ...exported(), name: 'x'.repeat(81) });
    rejects({ ...exported(), name: ['Pokój'] });
    rejects({ ...exported(), version: '1' });
  });

  test('settings with text, fractions, null or out-of-range numbers are rejected', () => {
    const changes = [
      { length: '630' }, { length: 630.5 }, { length: 0 }, { length: 20001 }, { gap: -1 }, { angle: '90' }, { angle: 30 },
      { stagger: 'aligned' }, { cutAngle: 50 }, { offsetX: 100001 }, { minCut: null }
    ];
    for (const change of changes) {
      const source = exported();
      Object.assign(source.settings, change);
      rejects(source);
    }
    for (const grout of [0, 5, '2', null]) {
      const source = exported();
      source.tileSettings.grout = grout;
      rejects(source);
    }
  });

  test('marks, symmetry, priorities and progress are filtered and bounded', () => {
    const source = exported();
    source.planning.marks = [
      { type: 'door', points: [[0, 0], [0.5, 900]] },
      { type: 'door', points: [[0, 0], [0, 0]] },
      { type: 'door', points: [['0', 0], [0, 900]] },
      { type: 'zone', points: [[0, 0], [10, 0]] },
      { type: 'door', points: [[0, 0], [0, 900]], width: '900', height: -5, label: 7, hidden: 'yes' },
      ...Array.from({ length: 150 }, () => ({ type: 'ruler', points: [[0, 0], [100, 0]] }))
    ];
    source.planning.symmetry = [0, 0, 1, 2, 99, -1, '1'];
    source.wallPriorities = [0, 0, 5.5, '1', 99];
    source.planning.progress = { key: 'k'.repeat(499_999), done: [1, 1, 2, 0, -1, 2.5, '3', 24001] };
    const project = validateProject(asFile(source));
    const [door] = project.planning.marks;
    expect(door).toEqual({ type: 'door', points: [[0, 0], [0, 900]], label: 'Drzwi', hidden: false, width: 10, height: 0 });
    expect(project.planning.marks).toHaveLength(96); // the first 100 entries, minus the four invalid ones
    expect(project.planning.symmetry).toEqual([0, 1]);
    expect(project.wallPriorities).toEqual([0]);
    expect(project.planning.progress).toEqual({ key: 'k'.repeat(499_999), done: [1, 2] });
    source.planning.progress = { key: 'k'.repeat(500_000), done: { length: 5 } };
    expect(validateProject(asFile(source)).planning.progress).toEqual({ key: '', done: [] });
  });

  test('a progress.done list with a million entries is reduced to at most 24000 values quickly', () => {
    const source = exported();
    source.planning.progress = { key: '', done: Array.from({ length: 1_000_000 }, (_, i) => (i % 30_000) + 1) };
    const text = JSON.stringify(source);
    const started = performance.now();
    const project = validateProject(JSON.parse(text));
    const elapsed = performance.now() - started;
    expect(project.planning.progress.done).toHaveLength(24_000);
    expect(elapsed).toBeLessThan(2_000);
  });

  test('[F-13] normalizeCosts takes only numbers, not text that merely starts with digits', () => {
    // Positive control: the values the app writes (numbers) are kept.
    expect(normalizeCosts({ price: 12.5, skirting: { pieceLength: 2000 }, underlay: { rollArea: 15 } })).toMatchObject({
      price: 12.5, skirting: { pieceLength: 2000 }, underlay: { rollArea: 15 }
    });
    // The comment above normalizeCosts says every value from a file is range-checked and falls back to the default.
    // Text is not a number the app wrote, so it should fall back like any other invalid value.
    expect.soft(normalizeCosts({ price: '12abc' }).price).toBeNull();
    // A Polish decimal comma: parseFloat reads "12,50" as 12, so the price silently loses its grosze.
    expect.soft(normalizeCosts({ price: '12,50' }).price).toBeNull();
    expect.soft(normalizeCosts({ skirting: { pieceLength: '1000mm' } }).skirting.pieceLength).toBe(2400);
    expect.soft(normalizeCosts({ underlay: { rollArea: '15 m2' } }).underlay.rollArea).toBe(10);
    // parseFloat also reads an array through its text form: [12] becomes "12".
    expect.soft(normalizeCosts({ price: [[12]] }).price).toBeNull();
  });
});

describe('S1 semantic validity', () => {
  // A 150-corner room: points on a circle, rounded to whole millimetres.
  const circle = count => Array.from({ length: count }, (_, i) => {
    const angle = 2 * Math.PI * i / count;
    return [Math.round(5000 + 4000 * Math.cos(angle)), Math.round(5000 + 4000 * Math.sin(angle))];
  });

  test('a room with 150 corners is accepted and laid out, 151 corners are rejected', () => {
    const source = { ...exported(), room: circle(150), obstacles: [], template: 'custom', planning: { marks: [] } };
    const project = validateProject(asFile(source));
    expect(project.room).toHaveLength(150);
    const layout = variantLayout(project, currentVariant(project));
    expect(layout.message).toBeUndefined();
    expect(layout.needed).toBeGreaterThan(0);
    rejects({ ...source, room: circle(151) });
  });

  test('obstacles outside the room or overlapping each other are accepted and the net area stays right', () => {
    const room = rectangle(0, 0, 5600, 3850);
    const outside = [rectangle(7000, 0, 500, 500)];
    const overlapping = [rectangle(1000, 1000, 450, 450), rectangle(1225, 1000, 450, 450)];
    for (const obstacles of [outside, overlapping]) {
      const project = validateProject(asFile({ ...exported(), room, obstacles, template: 'rectangle' }));
      expect(project.obstacles).toEqual(obstacles);
      expect(variantLayout(project, currentVariant(project)).needed).toBeGreaterThan(0);
    }
    expect(floorGeometry(room, outside, 0).area).toBe(5600 * 3850);
    expect(floorGeometry(room, overlapping, 0).area).toBe(5600 * 3850 - 675 * 450);
  });

  test('marks with points outside the room are accepted and the layout still works', () => {
    const source = exported();
    source.planning.marks = [
      { type: 'door', label: 'Daleko', points: [[90000, 90000], [90000, 90900]], width: 900, height: 2050 },
      { type: 'zone', points: rectangle(-5000, -5000, 1000, 1000) },
      { type: 'joint', points: [[-3000, 100], [-3000, 3000]], width: 10 }
    ];
    const project = validateProject(asFile(source));
    expect(project.planning.marks.map(mark => mark.type)).toEqual(['door', 'zone', 'joint']);
    const layout = variantLayout(project, currentVariant(project));
    expect(layout.message).toBeUndefined();
    expect(layout.needed).toBeGreaterThan(0);
  });

  test('[F-14] skirting runs only along obstacle edges that are inside the room and not inside another obstacle', () => {
    const room = rectangle(0, 0, 5600, 3850);
    const skirting = obstacles => {
      const project = validateProject(asFile({ ...exported(), room, obstacles, template: 'rectangle' }));
      return skirtingBoards({ ...project, costs: { ...project.costs, skirting: { ...project.costs.skirting, on: true } } });
    };
    // Positive control: one pillar inside the room adds its own perimeter.
    expect(skirting([rectangle(1000, 1000, 450, 450)]).around).toBe(1800);
    // An obstacle drawn outside the room has no floor next to it, so no skirting board runs around it.
    expect.soft(skirting([rectangle(7000, 0, 500, 500)]).around).toBe(0);
    // Two pillars that overlap form one 675 x 450 mm block; the board runs around its outline (2250 mm).
    expect.soft(skirting([rectangle(1000, 1000, 450, 450), rectangle(1225, 1000, 450, 450)]).around).toBe(2250);
  });
});

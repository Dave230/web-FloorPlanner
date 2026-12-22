import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultCosts } from '../../src/costs.js';
import { newProject, recommendedReserve, reserveAdvice, templateGeometry, validateProject } from '../../src/project.js';

test('a new project is valid and survives validation unchanged', () => {
  const project = newProject();
  const checked = validateProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(checked, project);
  assert.deepEqual(project.costs, defaultCosts());
});

test('a project without costs (an older file) gets the default costs', () => {
  const { costs, ...older } = newProject();
  assert.deepEqual(validateProject(older).costs, defaultCosts());
});

test('broken projects are rejected', () => {
  assert.throws(() => validateProject(null));
  assert.throws(() => validateProject({ name: 'x', room: [[0, 0], [1, 1]], obstacles: [] }));
  assert.throws(() => validateProject({ ...newProject(), settings: { ...newProject().settings, pattern: 'zigzag' } }));
});

test('costs inside a project are range-checked', () => {
  const project = { ...newProject(), costs: { price: -3, reserve: 400, skirting: { pieceLength: 1 } } };
  const checked = validateProject(project).costs;
  assert.equal(checked.price, null);
  assert.equal(checked.reserve, null);
  assert.equal(checked.skirting.pieceLength, 2400);
});

test('a saved project with the old attic plan is moved to the current one, the user marks are kept', () => {
  const legacy = {
    ...newProject(), name: 'Poddasze stare', template: 'attic',
    room: [[0, 0], [9034, 0], [8940, 6297], [6320, 6297], [6320, 4899], [6220, 4899], [6220, 6109], [5200, 6109], [5200, 5109], [2120, 5109], [2120, 3959], [0, 3959]],
    obstacles: [[[5299, 2850], [6289, 2850], [6289, 3130], [5299, 3130]]],
    slopes: [[[0, 0], [2000, 0], [2000, 3959], [0, 3959]], [[7034, 0], [9034, 0], [8940, 6297], [6940, 6297]]]
  };
  legacy.planning.marks = [{ type: 'ruler', label: 'Moj pomiar', points: [[0, 0], [1000, 0]], width: 10, height: 0 }];
  const upgraded = validateProject(legacy);
  const fresh = templateGeometry('attic');
  assert.deepEqual(upgraded.room, fresh.room);
  assert.ok(upgraded.planning.marks.some(mark => mark.label === 'Moj pomiar'), 'the user mark is kept');
  assert.ok(upgraded.planning.marks.some(mark => mark.type === 'door' && mark.label === 'Drzwi na strych' && mark.width === 1160));
  assert.equal(upgraded.planning.marks.filter(mark => mark.label.startsWith('zmierzono')).length, 12);
});

test('a plan the user changed by hand is not touched by the attic upgrade', () => {
  const edited = { ...newProject(), template: 'attic', room: [[0, 0], [9100, 0], [9100, 6000], [0, 6000]], obstacles: [], slopes: [] };
  assert.deepEqual(validateProject(edited).room, edited.room);
});

test('recommended spare material: 7% for a plain straight layout, 12% otherwise', () => {
  const straight = { pattern: 'straight', angle: 0 };
  assert.equal(recommendedReserve(straight, false), 7);
  assert.equal(reserveAdvice(straight, false), '5–10%');
  assert.equal(recommendedReserve(straight, true), 12);
  assert.equal(recommendedReserve({ pattern: 'straight', angle: 45 }, false), 12);
  assert.equal(recommendedReserve({ pattern: 'herringbone', angle: 90 }, false), 12);
  assert.equal(reserveAdvice({ pattern: 'chevron', angle: 0 }, false), '10–15%');
});

test('the Poddasze template starts with its measurements hidden and its doors shown', () => {
  const marks = templateGeometry('attic').marks;
  const rulers = marks.filter(mark => mark.type === 'ruler');
  assert.equal(rulers.length, 12);
  assert.ok(rulers.every(mark => mark.hidden === true));
  assert.ok(marks.filter(mark => mark.type === 'door').every(mark => !mark.hidden));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  defaultCosts, materialCost, normalizeCosts, rolls, shoppingList, shoppingTotal, skirtingBoards, underlayCost
} from '../../src/costs.js';

const rectangle = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const project = (room, { obstacles = [], marks = [], costs = {} } = {}) => ({
  name: 'Test', material: 'panels', room, obstacles, planning: { marks }, costs: normalizeCosts(costs)
});
const room = rectangle(0, 0, 5000, 4000);

test('skirting: perimeter, corners and pieces of a rectangle', () => {
  const result = skirtingBoards(project(room));
  assert.equal(result.total, 18000);
  assert.deepEqual([result.inner, result.outer, result.caps], [4, 0, 0]);
  assert.equal(result.pieces, Math.ceil(18000 * 1.1 / 2400));
});

test('skirting: an L-shaped room has five inner corners and one outer, whatever the winding', () => {
  const l = [[0, 0], [5600, 0], [5600, 2600], [3900, 2600], [3900, 3850], [0, 3850]];
  for (const ring of [l, [...l].reverse()]) {
    const result = skirtingBoards(project(ring));
    assert.deepEqual([result.inner, result.outer], [5, 1]);
  }
});

test('skirting: an obstacle adds its perimeter and four outer corners', () => {
  const result = skirtingBoards(project(room, { obstacles: [rectangle(1000, 1000, 500, 500)] }));
  assert.deepEqual([result.total, result.inner, result.outer], [20000, 4, 4]);
});

test('skirting: doors are subtracted, windows are not, and the length never goes below zero', () => {
  const marks = [{ type: 'door', width: 900 }, { type: 'door', width: 800 }, { type: 'window', width: 1200 }];
  const result = skirtingBoards(project(room, { marks }));
  assert.deepEqual([result.total, result.doors, result.caps], [16300, 2, 4]);
  assert.equal(skirtingBoards(project(room, { marks: [{ type: 'door', width: 50000 }] })).total, 0);
});

test('skirting: a slightly leaning wall still has four inner corners', () => {
  const result = skirtingBoards(project([[0, 0], [5000, 0], [4900, 4000], [0, 4000]]));
  assert.deepEqual([result.inner, result.outer], [4, 0]);
});

test('material: price by area with the spare material on top', () => {
  const result = materialCost(normalizeCosts({ price: 189 }), 47_220_000, 12);
  assert.equal(Math.round(result.netCost), 8925);
  assert.equal(Math.round(result.cost), Math.round(47.22 * 1.12 * 189));
  assert.equal(result.reserve, 12);
});

test('material: a typed reserve wins over the recommended one, and no price gives no cost', () => {
  const result = materialCost(normalizeCosts({ price: 100, reserve: 5 }), 10_000_000, 12);
  assert.deepEqual([result.reserve, result.withReserve, result.cost], [5, 10.5, 1050]);
  assert.equal(materialCost(defaultCosts(), 10_000_000, 7).cost, null);
});

test('underlay: gross area, rolls and the price per square metre', () => {
  const roll = underlayCost(project(room, { obstacles: [rectangle(1000, 1000, 1000, 1000)], costs: { underlay: { on: true, basis: 'gross', reserve: 5, mode: 'roll', price: 80, rollArea: 10 } } }), 19_000_000);
  assert.deepEqual([roll.base, roll.area, roll.rolls, roll.cost], [20, 21, 3, 240]);
  const area = underlayCost(project(room, { costs: { underlay: { on: true, basis: 'net', reserve: 0, mode: 'area', price: 12 } } }), 20_000_000);
  assert.deepEqual([area.area, area.cost], [20, 240]);
});

test('normalizeCosts: values from a file or a link are range-checked', () => {
  const bad = normalizeCosts({ price: -5, reserve: 'abc', skirting: { pieceLength: 5, cutReserve: 1e9, price: 'x' }, underlay: { mode: 'x', rollArea: 0 } });
  assert.deepEqual(
    [bad.price, bad.reserve, bad.skirting.pieceLength, bad.skirting.cutReserve, bad.skirting.price, bad.underlay.mode, bad.underlay.rollArea],
    [null, null, 2400, 10, null, 'area', 10]
  );
  assert.deepEqual(normalizeCosts(null), defaultCosts());
  assert.equal(normalizeCosts({ price: 12.3456 }).price, 12.35);
});

test('shopping list: bullets with a blank line between items, and the total', () => {
  const full = project(room, {
    marks: [{ type: 'door', width: 900 }],
    costs: { price: 189, skirting: { on: true, price: 25 }, underlay: { on: true, mode: 'roll', price: 80, rollArea: 10 } }
  });
  const material = materialCost(full.costs, 20_000_000, 12);
  const skirting = skirtingBoards(full);
  const underlay = underlayCost(full, 20_000_000);
  const list = shoppingList(full, material, skirting, underlay);
  const blocks = list.split('\n\n');
  assert.equal(blocks.length, 5);
  assert.match(blocks[0], /^Lista zakupów: Test$/);
  assert.match(blocks[1], /^• Panele: 22,40 m²/);
  assert.match(blocks[2], /^• Podkład: 3 rolki po 10 m²/);
  assert.match(blocks[3], /^• Listwy przypodłogowe: 8 szt\./);
  assert.match(blocks[4], /^Razem: 4 673,60 zł$/);
  const total = shoppingTotal(full, material, skirting, underlay);
  assert.deepEqual([total.sum, total.complete, total.priced], [4233.6 + 240 + 200, true, true]);
});

test('shopping total: a ticked item without a price is left out and reported', () => {
  const partial = project(room, { costs: { price: 100, skirting: { on: true } } });
  const total = shoppingTotal(partial, materialCost(partial.costs, 10_000_000, 7), skirtingBoards(partial), null);
  assert.equal(total.complete, false);
  assert.equal(total.priced, true);
  assert.equal(Math.round(total.sum), 1070);
});

test('Polish plural of rolls', () => {
  assert.deepEqual([1, 2, 4, 5, 12, 14, 22, 25].map(rolls), ['1 rolka', '2 rolki', '4 rolki', '5 rolek', '12 rolek', '14 rolek', '22 rolki', '25 rolek']);
});

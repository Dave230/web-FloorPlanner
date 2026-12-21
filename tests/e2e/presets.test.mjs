import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { assertNoErrors, skipReason, startApp, typeInto, wait } from '../helpers/app.mjs';

describe('Gotowe rozmiary', { skip: skipReason }, () => {
  let app;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  const state = page => page.evaluate(() => ({
    options: [...document.querySelectorAll('#preset option')].map(option => option.textContent),
    selected: document.querySelector('#preset').selectedOptions[0].textContent,
    length: document.querySelector('[data-key="length"]').value,
    width: document.querySelector('[data-key="width"]').value,
    update: !document.querySelector('#presetUpdate').hidden,
    remove: !document.querySelector('#presetDelete').hidden,
    reset: !document.querySelector('#presetReset').hidden
  }));
  const pick = async (page, name) => {
    const value = await page.evaluate(label => [...document.querySelectorAll('#preset option')].find(option => option.textContent.startsWith(label))?.value, name);
    assert.ok(value, `no preset starting with "${name}"`);
    await page.select('#preset', value);
    await wait(250);
  };

  test('panels show four panel sizes and no tile sizes', async () => {
    const page = await app.open();
    const { options } = await state(page);
    assert.deepEqual(options, ['Własny rozmiar', 'Standard 1285 × 192 mm', 'Szeroka deska 1380 × 242 mm', 'Długa deska 1800 × 190 mm', 'Jodełka 630 × 126 mm']);
  });

  test('tiles show four tile sizes and no panel sizes', async () => {
    const page = await app.open();
    await page.click('[data-material="tiles"]');
    await wait(250);
    const { options } = await state(page);
    assert.deepEqual(options, ['Własny rozmiar', 'Kwadrat 600 × 600 mm', 'Prostokąt 600 × 1200 mm', 'Duży kwadrat 800 × 800 mm', 'Deska gresowa 200 × 1200 mm']);
  });

  test('choosing a size fills the fields, editing them marks the size as changed and can save it', async () => {
    const page = await app.open();
    await pick(page, 'Szeroka deska');
    let now = await state(page);
    assert.deepEqual([now.length, now.width, now.update], ['1380', '242', false]);
    await typeInto(page, '[data-key="length"]', '1400');
    now = await state(page);
    assert.match(now.selected, /\(zmieniony\)$/);
    assert.equal(now.update, true);
    await page.click('#presetUpdate');
    now = await state(page);
    assert.equal(now.update, false);
    assert.equal(now.reset, true, 'the list differs from the defaults now');
    assertNoErrors(assert, page);
  });

  test('typing the values of a size selects it', async () => {
    const page = await app.open();
    await typeInto(page, '[data-key="length"]', '1800');
    await typeInto(page, '[data-key="width"]', '190');
    assert.equal((await state(page)).selected, 'Długa deska 1800 × 190 mm');
  });

  test('a size can be saved under a name, kept after a reload, deleted and the defaults restored', async () => {
    const page = await app.open({ answer: 'Moj panel' });
    await typeInto(page, '[data-key="length"]', '1220');
    await typeInto(page, '[data-key="width"]', '180');
    await page.click('#presetSave');
    await wait(200);
    assert.ok((await state(page)).options.includes('Moj panel'));
    await page.reload({ waitUntil: 'networkidle0' });
    await wait(400);
    assert.ok((await state(page)).options.includes('Moj panel'), 'the list is kept in the browser');
    await pick(page, 'Moj panel');
    await page.click('#presetDelete');
    assert.ok(!(await state(page)).options.includes('Moj panel'));
    await pick(page, 'Standard');
    await page.click('#presetDelete');
    assert.ok(!(await state(page)).options.some(name => name.startsWith('Standard')), 'a built-in size can be deleted too');
    await page.click('#presetReset');
    const restored = await state(page);
    assert.equal(restored.options.length, 5);
    assert.equal(restored.reset, false);
  });

  test('a list saved by the first version keeps the sizes the user added and drops the old built-in ones', async () => {
    const stored = JSON.stringify([
      { id: 'panel-1380', name: 'Panel 1380 × 193 mm', material: 'panels', length: 1380, width: 193 },
      { id: 'moj-1', name: 'Moj stary', material: 'panels', length: 1000, width: 100 }
    ]);
    const page = await app.open({ storage: { 'planer-podlogi:presets': stored } });
    const { options } = await state(page);
    assert.ok(options.includes('Moj stary'));
    assert.ok(!options.includes('Panel 1380 × 193 mm'));
    assert.ok(options.includes('Szeroka deska 1380 × 242 mm'));
  });
});

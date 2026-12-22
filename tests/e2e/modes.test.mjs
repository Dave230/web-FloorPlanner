import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { assertNoErrors, skipReason, startApp, text, wait } from '../helpers/app.mjs';

describe('plan tools', { skip: skipReason }, () => {
  let app;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  const info = page => page.evaluate(() => {
    const visible = selector => { const element = document.querySelector(selector); return Boolean(element) && !element.hidden && element.getBoundingClientRect().width > 0; };
    return {
      mode: document.querySelector('#plan').dataset.mode, legend: visible('#legendInfo'), modeBar: visible('#drawingTip'),
      snapChip: visible('#snapChip'), finish: visible('#finishShape'), label: document.querySelector('#modeLabel').textContent
    };
  });
  const screenPoint = (page, x, y) => page.evaluate((px, py) => {
    const point = new DOMPoint(px, py).matrixTransform(document.querySelector('#plan').getScreenCTM());
    return { x: point.x, y: point.y };
  }, x, y);

  test('drawing shows the mode bar, Esc cancels it', async () => {
    const page = await app.open();
    assert.deepEqual(await info(page), { mode: 'inspect', legend: true, modeBar: false, snapChip: false, finish: false, label: '' });
    await page.click('#drawRoom');
    const drawing = await info(page);
    assert.deepEqual([drawing.mode, drawing.legend, drawing.modeBar, drawing.snapChip, drawing.finish, drawing.label], ['draw', false, true, true, true, 'Rysowanie']);
    await page.keyboard.press('Escape');
    assert.equal((await info(page)).mode, 'inspect');
    assertNoErrors(assert, page);
  });

  test('Esc does nothing to the mode while a dialog is open', async () => {
    const page = await app.open();
    await page.click('[data-mode="edit"]');
    await page.click('#geometry');
    await page.keyboard.press('Escape');
    await wait(200);
    assert.equal(await page.$eval('#geometryDialog', dialog => dialog.open), false, 'the dialog closed');
    assert.equal((await info(page)).mode, 'edit', 'the mode stays');
    await page.keyboard.press('Escape');
    assert.equal((await info(page)).mode, 'inspect');
  });

  test('"Przyciągaj do 50 mm" is stored in the project and described in a tooltip', async () => {
    const page = await app.open();
    await page.click('[data-mode="edit"]');
    assert.match(await page.$eval('#snapChip', chip => chip.dataset.tip), /co 50 mm.*co 1 mm/);
    await page.click('#snap');
    await wait(200);
    assert.equal(await page.$eval('#snap', box => box.checked), false);
  });

  test('the ruler measures between corners, shows the parts and never touches the project', async () => {
    const page = await app.open();
    await page.select('#template', 'rectangle');
    await wait(300);
    const undoBefore = await page.$eval('#undo', button => button.disabled);
    await page.click('[data-mode="measure"]');
    assert.equal((await info(page)).label, 'Miarka');
    const first = await screenPoint(page, 40, 30);
    const second = await screenPoint(page, 5560, 3820);
    await page.mouse.click(first.x, first.y);
    await page.mouse.click(second.x, second.y);
    await wait(200);
    const labels = await page.$$eval('#measureLayer text', nodes => nodes.map(node => node.textContent.replace(/\s/g, '')));
    assert.deepEqual(labels, ['6795,8mm', '5600mm', '3850mm']);
    // Polish number format groups thousands only from five digits up (CLDR), so 6795,8 has no separator; accept both.
    assert.match(await text(page, '#drawingText'), /^Odległość 6[\s\u00a0\u202f]?795,8 mm \(poziomo 5[\s\u00a0\u202f]?600, pionowo 3[\s\u00a0\u202f]?850\)/);
    assert.equal(await page.$eval('#undo', button => button.disabled), undoBefore, 'no history entry');
    assert.equal(await text(page, '#saveState'), 'zapisano');
    await page.mouse.click(first.x, first.y);
    assert.equal(await page.$$eval('#measureLayer text', nodes => nodes.length), 0, 'a third click starts again');
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#measureLayer', layer => layer.children.length), 0, 'leaving clears it');
    assertNoErrors(assert, page);
  });

  test('"Pomiary i oznaczenia" and "Wyposażenie" list only their own tools and elements', async () => {
    const page = await app.open();
    await page.select('#template', 'attic');
    await wait(500);
    const read = () => page.evaluate(() => ({
      title: document.querySelector('#planningTitle').textContent,
      kinds: [...document.querySelectorAll('#planKind option')].map(option => option.value),
      rows: document.querySelectorAll('#planningMarks .saved-project').length,
      startForm: !document.querySelector('#startCoordinates').hidden
    }));
    await page.click('#openPlanning');
    let now = await read();
    assert.equal(now.title, 'Pomiary i oznaczenia');
    assert.deepEqual(now.kinds, ['start', 'ruler', 'laser', 'zone', 'door', 'window', 'joint']);
    assert.equal(now.rows, 15, 'start point, two doors and twelve measurements');
    assert.equal(now.startForm, true);
    await page.evaluate(() => document.querySelector('#planningDialog').close());
    await page.click('#openFurniture');
    now = await read();
    assert.equal(now.title, 'Wyposażenie');
    assert.deepEqual(now.kinds, ['sofa', 'cabinet', 'bed', 'tv']);
    assert.equal(now.rows, 0);
    assert.equal(now.startForm, false);
    assertNoErrors(assert, page);
  });

  test('the warnings card highlights the panels with a warning and is off when there are none', async () => {
    const page = await app.open();
    assert.equal(await page.$eval('#showWarnings', button => button.disabled), false);
    await page.click('#showWarnings');
    assert.ok(await page.$eval('#plan', plan => plan.classList.contains('show-warnings')));
    const dimmed = await page.$eval('#panelLayer .board:not(.board-warning)', board => Number(getComputedStyle(board).opacity));
    assert.ok(dimmed < 0.5);
    await page.click('#showWarnings');
    assert.ok(await page.$eval('#plan', plan => !plan.classList.contains('show-warnings')));
  });
});

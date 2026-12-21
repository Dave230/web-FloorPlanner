import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { assertNoErrors, skipReason, startApp, wait } from '../helpers/app.mjs';

describe('tooltips', { skip: skipReason }, () => {
  let app;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  const shown = page => page.evaluate(() => {
    const tip = document.querySelector('#tooltip');
    const { left, right, top, bottom } = tip.getBoundingClientRect();
    return { open: tip.matches(':popover-open'), text: tip.textContent, left, right, top, bottom, width: innerWidth, height: innerHeight };
  });

  // The tooltip must stay whole inside the window: the side panel, the toolbar and the corners used to cut it off.
  for (const selector of ['#openPlanning', '#openFurniture', '[data-mode="inspect"]', '[data-mode="edit"]', '#fit', '#undo', '#theme', '#save', '#presetSave', '#showWarnings']) {
    test(`tooltip of ${selector} is shown whole`, async () => {
      const page = await app.open({ width: 1300, height: 800 });
      await page.$eval(selector, element => element.scrollIntoView({ block: 'center' }));
      const text = await page.$eval(selector, element => element.dataset.tip);
      if (!text) return; // not every control has one
      await page.hover(selector);
      await wait(150);
      const tip = await shown(page);
      assert.ok(tip.open, 'the tooltip is open');
      assert.equal(tip.text, text);
      assert.ok(tip.left >= 0 && tip.right <= tip.width && tip.top >= 0 && tip.bottom <= tip.height, `inside the window: ${JSON.stringify(tip)}`);
      await page.mouse.move(5, 5);
      await wait(100);
      assert.equal((await shown(page)).open, false, 'it goes away with the pointer');
      assertNoErrors(assert, page);
    });
  }

  test('the tooltip of a side panel button is not cut off by the scrolling panel', async () => {
    const page = await app.open({ width: 1300, height: 800 });
    await page.$eval('#openPlanning', element => element.scrollIntoView({ block: 'center' }));
    await page.hover('#openPlanning');
    await wait(150);
    const tip = await shown(page);
    const panel = await page.$eval('#settingsSidebar', element => element.getBoundingClientRect().left);
    assert.ok(tip.open && tip.text.includes('Pomiary'));
    assert.ok(tip.left < panel + 400, 'it may reach out over the plan');
    assert.ok(tip.left >= 0);
  });
});

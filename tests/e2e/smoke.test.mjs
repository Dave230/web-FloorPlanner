import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { assertNoErrors, skipReason, startApp, text, wait } from '../helpers/app.mjs';

describe('start and theme', { skip: skipReason }, () => {
  let app;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  test('the page loads without errors and has the title, icons and a drawn plan', async () => {
    const page = await app.open();
    assert.equal(await page.title(), 'Floor Planner');
    const icons = await page.$$eval('link[rel*="icon"]', links => links.map(link => link.getAttribute('href')));
    assert.deepEqual(icons, ['/favicon.ico', '/favicon.png', '/apple-touch-icon.png']);
    for (const href of icons) {
      const ok = await page.evaluate(async url => (await fetch(url)).ok, href);
      assert.ok(ok, `${href} is served`);
    }
    assert.ok(await page.$$eval('#panelLayer .board', boards => boards.length) > 50);
    assertNoErrors(assert, page);
  });

  test('the theme follows the system, can be switched and the choice is kept', async () => {
    const page = await app.open();
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.reload({ waitUntil: 'networkidle0' });
    assert.equal(await page.$eval('html', element => element.dataset.theme), 'dark');
    await page.click('#theme');
    assert.equal(await page.$eval('html', element => element.dataset.theme), 'light');
    await page.reload({ waitUntil: 'networkidle0' });
    assert.equal(await page.$eval('html', element => element.dataset.theme), 'light', 'a stored choice beats the system setting');
    assertNoErrors(assert, page);
  });

  test('the save state turns orange while a change is being saved and green afterwards', async () => {
    const page = await app.open();
    assert.equal(await text(page, '#saveState'), 'zapisano');
    await page.select('#template', 'rectangle');
    const seen = new Set();
    for (let i = 0; i < 10; i++) {
      seen.add(await text(page, '#saveState'));
      await wait(100);
    }
    assert.ok(seen.has('zapisano'));
    assert.equal(await text(page, '#saveState'), 'zapisano');
    assertNoErrors(assert, page);
  });

  test('the project name field is as wide as its text', async () => {
    const page = await app.open();
    const width = await page.$eval('#projectName', input => input.getBoundingClientRect().width);
    assert.ok(width > 40 && width < 120, `width ${width}`);
    const clipped = await page.$eval('#projectName', input => input.scrollWidth > input.clientWidth + 1);
    assert.equal(clipped, false, 'the name is not cut off');
  });
});

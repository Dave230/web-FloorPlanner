import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { assertNoErrors, skipReason, startApp, text, wait } from '../helpers/app.mjs';

describe('sharing', { skip: skipReason }, () => {
  let app, links;
  before(async () => {
    app = await startApp();
    const author = await app.open();
    await author.select('#template', 'attic');
    await wait(400);
    await author.evaluate(() => {
      window.__links = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async link => { window.__links.push(link); } }, configurable: true });
    });
    await author.click('#share');
    await author.click('#shareView');
    await wait(400);
    await author.click('#share');
    await author.click('#shareEdit');
    await wait(400);
    links = await author.evaluate(() => window.__links);
  });
  after(async () => { await app.close(); });

  const hashOf = link => link.slice(link.indexOf('#'));
  const state = page => page.evaluate(() => ({
    large: document.querySelector('#workspace').classList.contains('is-large'),
    sidebarClosed: document.querySelector('#workspace').classList.contains('sidebar-closed'),
    mode: document.querySelector('#plan').dataset.mode,
    previewBar: !document.querySelector('#previewBar').hidden,
    save: document.querySelector('#saveState').textContent
  }));

  test('the menu gives a preview link and an edit link', () => {
    assert.equal(links.length, 2);
    assert.ok(links[0].endsWith('&view=1'));
    assert.ok(!links[1].includes('&'));
    assert.equal(hashOf(links[0]).replace('&view=1', ''), hashOf(links[1]));
  });

  test('the preview opens full screen, without the side panel, in "Przesuń widok", without asking anything', async () => {
    const page = await app.open({ hash: hashOf(links[0]) });
    assert.deepEqual(await state(page), { large: true, sidebarClosed: true, mode: 'pan', previewBar: true, save: 'podgląd' });
    assert.deepEqual(page.dialogs, []);
    assertNoErrors(assert, page);
  });

  test('in the preview the instruction opens from the toolbar and dragging only moves the view', async () => {
    const page = await app.open({ hash: hashOf(links[0]) });
    const layout = () => page.$eval('#panelLayer', layer => layer.innerHTML.length);
    const before = await layout();
    await page.mouse.move(500, 400);
    await page.mouse.down();
    await page.mouse.move(620, 460, { steps: 5 });
    await page.mouse.up();
    await wait(200);
    assert.equal(await layout(), before, 'the layout did not move');
    assert.equal((await state(page)).save, 'podgląd');
    await page.click('#previewInstruction');
    await wait(500);
    assert.ok(await page.$eval('#installationDialog', dialog => dialog.open));
  });

  test('"Edytuj kopię" leaves the preview and keeps the project as the recipient\'s own copy', async () => {
    const page = await app.open({ hash: hashOf(links[0]) });
    await page.click('#previewEdit');
    await wait(600);
    assert.deepEqual(await state(page), { large: false, sidebarClosed: false, mode: 'inspect', previewBar: false, save: 'zapisano' });
  });

  test('the first change in the preview ends it', async () => {
    const page = await app.open({ hash: hashOf(links[0]) });
    await page.click('#toggleSidebar');
    await page.select('#template', 'rectangle');
    await wait(500);
    const now = await state(page);
    assert.equal(now.previewBar, false);
    assert.equal(now.save, 'zapisano');
  });

  test('leaving full screen with Esc ends the preview', async () => {
    const page = await app.open({ hash: hashOf(links[0]) });
    await page.keyboard.press('Escape');
    await wait(300);
    const now = await state(page);
    assert.equal(now.large, false);
    assert.equal(now.previewBar, false);
  });

  test('the edit link asks before adding a copy and opens the normal view', async () => {
    const page = await app.open({ hash: hashOf(links[1]) });
    assert.equal(page.dialogs.length, 1);
    assert.match(page.dialogs[0], /Wczytać go jako nową kopię/);
    const now = await state(page);
    assert.equal(now.large, false);
    assert.equal(now.previewBar, false);
    assert.equal(await text(page, '#saveState'), 'zapisano');
  });

  test('a broken link shows a message and leaves the app usable', async () => {
    const page = await app.open({ hash: '#p=1.AAAA' });
    assert.ok(await page.$eval('#panelLayer .board', board => Boolean(board)));
    assert.match(await text(page, '#toast'), /Nie można wczytać projektu z linku/);
  });

  test('the share menu closes with Esc and with a click outside', async () => {
    const page = await app.open();
    await page.click('#share');
    assert.equal(await page.$eval('#shareMenu', menu => menu.hidden), false);
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#shareMenu', menu => menu.hidden), true);
    await page.click('#share');
    await page.mouse.click(300, 400);
    assert.equal(await page.$eval('#shareMenu', menu => menu.hidden), true);
  });
});

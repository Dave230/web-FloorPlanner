import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { assertNoErrors, rect, skipReason, startApp, wait } from '../helpers/app.mjs';

const close = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;

describe('layout', { skip: skipReason }, () => {
  let app;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  test('wide window: the four figures sit under the plan, the side panel runs along the whole height', async () => {
    const page = await app.open({ width: 1500, height: 900 });
    const card = await rect(page, '.canvas-card');
    const figures = await rect(page, '#workspaceSummary');
    const panel = await rect(page, '#settingsSidebar');
    assert.ok(close(figures.left, card.left) && close(figures.right, card.right), 'the figures are as wide as the plan');
    assert.ok(figures.top >= card.bottom - 1, 'the figures are below the plan');
    assert.ok(panel.left >= card.right, 'the panel is beside the plan');
    assert.ok(close(panel.top, card.top), 'the panel starts at the top of the plan');
    assert.ok(close(panel.bottom, figures.bottom), 'the panel reaches the bottom of the figures');
    assert.ok(panel.width >= 340 && panel.width <= 395, `panel width ${panel.width}`);
    const scrolls = await page.$eval('#settingsSidebar', element => element.scrollHeight > element.clientHeight);
    assert.ok(scrolls, 'the panel scrolls inside');
    assertNoErrors(assert, page);
  });

  test('the costs card is the last card of the side panel', async () => {
    const page = await app.open();
    const last = await page.$eval('#settingsSidebar', panel => panel.lastElementChild.className);
    assert.match(last, /costs-card/);
  });

  for (const width of [1200, 1100, 800, 600]) {
    test(`${width} px: one column, plan on the full width, figures as a 2 x 2 grid at the very bottom`, async () => {
      const page = await app.open({ width, height: 900 });
      const card = await rect(page, '.canvas-card');
      const panel = await rect(page, '#settingsSidebar');
      const figures = await rect(page, '#workspaceSummary');
      assert.ok(card.width >= width - 100, `the plan is ${card.width} px wide`);
      assert.ok(panel.top >= card.bottom - 1, 'the panel is below the plan');
      assert.ok(figures.top >= panel.bottom - 1, 'the figures are below the panel');
      assert.ok(panel.width >= Math.min(width - 60, 880), `the panel is ${panel.width} px wide`);
      const tops = await page.$$eval('.stats > *', boxes => [...new Set(boxes.map(box => Math.round(box.getBoundingClientRect().top)))]);
      const lefts = await page.$$eval('.stats > *', boxes => [...new Set(boxes.map(box => Math.round(box.getBoundingClientRect().left)))]);
      assert.equal(tops.length, 2, 'two rows');
      assert.equal(lefts.length, 2, 'two columns');
      const columns = await page.$eval('#settingsSidebar', element => getComputedStyle(element).gridTemplateColumns.split(' ').length);
      assert.equal(columns, 1, 'the cards are in one column');
    });
  }

  // Sweep the whole range between a phone and a wide screen: nothing may be cut off or overflow the page.
  test('from 360 to 1700 px nothing is clipped, nothing overflows and the figures stay on one line', async () => {
    const page = await app.open({ width: 1500, height: 900 });
    const problems = [];
    for (const width of [1700, 1500, 1300, 1201, 1200, 1100, 1000, 900, 800, 701, 700, 641, 640, 600, 500, 420, 390, 360]) {
      await page.setViewport({ width, height: 900 });
      await wait(250);
      const found = await page.evaluate(() => {
        const out = [];
        const card = document.querySelector('.canvas-card').getBoundingClientRect();
        for (const tool of document.querySelectorAll('.canvas-tools .tool')) {
          const box = tool.getBoundingClientRect();
          if (box.width && (box.left < card.left - 1 || box.right > card.right + 1)) out.push(`tool ${tool.getAttribute('aria-label')} sticks out of the plan`);
        }
        const tools = document.querySelector('.canvas-tools').getBoundingClientRect();
        if (tools.right > card.right + 1) out.push('the toolbar sticks out of the plan');
        if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(`the page is ${document.documentElement.scrollWidth} px wide`);
        for (const figure of document.querySelectorAll('.stats strong')) {
          const lineHeight = parseFloat(getComputedStyle(figure).fontSize) * 1.6;
          if (figure.getBoundingClientRect().height > lineHeight) out.push(`the figure "${figure.textContent}" wraps`);
          if (figure.scrollWidth > figure.parentElement.clientWidth + 1) out.push(`the figure "${figure.textContent}" is wider than its box`);
        }
        for (const field of document.querySelectorAll('.settings-card input:not([type=range]):not([type=checkbox]), .settings-card select')) {
          const box = field.getBoundingClientRect();
          const parent = field.closest('.settings-card').getBoundingClientRect();
          if (box.width && box.right > parent.right + 1) out.push(`a field sticks out of its card (${field.id || field.dataset.key})`);
        }
        return out;
      });
      for (const message of found) problems.push(`${width} px: ${message}`);
    }
    assert.deepEqual(problems, []);
  });

  test('narrow plan: only the active tool keeps its name', async () => {
    const page = await app.open({ width: 700, height: 900 });
    const visible = await page.$$eval('.canvas-tools .tool-label', labels => labels.filter(label => label.getBoundingClientRect().width > 0).map(label => label.textContent));
    assert.deepEqual(visible, ['Wybierz']);
  });

  test('wide plan: every tool has its name', async () => {
    const page = await app.open({ width: 1700, height: 900 });
    const visible = await page.$$eval('.canvas-tools .tool-label', labels => labels.filter(label => label.getBoundingClientRect().width > 0).length);
    assert.equal(visible, 5);
  });

  test('the full-screen work area and the hidden side panel still work', async () => {
    const page = await app.open();
    await page.click('#toggleWorkspace');
    assert.ok(await page.$eval('#workspace', element => element.classList.contains('is-large')));
    assert.ok(await page.$eval('#toggleSidebar', element => !element.hidden));
    await page.click('#toggleSidebar');
    assert.ok(await page.$eval('#workspace', element => element.classList.contains('sidebar-closed')));
    await page.click('#toggleWorkspace');
    assert.ok(await page.$eval('#workspace', element => !element.classList.contains('is-large')));
    assertNoErrors(assert, page);
  });
});

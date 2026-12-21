import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { assertNoErrors, skipReason, startApp, text, typeInto, wait } from '../helpers/app.mjs';

const money = value => value.replace(/\s/g, ' ').replace(',', '.').replace(/[^\d.]/g, '');

describe('Koszty i zapas', { skip: skipReason }, () => {
  let app;
  before(async () => { app = await startApp(); });
  after(async () => { await app.close(); });

  async function clipboardOf(page) {
    await page.evaluate(() => {
      window.__copied = null;
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.__copied = value; } }, configurable: true });
    });
    await page.click('#copyShopping');
    await wait(200);
    return page.evaluate(() => window.__copied);
  }

  test('price by area: net cost and cost with the recommended reserve', async () => {
    const page = await app.open();
    await page.select('#template', 'rectangle');
    await wait(300);
    assert.equal(await text(page, '#costNet'), '—', 'no price, no cost');
    assert.equal(await text(page, '#costReservePill'), '+12%');
    await typeInto(page, '#costPrice', '189');
    const area = Number(money(await text(page, '#costArea')));
    assert.ok(Math.abs(area - 21.56) < 0.01, `area ${area}`);
    assert.ok(Math.abs(Number(money(await text(page, '#costNet'))) - 21.56 * 189) < 0.5);
    assert.ok(Math.abs(Number(money(await text(page, '#costTotal'))) - 21.56 * 1.12 * 189) < 0.5);
    assertNoErrors(assert, page);
  });

  test('the recommended reserve follows the layout, a typed one is kept until it is reset', async () => {
    const page = await app.open();
    await page.click('[data-pattern="straight"]');
    await wait(300);
    await page.select('#angle', '0');
    await wait(300);
    assert.equal(await text(page, '#costReservePill'), '+7%');
    await page.evaluate(() => {
      const range = document.querySelector('#costReserve');
      range.value = 20;
      range.dispatchEvent(new Event('input', { bubbles: true }));
      range.dispatchEvent(new Event('change', { bubbles: true }));
    });
    assert.equal(await text(page, '#costReservePill'), '+20%');
    assert.equal(await page.$eval('#costReserveReset', button => button.hidden), false);
    await page.click('#costReserveReset');
    assert.equal(await text(page, '#costReservePill'), '+7%');
  });

  test('the total appears once skirting or underlay is ticked, in the same orange style as the cost with reserve', async () => {
    const page = await app.open();
    await page.select('#template', 'rectangle');
    await typeInto(page, '#costPrice', '100');
    assert.equal(await page.$eval('#costGrand', element => element.hidden), true);
    await page.evaluate(() => { document.querySelector('#skirtingBox').open = true; });
    await page.click('#skOn');
    await typeInto(page, '#skPrice', '25');
    assert.equal(await page.$eval('#costGrand', element => element.hidden), false);
    const total = Number(money(await text(page, '#costGrandValue')));
    const material = Number(money(await text(page, '#costTotal')));
    const skirting = 9 * 25;
    assert.ok(Math.abs(total - (material + skirting)) < 0.5, `${total} vs ${material + skirting}`);
    const colours = await page.evaluate(() => ({
      grand: getComputedStyle(document.querySelector('#costGrandValue')).color,
      total: getComputedStyle(document.querySelector('#costTotal')).color,
      size: [getComputedStyle(document.querySelector('#costGrandValue')).fontSize, getComputedStyle(document.querySelector('#costTotal')).fontSize]
    }));
    assert.equal(colours.grand, colours.total);
    assert.equal(colours.size[0], colours.size[1]);
    // the grand total sits directly above the copy button
    const order = await page.evaluate(() => {
      const grand = document.querySelector('#costGrand').getBoundingClientRect();
      const button = document.querySelector('#copyShopping').getBoundingClientRect();
      return button.top >= grand.bottom - 1 && button.top - grand.bottom < 40;
    });
    assert.ok(order);
    await page.click('#skOn');
    assert.equal(await page.$eval('#costGrand', element => element.hidden), true, 'unticking hides it again');
    assertNoErrors(assert, page);
  });

  test('the copied list is a bulleted text with a blank line between items and a total', async () => {
    const page = await app.open();
    await page.select('#template', 'rectangle');
    await typeInto(page, '#costPrice', '100');
    await page.evaluate(() => { document.querySelector('#skirtingBox').open = true; document.querySelector('#underlayBox').open = true; });
    await page.click('#skOn');
    await typeInto(page, '#skPrice', '25');
    await page.click('#ulOn');
    await page.select('#ulMode', 'roll');
    await typeInto(page, '#ulPrice', '80');
    const list = await clipboardOf(page);
    const blocks = list.split('\n\n');
    assert.match(blocks[0], /^Lista zakupów: /);
    assert.ok(blocks.slice(1, -1).every(block => block.startsWith('• ')), 'every item is a bullet');
    assert.match(blocks.at(-1), /^Razem: /);
    assert.equal(blocks.length, 5);
    assert.match(list, /3 rolki po 10 m²/);
  });

  test('the costs are saved with the project', async () => {
    const page = await app.open();
    await typeInto(page, '#costPrice', '150');
    await wait(700);
    await page.reload({ waitUntil: 'networkidle0' });
    await wait(500);
    assert.equal(await page.$eval('#costPrice', input => input.value), '150');
  });
});

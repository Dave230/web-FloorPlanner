import { expect, test } from './fixtures.js';
import { openApp, savedProjects, typeInto } from './app.js';

// Two tabs on one project (F-75). The tabs normally tell each other about saves (BroadcastChannel). Here the second
// tab gets a channel that never delivers, as when the browser froze it, so only the revision check in saveToLibrary
// can notice that the first tab saved in between.
const deafChannel = () => {
  window.BroadcastChannel = class { postMessage() {} addEventListener() {} close() {} };
};
const settled = page => expect(page.locator('#saveState')).toHaveText('zapisano');

async function twoTabs(page, context, answer) {
  await openApp(page);
  await typeInto(page, '[data-key=length]', 700);
  await settled(page);
  const second = await context.newPage();
  await second.addInitScript(deafChannel);
  // The confirm answer of the user: true = OK, false = Anuluj. The questions are kept in window.__confirms.
  await second.addInitScript(reply => {
    window.__confirms = [];
    window.confirm = message => { window.__confirms.push(message); return reply; };
  }, answer);
  await openApp(second);
  await expect(second.locator('[data-key=length]')).toHaveValue('700');
  // Tab 1 saves a new width.
  await page.bringToFront();
  await typeInto(page, '[data-key=width]', 150);
  await settled(page);
  // Tab 2 still shows the old width and changes the gap.
  await second.bringToFront();
  await typeInto(second, '[data-key=gap]', 10);
  return second;
}

test('a single tab saves its edits without any conflict question', async ({ page }) => {
  await openApp(page);
  for (const [key, value] of [['length', 700], ['width', 150], ['gap', 10]]) {
    await typeInto(page, `[data-key=${key}]`, value);
    await settled(page);
  }
  expect(page.dialogs).toEqual([]);
  const [record] = await savedProjects(page);
  expect([record.settings.length, record.settings.width, record.settings.gap]).toEqual([700, 150, 10]);
});

test('a tab that missed a save from another tab asks; OK loads the newer version', async ({ page, context }) => {
  const second = await twoTabs(page, context, true);
  await expect.poll(() => second.evaluate(() => window.__confirms.length)).toBe(1);
  expect(await second.evaluate(() => window.__confirms[0])).toMatch(/zmieniono w innej karcie/);
  // The newer version from tab 1 is shown, tab 2's unsaved gap is dropped as the user chose.
  await expect(second.locator('[data-key=width]')).toHaveValue('150');
  const records = await savedProjects(second);
  expect(records).toHaveLength(1);
  expect(records[0].settings.width).toBe(150);
});

test('a tab that missed a save from another tab asks; Cancel keeps its work as a copy and loses nothing', async ({ page, context }) => {
  const second = await twoTabs(page, context, false);
  await expect.poll(() => second.evaluate(() => window.__confirms.length)).toBe(1);
  await expect.poll(async () => (await savedProjects(second)).length).toBe(2);
  const records = await savedProjects(second);
  const original = records.find(record => !record.name.includes('kopia z innej karty'));
  const copy = records.find(record => record.name.includes('kopia z innej karty'));
  // Tab 1's width stays in the original, tab 2's gap is in the copy.
  expect(original.settings.width).toBe(150);
  expect(copy.settings.gap).toBe(10);
  await expect(second.locator('#projectName')).toHaveValue(copy.name);
});

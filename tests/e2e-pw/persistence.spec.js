import { readFile } from 'node:fs/promises';
import { test, expect } from './fixtures.js';
import { openApp, savedProjects, summary, typeInto } from './app.js';

// Phase 4 (P4): the project is kept in IndexedDB, exported to JSON and imported back.
// Every test starts with a fresh browser profile (fixtures.js), so the library starts empty.

// What the user sees of the open project: the fields, the room line, the cards and the chips.
async function visible(page) {
  return {
    name: await page.inputValue('#projectName'),
    template: await page.inputValue('#template'),
    roomInfo: (await page.textContent('#roomInfo')).trim(),
    length: await page.inputValue('[data-key=length]'),
    width: await page.inputValue('[data-key=width]'),
    offsetX: await page.inputValue('[data-key=offsetX]'),
    offsetY: await page.inputValue('[data-key=offsetY]'),
    pattern: await page.getAttribute('[data-pattern][aria-pressed=true]', 'data-pattern'),
    ...(await summary(page))
  };
}

// Autosave runs after every edit; "zapisano" means the last snapshot reached the library.
async function settled(page) {
  await expect(page.locator('#saveState')).toHaveText('zapisano');
  await page.waitForTimeout(200);
}

// A handful of edits of different kinds: template, name, panel size, pattern, layout offset and a saved variant.
async function editProject(page) {
  await page.selectOption('#template', 'rectangle');
  await page.waitForTimeout(200);
  await page.fill('#projectName', 'Salon testowy');
  await typeInto(page, '[data-key=length]', 1285);
  await typeInto(page, '[data-key=width]', 192);
  await page.click('[data-pattern=straight]');
  await page.click('#advanced summary');
  await typeInto(page, '[data-key=offsetX]', 120);
  await typeInto(page, '[data-key=offsetY]', -40);
  await page.click('#openVariants');
  await page.fill('#variantName', 'Wariant prosty');
  await page.click('#variantForm button');
  await expect(page.locator('#variantRows tr')).toHaveCount(2);
  await page.click('#variantsDialog .close');
  await settled(page);
}

async function importFile(page, name, text) {
  await page.click('#openProjects');
  await expect(page.locator('#projectsDialog')).toHaveJSProperty('open', true);
  await page.setInputFiles('#importFile', { name, mimeType: 'application/json', buffer: Buffer.from(text) });
}

async function exported(page) {
  const download = await Promise.all([page.waitForEvent('download'), page.click('#export')]).then(([item]) => item);
  return { name: download.suggestedFilename(), json: JSON.parse(await readFile(await download.path(), 'utf8')) };
}

test.describe('P4 persistence', () => {
  test('nothing is stored before the first edit, and the first edit is stored at once', async ({ page }) => {
    await openApp(page);
    expect(await savedProjects(page)).toEqual([]);
    await typeInto(page, '[data-key=length]', 700);
    await settled(page);
    const records = await savedProjects(page);
    expect(records).toHaveLength(1);
    expect(records[0].settings.length).toBe(700);
    expect(page.errors).toEqual([]);
  });

  test('edits survive a reload: fields, room, numbers and variants come back from IndexedDB', async ({ page }) => {
    await openApp(page);
    await editProject(page);
    const before = await visible(page);
    // Precondition: the edits really changed the default project.
    expect(before).toMatchObject({ name: 'Salon testowy', template: 'rectangle', roomInfo: '4 narożników · przeszkody: 0', length: '1285',
      width: '192', offsetX: '120', offsetY: '-40', pattern: 'straight', message: '' });
    const [record] = await savedProjects(page);
    expect(record).toMatchObject({ name: 'Salon testowy', template: 'rectangle', room: [[0, 0], [5600, 0], [5600, 3850], [0, 3850]] });
    expect(record.settings).toMatchObject({ length: 1285, width: 192, pattern: 'straight', offsetX: 120, offsetY: -40 });

    await page.reload();
    await expect(page.locator('#projectName')).toHaveValue('Salon testowy');
    await page.waitForTimeout(300);
    expect(await visible(page)).toEqual(before);
    await page.click('#openVariants');
    await expect(page.locator('#variantRows tr')).toHaveCount(2);
    await expect(page.locator('#variantRows tr').nth(1).locator('td').first()).toHaveText(/^Wariant prosty · Panele · Prosty/);
    // A reload starts a new session: there is nothing to undo, and the library still holds one project.
    await page.click('#variantsDialog .close');
    await expect(page.locator('#undo')).toBeDisabled();
    expect(await savedProjects(page)).toHaveLength(1);
    expect(page.errors).toEqual([]);
  });

  test('"Eksportuj" writes <name>.panele.json that restores the same numbers when imported, as a new copy', async ({ page }) => {
    await openApp(page);
    await editProject(page);
    const atExport = await visible(page);
    const file = await exported(page);
    expect(file.name).toBe('Salon testowy.panele.json');
    const [record] = await savedProjects(page);
    expect(file.json).toMatchObject({ version: 1, id: record.id, name: 'Salon testowy', template: 'rectangle', room: record.room, obstacles: [] });
    expect(file.json.settings).toEqual(record.settings);
    expect(file.json.planning.variants).toHaveLength(1);

    // Change the open project, so the import has something to restore.
    await typeInto(page, '[data-key=length]', 900);
    await settled(page);
    expect((await visible(page)).needed).not.toBe(atExport.needed);

    await importFile(page, file.name, JSON.stringify(file.json));
    await expect(page.locator('#projectsDialog')).toHaveJSProperty('open', false);
    await expect(page.locator('#projectName')).toHaveValue('Salon testowy');
    await page.waitForTimeout(300);
    expect(await visible(page)).toEqual(atExport);
    await settled(page);
    const records = await savedProjects(page);
    expect(records).toHaveLength(2);
    const copy = records.find(item => item.id !== record.id);
    expect(copy.settings).toEqual(file.json.settings);
    // The original stays in the library with the change made after the export.
    expect(records.find(item => item.id === record.id).settings.length).toBe(900);
    expect(page.errors).toEqual([]);
  });

  for (const [label, makeFile] of [
    ['a file that is not JSON', () => '{"version": 1, "name": "Uszkodzony", "room": [[0,0],[10'],
    ['a project without "room"', json => JSON.stringify({ ...json, room: undefined })],
    ['a project of another version', json => JSON.stringify({ ...json, version: 2 })],
    ['an empty file', () => '']
  ]) {
    test(`importing ${label} shows "#projectError" and leaves the open project and the library unchanged`, async ({ page }) => {
      await openApp(page);
      await editProject(page);
      const { json } = await exported(page);
      const before = await visible(page);
      const library = await savedProjects(page);
      expect(library).toHaveLength(1);

      await importFile(page, 'zly.panele.json', makeFile(json));
      await expect(page.locator('#projectError')).toHaveText('Nie udało się wczytać pliku. Wybierz JSON wyeksportowany z Planera podłogi.');
      await expect(page.locator('#projectError')).toBeVisible();
      await expect(page.locator('#projectsDialog')).toHaveJSProperty('open', true);
      await page.click('#projectsDialog .close');
      await page.waitForTimeout(300);
      expect(await visible(page)).toEqual(before);
      expect(await savedProjects(page)).toEqual(library);
      // The field is cleared, so the same file can be chosen again after fixing it.
      expect(await page.inputValue('#importFile')).toBe('');
      expect(page.errors).toEqual([]);
    });
  }

  test('[F-75] with the project open in two tabs, an edit in one tab does not silently erase an edit saved from the other', async ({ page, context }) => {
    // Both tabs share one IndexedDB library. Each tab keeps its own copy of the project in memory and autosave writes
    // that whole copy, so the tab that saves last overwrites what the other tab saved a moment earlier. A user who
    // left the planner open in a second tab expects either both changes to be kept or a warning, never a silent loss.
    await openApp(page);
    await typeInto(page, '[data-key=length]', 700);
    await settled(page);
    const second = await openApp(await context.newPage());
    // Precondition: the second tab opened the same saved project.
    await expect(second.locator('[data-key=length]')).toHaveValue('700');
    const [{ id }] = await savedProjects(page);

    // Tab 1 changes the width and saves it.
    await page.bringToFront();
    await typeInto(page, '[data-key=width]', 150);
    await settled(page);
    expect((await savedProjects(page)).find(record => record.id === id).settings.width).toBe(150);

    // Tab 2, still showing width 126, changes something else.
    await second.bringToFront();
    await typeInto(second, '[data-key=gap]', 10);
    await settled(second);
    const stored = (await savedProjects(second)).find(record => record.id === id).settings;
    // Positive control: tab 2's own change reached the library.
    expect(stored.gap).toBe(10);
    expect(stored.width, 'the width saved from tab 1 is still there').toBe(150);
  });

  test('a valid import after a failed one still works and the error goes away when the dialog is opened again', async ({ page }) => {
    await openApp(page);
    await editProject(page);
    const { json } = await exported(page);
    await importFile(page, 'zly.json', 'nie json');
    await expect(page.locator('#projectError')).not.toBeEmpty();
    await page.click('#projectsDialog .close');
    await page.click('#openProjects');
    await expect(page.locator('#projectError')).toBeEmpty();
    await page.setInputFiles('#importFile', { name: 'dobry.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...json, name: 'Kopia z pliku' })) });
    await expect(page.locator('#projectName')).toHaveValue('Kopia z pliku');
    await settled(page);
    const names = (await savedProjects(page)).map(record => record.name).sort();
    expect(names).toEqual(['Kopia z pliku', 'Salon testowy']);
    expect(page.errors).toEqual([]);
  });
});
